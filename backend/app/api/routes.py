import asyncio
import base64
import csv
from datetime import datetime, timedelta, timezone
import io
import time
import urllib.parse
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
import qrcode
import qrcode.image.svg

from ..core.config import settings
from ..core.env_factory import BrowserEnvFactory, BrowserEnvProfile, DEVICE_PRESETS
from ..core.weread_client import WeReadAuthError, WeReadClient
from ..core.wrpa_client import WrpaClient
from ..models import repository as repo
from ..services.push_service import send_push_notification
from ..services.readdata_service import fetch_official_today_seconds, fetch_official_weekly_overview
from ..services.scheduler_service import validate_schedule_config
from .auth import create_panel_token, require_panel_auth
from .schemas import PanelLoginReq, SettingsUpdateReq, TaskBatchReq, TaskCreateReq, TaskUpdateReq, VerifyCodeReq

STATUS_LABELS_ZH = {
    "idle": "空闲中",
    "queued": "排队中",
    "running": "刷读中",
    "stopping": "停止中",
    "stopped": "已停止",
    "completed": "已完成",
    "failed": "执行失败",
    "paused_auth_expired": "需扫码续期",
    "interrupted": "已中断",
}


def _enrich_task(t: dict[str, Any]) -> dict[str, Any]:
    out = dict(t)
    out["status_label"] = STATUS_LABELS_ZH.get(str(out.get("status", "")), str(out.get("status", "")))
    out["next_run_at"] = scheduler_service.get_next_run_iso(int(out["id"])) if scheduler_service else None
    return out


def _enrich_log(l: dict[str, Any]) -> dict[str, Any]:
    out = dict(l)
    out["status_label"] = STATUS_LABELS_ZH.get(str(out.get("status", "")), str(out.get("status", "")))
    return out

router = APIRouter(prefix="/api")
wrpa_client = WrpaClient(settings.wrpa_url)
_qr_sessions: dict[str, dict[str, Any]] = {}
_account_clients: dict[int, WeReadClient] = {}
_warm_client: WeReadClient | None = None

scheduler_service = None  # injected by main.py lifespan


async def _backfill_account_meta(acct: dict[str, Any], cfg: dict[str, str]) -> tuple[dict[str, Any], dict[str, str]]:
    if acct.get("status") != "valid":
        return acct, cfg
    need_profile = not acct.get("avatar") or not acct.get("name") or str(acct.get("name", "")).startswith("用户")
    need_key = not (cfg.get("weread_api_key") or settings.weread_api_key)
    if not (need_profile or need_key):
        return acct, cfg
    try:
        client, _ = await _get_client_for_account(acct)
        info, key = await asyncio.gather(
            client.get_user_info(acct["wr_vid"]) if need_profile else asyncio.sleep(0, result={}),
            client.get_skill_apikey(create_if_empty=True) if need_key else asyncio.sleep(0, result=""),
        )
        if isinstance(info, dict) and (info.get("name") or info.get("avatar")):
            new_name = info.get("name") or acct["name"]
            new_avatar = info.get("avatar") or acct.get("avatar", "")
            await repo.update_account_profile(acct["id"], new_name, new_avatar)
            acct["name"], acct["avatar"] = new_name, new_avatar
        if isinstance(key, str) and key:
            await repo.save_settings_map({"weread_api_key": key})
            cfg["weread_api_key"] = key
    except Exception:
        pass
    return acct, cfg


async def warm_startup() -> None:
    global _warm_client
    try:
        acct = await repo.get_primary_account()
        cfg = await repo.get_settings_map()
        if acct:
            profile = BrowserEnvProfile.from_dict(acct["env_profile"])
            client, _ = await _get_client_for_account(acct)
            await asyncio.gather(wrpa_client.warmup(profile), client.prewarm_tls(), return_exceptions=True)
            await _backfill_account_meta(acct, cfg)
        else:
            profile = BrowserEnvFactory.create_profile()
            _warm_client = WeReadClient(profile=profile, cookies={}, wrpa_client=wrpa_client)
            await asyncio.gather(wrpa_client.warmup(profile), _warm_client.prewarm_tls(), return_exceptions=True)
    except asyncio.CancelledError:
        raise
    except Exception:
        pass


async def close_cached_clients() -> None:
    global _warm_client
    clients: list[WeReadClient] = list(_account_clients.values())
    _account_clients.clear()
    for sess in _qr_sessions.values():
        if sess.get("client"):
            clients.append(sess["client"])
    _qr_sessions.clear()
    if _warm_client is not None:
        clients.append(_warm_client)
        _warm_client = None
    for c in clients:
        try:
            await c.aclose()
        except Exception:
            pass


def _make_qr_b64(url: str) -> str:
    img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return "data:image/svg+xml;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


async def _get_client_for_account(account: dict[str, Any] | None = None) -> tuple[WeReadClient, dict[str, Any]]:
    acct = account or await repo.get_primary_account()
    if not acct:
        raise HTTPException(status_code=400, detail="请先扫码登录微信读书账号")
    profile = BrowserEnvProfile.from_dict(acct["env_profile"])
    aid = int(acct["id"])
    cached = _account_clients.get(aid)
    if cached is not None:
        cached.profile = profile
        cached.cookies = BrowserEnvFactory.ensure_account_cookies(acct["cookies"], profile)
        cached.on_cookies_updated = lambda c, _aid=aid: repo.update_account_cookies(_aid, c)
        return cached, acct
    client = WeReadClient(
        profile=profile,
        cookies=acct["cookies"],
        wrpa_client=wrpa_client,
        on_cookies_updated=lambda c, _aid=aid: repo.update_account_cookies(_aid, c),
    )
    _account_clients[aid] = client
    return client, acct


@router.post("/panel/login")
async def panel_login(req: PanelLoginReq):
    cfg = await repo.get_settings_map()
    expected = cfg.get("panel_password") or settings.panel_password
    if req.password != expected:
        raise HTTPException(status_code=401, detail="管理密码错误")
    return {"token": create_panel_token()}


@router.get("/env/presets")
async def list_env_presets(_: str = Depends(require_panel_auth)):
    acct = await repo.get_primary_account()
    return {"presets": DEVICE_PRESETS, "active_profile": acct["env_profile"] if acct else None}


async def _finalize_qr_login(uid: str, sess: dict[str, Any], res: dict[str, Any]) -> None:
    client = sess["client"]
    info, api_key = await asyncio.gather(
        client.get_user_info(res["vid"]),
        client.get_skill_apikey(create_if_empty=True),
    )
    name = (info.get("name") if isinstance(info, dict) else "") or urllib.parse.unquote(res["cookies"].get("wr_name") or "") or f"用户{res['vid']}"
    avatar = (info.get("avatar") if isinstance(info, dict) else "") or ""
    acct_id = await repo.upsert_account(res["vid"], name, res["cookies"], sess["profile"].to_dict(), "valid", avatar=avatar)
    await repo.clear_paused_auth_tasks()
    if api_key:
        await repo.save_settings_map({"weread_api_key": api_key})
    client.on_cookies_updated = lambda c, _aid=acct_id: repo.update_account_cookies(_aid, c)
    old = _account_clients.pop(acct_id, None)
    if old and old is not client:
        await old.aclose()
    _account_clients[acct_id] = client
    _qr_sessions.pop(uid, None)
    res["account_id"] = acct_id
    res["name"] = name
    res["avatar"] = avatar
    res["api_key"] = api_key


@router.post("/weauth/prewarm")
async def prewarm_qr(_: str = Depends(require_panel_auth)):
    await warm_startup()
    return {"ok": True}


@router.get("/weauth/qr")
async def get_qr(reauth: bool = False, preset_id: str | None = None, _: str = Depends(require_panel_auth)):
    global _warm_client
    now = time.time()
    for stale_uid in [k for k, v in list(_qr_sessions.items()) if now - v.get("created_at", 0) > 600]:
        stale = _qr_sessions.pop(stale_uid, None)
        if stale and stale.get("client"):
            await stale["client"].aclose()
    acct = await repo.get_primary_account()
    if acct:
        profile = BrowserEnvProfile.from_dict(acct["env_profile"])
        cookies = acct["cookies"] if reauth else {}
    else:
        profile = BrowserEnvFactory.create_profile(preset_id=preset_id)
        cookies = {}
    client = WeReadClient(profile=profile, cookies=cookies, wrpa_client=wrpa_client)
    if _warm_client is not None and _warm_client._client is not None and not _warm_client._client.is_closed:
        client._client = _warm_client._client
        _warm_client._client = None
        asyncio.create_task(_warm_client.prewarm_tls())
    res = await client.get_login_uid(reauth=reauth)
    uid = res["uid"]
    _qr_sessions[uid] = {"profile": profile, "client": client, "lock": asyncio.Lock(), "created_at": now}
    return {"uid": uid, "qr_url": res["qr_url"], "qr_image": _make_qr_b64(res["qr_url"]), "profile": profile.to_dict()}


@router.get("/weauth/poll")
async def poll_qr(uid: str, _: str = Depends(require_panel_auth)):
    sess = _qr_sessions.get(uid)
    if not sess:
        raise HTTPException(status_code=404, detail="QR session expired or not found")
    async with sess["lock"]:
        res = await sess["client"].poll_login_and_init(uid)
        if res["status"] == "success":
            await _finalize_qr_login(uid, sess, res)
        elif res["status"] == "need_otp":
            sess["cached_params"] = res["cached_params"]
        elif res["status"] == "expired":
            _qr_sessions.pop(uid, None)
            await sess["client"].aclose()
        return res


@router.post("/weauth/verify-code")
async def verify_qr_otp(req: VerifyCodeReq, _: str = Depends(require_panel_auth)):
    sess = _qr_sessions.get(req.uid)
    if not sess:
        raise HTTPException(status_code=404, detail="QR session expired")
    async with sess["lock"]:
        res = await sess["client"].poll_login_and_init(
            req.uid, otp=req.otp, cached_params=req.cached_params or sess.get("cached_params")
        )
        if res["status"] == "success":
            await _finalize_qr_login(req.uid, sess, res)
        return res


@router.post("/weauth/renew")
async def renew_account_cookie(_: str = Depends(require_panel_auth)):
    client, acct = await _get_client_for_account()
    state = await client.renew_cookie_state("/web/shelf")
    if state == "ok":
        await repo.update_account_cookies(acct["id"], client.cookies, "valid")
    elif state == "expired":
        await repo.update_account_cookies(acct["id"], client.cookies, "expired")
    return {"ok": state == "ok", "state": state, "status": "expired" if state == "expired" else acct.get("status", "valid")}


@router.post("/shelf/sync")
async def sync_shelf(_: str = Depends(require_panel_auth)):
    client, acct = await _get_client_for_account()
    try:
        res = await client.sync_shelf()
    except WeReadAuthError as exc:
        await repo.update_account_status(acct["id"], "expired")
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    count = await repo.save_books_cache(acct["id"], res["books"])
    return {"count": count, "books": await repo.list_books_cache(acct["id"]), "archives": res["archives"]}


@router.get("/shelf/books")
async def list_shelf_books(_: str = Depends(require_panel_auth)):
    acct = await repo.get_primary_account()
    if not acct:
        return {"books": []}
    return {"books": await repo.list_books_cache(acct["id"])}


@router.get("/shelf/books/{book_id}/chapters")
async def get_book_chapters(book_id: str, refresh: bool = False, _: str = Depends(require_panel_auth)):
    if not refresh:
        cached = await repo.get_book_chapters(book_id)
        if cached:
            return {"book_id": book_id, "chapters": cached, "cached": True}
    client, _ = await _get_client_for_account()
    chapters = await client.get_chapter_infos(book_id)
    await repo.save_book_chapters(book_id, chapters)
    return {"book_id": book_id, "chapters": chapters, "cached": False}


@router.get("/health")
async def health_check():
    wrpa_ok = await wrpa_client.health()
    return {
        "ok": True,
        "wrpa_ok": wrpa_ok,
        "ports": {"mobile": settings.mobile_port, "desktop": settings.desktop_port},
    }


@router.post("/weauth/logout")
async def logout_weauth_account(_: str = Depends(require_panel_auth)):
    if scheduler_service:
        for tid in list(scheduler_service.running_tasks) + list(scheduler_service.jitter_events):
            await scheduler_service.stop_task(tid)
    for client in list(_account_clients.values()):
        await client.aclose()
    _account_clients.clear()
    await repo.delete_all_accounts()
    await repo.clear_books_cache()
    return {"ok": True}


@router.post("/tasks/batch")
async def batch_toggle_tasks(req: TaskBatchReq, _: str = Depends(require_panel_auth)):
    count = await repo.set_all_tasks_enabled(req.enabled)
    if scheduler_service:
        await scheduler_service.reload_all_jobs()
    return {"updated": count, "enabled": req.enabled}


@router.get("/tasks")
async def get_tasks(_: str = Depends(require_panel_auth)):
    return {"tasks": [_enrich_task(t) for t in await repo.list_tasks()]}


@router.post("/tasks")
async def create_task_api(req: TaskCreateReq, _: str = Depends(require_panel_auth)):
    try:
        validate_schedule_config(req.schedule_type, req.cron_expr, req.run_at, req.enabled, require_future_once=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    acct = await repo.get_primary_account()
    data = req.model_dump()
    if acct:
        data["account_id"] = acct["id"]
    tid = await repo.create_task(data)
    task = await repo.get_task(tid)
    if scheduler_service and task:
        scheduler_service.schedule_task(task)
    return {"task": _enrich_task(task) if task else None}


@router.put("/tasks/{task_id}")
async def update_task_api(task_id: int, req: TaskUpdateReq, _: str = Depends(require_panel_auth)):
    existing = await repo.get_task(task_id)
    if not existing:
        raise HTTPException(status_code=404, detail="计划不存在")
    fields = {k: v for k, v in req.model_dump().items() if v is not None}
    if "enabled" in fields:
        fields["enabled"] = 1 if fields["enabled"] else 0
    if "current_chapter_uid" in fields and int(fields["current_chapter_uid"]) != int(existing.get("current_chapter_uid") or 0):
        fields["current_offset"] = 0
    eff_type = str(fields.get("schedule_type", existing.get("schedule_type", "daily")))
    eff_cron = str(fields.get("cron_expr", existing.get("cron_expr", "")))
    eff_run_at = str(fields.get("run_at", existing.get("run_at", "")))
    eff_enabled = bool(fields.get("enabled", existing.get("enabled", 1)))
    check_future = eff_enabled and (
        "schedule_type" in fields or "run_at" in fields or fields.get("enabled") == 1
    )
    try:
        validate_schedule_config(eff_type, eff_cron, eff_run_at, eff_enabled, require_future_once=check_future)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if fields.get("enabled") == 1 and existing.get("status") in ("failed", "paused_auth_expired", "stopped", "interrupted"):
        fields["status"] = "idle"
        fields["last_error"] = ""
    await repo.update_task(task_id, fields)
    task = await repo.get_task(task_id)
    if scheduler_service and task:
        if not task.get("enabled") and task.get("status") == "queued":
            await scheduler_service.stop_task(task_id)
        scheduler_service.schedule_task(task)
    return {"task": _enrich_task(task) if task else None}


@router.delete("/tasks/{task_id}")
async def delete_task_api(task_id: int, _: str = Depends(require_panel_auth)):
    if scheduler_service:
        await scheduler_service.stop_task(task_id)
        job = scheduler_service.scheduler.get_job(f"read_task_{task_id}")
        if job:
            job.remove()
    await repo.delete_task(task_id)
    return {"ok": True}


@router.post("/tasks/{task_id}/start")
async def start_task_api(task_id: int, _: str = Depends(require_panel_auth)):
    if not scheduler_service:
        raise HTTPException(status_code=500, detail="Scheduler not ready")
    if not await repo.get_task(task_id):
        raise HTTPException(status_code=404, detail="计划不存在")
    if not await repo.get_primary_account():
        raise HTTPException(status_code=400, detail="请先扫码登录微信读书账号")
    ok = await scheduler_service.start_task_now(task_id)
    return {"started": ok}


@router.post("/tasks/{task_id}/stop")
async def stop_task_api(task_id: int, _: str = Depends(require_panel_auth)):
    if not scheduler_service:
        raise HTTPException(status_code=500, detail="Scheduler not ready")
    ok = await scheduler_service.stop_task(task_id)
    return {"stopped": ok}


@router.get("/dashboard")
async def get_dashboard(_: str = Depends(require_panel_auth)):
    acct, tasks, logs, cfg, wrpa_ok = await asyncio.gather(
        repo.get_primary_account(),
        repo.list_tasks(),
        repo.list_run_logs(200),
        repo.get_settings_map(),
        wrpa_client.health(),
    )
    if acct:
        acct, cfg = await _backfill_account_meta(acct, cfg)
    official_sec = await fetch_official_today_seconds(cfg.get("weread_api_key") or settings.weread_api_key)
    cn_tz = timezone(timedelta(hours=8))
    today_cn = datetime.now(cn_tz).date()
    local_today_sec = 0
    for l in logs:
        raw_ts = l.get("started_at") or ""
        try:
            if datetime.fromisoformat(raw_ts).astimezone(cn_tz).date() == today_cn:
                local_today_sec += int(l.get("actual_seconds") or 0)
        except Exception:
            pass
    running = [_enrich_task(t) for t in tasks if t.get("status") in ("running", "queued", "stopping")]
    failed = [_enrich_task(t) for t in tasks if t.get("status") in ("failed", "paused_auth_expired") and t.get("last_error")]
    daily_goal_minutes = int(cfg.get("daily_goal_minutes") or settings.default_daily_goal_minutes)
    panel_pwd = cfg.get("panel_password") or settings.panel_password
    return {
        "account": {"id": acct["id"], "name": acct["name"], "avatar": acct.get("avatar", ""), "wr_vid": acct["wr_vid"], "status": acct["status"], "last_renew_at": acct.get("last_renew_at", "")} if acct else None,
        "wrpa_ok": wrpa_ok,
        "today_seconds": official_sec if official_sec is not None else local_today_sec,
        "official_seconds": official_sec,
        "daily_goal_minutes": daily_goal_minutes,
        "is_default_password": panel_pwd == "weread123",
        "ports": {"mobile": settings.mobile_port, "desktop": settings.desktop_port},
        "server_time_ms": int(time.time() * 1000),
        "running_tasks": running,
        "alert_tasks": failed[:2],
        "tasks_count": len(tasks),
        "books_count": len(await repo.list_books_cache(acct["id"])) if acct else 0,
        "recent_logs": [_enrich_log(l) for l in logs[:10]],
    }


@router.get("/stats/overview")
async def get_stats_overview(_: str = Depends(require_panel_auth)):
    cfg = await repo.get_settings_map()
    api_key = cfg.get("weread_api_key") or settings.weread_api_key
    official = await fetch_official_weekly_overview(api_key)
    if official:
        return official
    daily = await repo.get_local_weekly_daily()
    total_sec = sum(d["seconds"] for d in daily)
    read_days = sum(1 for d in daily if d["seconds"] > 0)
    return {
        "source": "local",
        "daily": daily,
        "today_seconds": daily[-1]["seconds"] if daily else 0,
        "total_read_time": total_sec,
        "day_average_read_time": total_sec // max(1, read_days),
        "read_days": read_days,
        "rank_text": "",
        "longest_books": [],
    }


@router.get("/logs")
async def get_logs(limit: int = 50, status: str | None = None, _: str = Depends(require_panel_auth)):
    return {"logs": [_enrich_log(l) for l in await repo.list_run_logs(limit, status=status)]}


@router.get("/logs/export")
async def export_logs_csv(_: str = Depends(require_panel_auth)):
    logs = [_enrich_log(l) for l in await repo.list_run_logs(500)]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "书名", "书籍ID", "开始时间", "结束时间", "有效秒数", "轮次", "状态", "备注"])
    for item in logs:
        writer.writerow([
            item.get("id", ""),
            item.get("book_title", ""),
            item.get("book_id", ""),
            item.get("started_at", ""),
            item.get("ended_at", ""),
            item.get("actual_seconds", 0),
            item.get("rounds", 0),
            item.get("status_label", item.get("status", "")),
            item.get("error_msg", ""),
        ])
    data = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(content=data, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": "attachment; filename=weread-run-logs.csv"})


@router.delete("/logs")
async def clear_logs(_: str = Depends(require_panel_auth)):
    return {"cleared": await repo.clear_run_logs()}


@router.get("/settings")
async def get_settings_api(_: str = Depends(require_panel_auth)):
    acct, cfg = await asyncio.gather(repo.get_primary_account(), repo.get_settings_map())
    if acct:
        _, cfg = await _backfill_account_meta(acct, cfg)
    panel_pwd = cfg.get("panel_password") or settings.panel_password
    return {
        "weread_api_key": cfg.get("weread_api_key", settings.weread_api_key),
        "push_channel": cfg.get("push_channel", ""),
        "push_target": cfg.get("push_target", ""),
        "daily_goal_minutes": int(cfg.get("daily_goal_minutes") or settings.default_daily_goal_minutes),
        "is_default_password": panel_pwd == "weread123",
        "ports": {"mobile": settings.mobile_port, "desktop": settings.desktop_port},
    }


@router.post("/settings/auto-apikey")
async def auto_fetch_apikey(_: str = Depends(require_panel_auth)):
    client, _ = await _get_client_for_account()
    key = await client.get_skill_apikey(create_if_empty=True)
    if key:
        await repo.save_settings_map({"weread_api_key": key})
    return {"weread_api_key": key}


@router.put("/settings")
async def update_settings_api(req: SettingsUpdateReq, _: str = Depends(require_panel_auth)):
    items = {k: str(v) for k, v in req.model_dump().items() if v is not None and (k != "panel_password" or v != "")}
    if items:
        await repo.save_settings_map(items)
    return {"ok": True}


@router.post("/settings/test-push")
async def test_push_api(_: str = Depends(require_panel_auth)):
    cfg = await repo.get_settings_map()
    return await send_push_notification(cfg.get("push_channel", ""), cfg.get("push_target", ""), "微信读书控制台测试", "推送通道配置正常")
