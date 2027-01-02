import asyncio
import base64
import csv
from datetime import datetime, timedelta, timezone
import io
import json
import os
import tempfile
import time
import urllib.parse
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response, StreamingResponse
import qrcode
import qrcode.image.svg
from starlette.background import BackgroundTask

from ..core.client_registry import client_registry
from ..core.config import settings
from ..core.env_factory import BrowserEnvFactory, BrowserEnvProfile, DEVICE_PRESETS
from ..core.event_bus import event_bus
from ..core.telemetry import telemetry
from ..core.weread_client import WeReadAuthError, WeReadClient
from ..core.wrpa_client import WrpaClient
from ..models import repository as repo
from ..models.db import create_sqlite_backup
from ..services.activity_guard import ActivityGuardService
from ..services.allocator_service import TimeAllocatorService
from ..services.progress_engine import BookProgressEngine, DEFAULT_WPH, estimate_reading_plan
from ..services.push_service import send_push_notification
from ..services.readdata_service import fetch_official_today_seconds, fetch_official_weekly_overview
from ..services.scheduler_service import validate_schedule_config
from .auth import create_panel_token, require_panel_auth, verify_panel_token
from .schemas import (
    BookEstimateReq,
    GuardMuteReq,
    GuardResumeReq,
    GuardUpdateReq,
    PanelLoginReq,
    SettingsUpdateReq,
    SmartPlanUpdateReq,
    TaskBatchReq,
    TaskCreateReq,
    TaskUpdateReq,
    VerifyCodeReq,
)

STATUS_LABELS_ZH = {
    "idle": "空闲中",
    "queued": "排队中",
    "running": "刷读中",
    "yielding": "避让手机中",
    "stopping": "停止中",
    "stopped": "已停止",
    "completed": "已完成",
    "failed": "执行失败",
    "paused_auth_expired": "需扫码续期",
    "interrupted": "已中断",
    "pending": "待执行",
    "skipped": "已跳过",
    "cancelled": "已取消",
}


def _enrich_task(t: dict[str, Any], books_map: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    out = dict(t)
    out["status_label"] = STATUS_LABELS_ZH.get(str(out.get("status", "")), str(out.get("status", "")))
    out["next_run_at"] = scheduler_service.get_next_run_iso(int(out["id"])) if scheduler_service else None
    b = (books_map or {}).get(str(out.get("book_id") or "")) or {}
    total_words = int(b.get("total_words") or 0)
    pct = max(float(out.get("progress_pct") or 0.0), float(b.get("progress_pct") or b.get("progress") or 0.0))
    read_words = int(round(total_words * min(100.0, pct) / 100.0)) if total_words > 0 else int(out.get("words_read_total") or 0)
    wph = float(out.get("words_per_hour") or DEFAULT_WPH)
    daily_min = max(15, int(out.get("target_minutes") or 30))
    est = estimate_reading_plan(total_words=total_words, read_words=read_words, words_per_hour=wph, daily_minutes=daily_min)
    out["total_words"] = total_words
    out["remaining_words"] = est["remaining_words"]
    out["eta_hours"] = est["remaining_hours"]
    out["eta_days"] = est["remaining_days"]
    out["eta_date"] = est["eta_date"]
    out["risk_level"] = est["risk_level"]
    out["is_finished"] = int(b.get("is_finished") or 0)
    return out


def _enrich_log(l: dict[str, Any]) -> dict[str, Any]:
    out = dict(l)
    out["status_label"] = STATUS_LABELS_ZH.get(str(out.get("status", "")), str(out.get("status", "")))
    return out


def _enrich_slice(s: dict[str, Any]) -> dict[str, Any]:
    out = dict(s)
    out["status_label"] = STATUS_LABELS_ZH.get(str(out.get("status", "")), str(out.get("status", "")))
    return out


router = APIRouter(prefix="/api")
wrpa_client = WrpaClient(settings.wrpa_url)
_qr_sessions: dict[str, dict[str, Any]] = {}
_warm_client: WeReadClient | None = None
_fallback_guard = ActivityGuardService()
_fallback_allocator = TimeAllocatorService()

scheduler_service = None  # injected by main.py lifespan


def _get_guard() -> ActivityGuardService:
    if scheduler_service is not None and getattr(scheduler_service, "guard", None) is not None:
        return scheduler_service.guard
    return _fallback_guard


def _get_allocator() -> TimeAllocatorService:
    if scheduler_service is not None and getattr(scheduler_service, "allocator", None) is not None:
        return scheduler_service.allocator
    return _fallback_allocator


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
    clients: list[WeReadClient] = []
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
    await client_registry.close_all()


def _make_qr_b64(url: str) -> str:
    img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return "data:image/svg+xml;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


async def _get_client_for_account(account: dict[str, Any] | None = None) -> tuple[WeReadClient, dict[str, Any]]:
    acct = account or await repo.get_primary_account()
    if not acct:
        raise HTTPException(status_code=400, detail="请先扫码登录微信读书账号")
    client = await client_registry.get_client(acct, wrpa_client)
    return client, acct


@router.post("/panel/login")
async def panel_login(req: PanelLoginReq):
    cfg = await repo.get_settings_map()
    expected = cfg.get("panel_password") or settings.panel_password
    if req.password != expected:
        raise HTTPException(status_code=401, detail="管理密码错误")
    return {"token": create_panel_token()}


@router.get("/events")
async def sse_events(request: Request, token: str | None = Query(default=None), once: bool = Query(default=False)):
    auth_header = request.headers.get("authorization") or ""
    raw_token = token or (auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else "")
    if not verify_panel_token(raw_token):
        raise HTTPException(status_code=401, detail="Unauthorized")

    queue = event_bus.subscribe()

    async def event_stream():
        idle_ticks = 0
        try:
            hello = json.dumps({"ts": int(time.time() * 1000), "subscribers": event_bus.subscriber_count}, ensure_ascii=False)
            yield f"event: hello\ndata: {hello}\n\n"
            if once:
                return
            while True:
                if await request.is_disconnected():
                    break
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=1.0)
                    idle_ticks = 0
                    ev_name = str(item.get("event") or "message")
                    payload_json = json.dumps(item.get("data"), ensure_ascii=False)
                    yield f"event: {ev_name}\ndata: {payload_json}\n\n"
                except asyncio.TimeoutError:
                    idle_ticks += 1
                    if idle_ticks >= 20:
                        idle_ticks = 0
                        yield ": keepalive\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            event_bus.unsubscribe(queue)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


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
    await client_registry.replace_client(acct_id, client)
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


@router.post("/books/{book_id}/analyze")
async def analyze_book(book_id: str, _: str = Depends(require_panel_auth)):
    client, _ = await _get_client_for_account()
    cached_book = await repo.get_book_cache(book_id)
    info_res, chapters_res, prog_res = await asyncio.gather(
        client.get_book_info(book_id),
        client.get_chapter_infos(book_id),
        client.get_progress(book_id),
        return_exceptions=True,
    )
    info = info_res if isinstance(info_res, dict) else {}
    chapters = chapters_res if isinstance(chapters_res, list) else (await repo.get_book_chapters(book_id))
    prog = prog_res if isinstance(prog_res, dict) else {}

    if chapters:
        await repo.save_book_chapters(book_id, chapters)

    book_total_words = int(info.get("totalWords") or (cached_book or {}).get("total_words") or 0)
    engine = BookProgressEngine(chapters or [{"chapterUid": 1, "chapterIdx": 1, "wordCount": max(1000, book_total_words or 3000)}], {}, book_total_words=book_total_words)
    pos, off = engine.resolve_start_position("force_cloud", prog, 0, 0)
    read_words = engine.abs_words(pos, off)
    total_words = max(book_total_words, engine.total_words)
    pct = round((100.0 * read_words / total_words), 2) if total_words > 0 else float((cached_book or {}).get("progress") or 0.0)
    is_finished = 1 if (int(info.get("finished") or 0) == 1 or pct >= 100.0) else 0

    bprog = prog.get("book") if isinstance(prog.get("book"), dict) else {}
    cloud_uid = int(bprog.get("chapterUid") or 0)
    cloud_off = int(bprog.get("chapterOffset") or 0)
    cloud_ut = int(bprog.get("updateTime") or 0)
    cloud_rt = int(bprog.get("readingTime") or 0)

    await repo.update_book_progress_meta(
        book_id,
        total_words=total_words,
        chapter_count=len(chapters),
        progress_pct=pct,
        is_finished=is_finished,
        cloud_chapter_uid=cloud_uid,
        cloud_offset=cloud_off,
        cloud_update_time=cloud_ut,
        cloud_reading_time=cloud_rt,
    )
    est = estimate_reading_plan(total_words=total_words, read_words=read_words, words_per_hour=DEFAULT_WPH, daily_minutes=60)
    return {
        "book_id": book_id,
        "title": info.get("title") or (cached_book or {}).get("title") or "",
        "total_words": total_words,
        "chapter_count": len(chapters),
        "read_words": read_words,
        "remaining_words": max(0, total_words - read_words),
        "progress_pct": pct,
        "is_finished": bool(is_finished),
        "cloud_chapter_uid": cloud_uid,
        "cloud_offset": cloud_off,
        "cloud_update_time": cloud_ut,
        "default_estimate": est,
    }


@router.post("/books/{book_id}/estimate")
async def estimate_book_plan(book_id: str, req: BookEstimateReq, _: str = Depends(require_panel_auth)):
    cached = await repo.get_book_cache(book_id)
    total_words = req.total_words if req.total_words is not None else int((cached or {}).get("total_words") or 0)
    if total_words <= 0:
        chapters = await repo.get_book_chapters(book_id)
        if chapters:
            total_words = sum(max(0, int(c.get("wordCount") or 0)) for c in chapters)
    if req.read_words is not None:
        read_words = req.read_words
    else:
        pct = float((cached or {}).get("progress_pct") or (cached or {}).get("progress") or 0.0)
        read_words = int(round(total_words * min(100.0, pct) / 100.0)) if total_words > 0 else 0
    return estimate_reading_plan(
        total_words=total_words,
        read_words=read_words,
        words_per_hour=req.words_per_hour,
        target_finish_days=req.target_finish_days,
        daily_minutes=req.daily_minutes,
        target_total_hours=req.target_total_hours,
    )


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
    await client_registry.close_all()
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
    tasks, books = await asyncio.gather(repo.list_tasks(), repo.list_books_cache())
    books_map = {str(b["book_id"]): b for b in books}
    return {"tasks": [_enrich_task(t, books_map) for t in tasks]}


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
        if task.get("in_smart_plan"):
            await _get_allocator().rebuild_today_plan(scheduler=scheduler_service)
    b = await repo.get_book_cache(req.book_id)
    books_map = {str(req.book_id): b} if b else {}
    return {"task": _enrich_task(task, books_map) if task else None}


@router.put("/tasks/{task_id}")
async def update_task_api(task_id: int, req: TaskUpdateReq, _: str = Depends(require_panel_auth)):
    existing = await repo.get_task(task_id)
    if not existing:
        raise HTTPException(status_code=404, detail="计划不存在")
    fields = {k: v for k, v in req.model_dump().items() if v is not None}
    for bool_key in ("enabled", "auto_mark_finish", "in_smart_plan"):
        if bool_key in fields:
            fields[bool_key] = 1 if fields[bool_key] else 0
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
        if any(k in fields for k in ("in_smart_plan", "weight", "priority", "words_per_hour", "target_finish_days", "enabled")):
            await _get_allocator().rebuild_today_plan(scheduler=scheduler_service)
    b = await repo.get_book_cache(str(existing["book_id"]))
    books_map = {str(existing["book_id"]): b} if b else {}
    return {"task": _enrich_task(task, books_map) if task else None}


@router.delete("/tasks/{task_id}")
async def delete_task_api(task_id: int, _: str = Depends(require_panel_auth)):
    if scheduler_service:
        await scheduler_service.stop_task(task_id)
        job = scheduler_service.scheduler.get_job(f"read_task_{task_id}")
        if job:
            job.remove()
    await repo.delete_task(task_id)
    if scheduler_service:
        await _get_allocator().rebuild_today_plan(scheduler=scheduler_service)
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


@router.get("/smart-plan")
async def get_smart_plan(_: str = Depends(require_panel_auth)):
    allocator = _get_allocator()
    guard = _get_guard()
    cfg, guard_cfg, today_slices = await asyncio.gather(
        allocator.get_smart_config(),
        guard.get_config(),
        repo.list_daily_allocations(repo.cn_today_str()),
    )
    preview = await allocator.preview_today()
    return {
        **cfg,
        "guard": guard_cfg,
        "today_slices": [_enrich_slice(s) for s in today_slices],
        "preview": preview,
    }


@router.put("/smart-plan")
async def update_smart_plan(req: SmartPlanUpdateReq, _: str = Depends(require_panel_auth)):
    allocator = _get_allocator()
    payload = req.model_dump()
    if payload.get("smart_slots") is not None:
        payload["smart_slots"] = [s.model_dump() if hasattr(s, "model_dump") else s for s in (req.smart_slots or [])]
    cfg = await allocator.save_smart_config(payload)
    rebuilt = None
    if req.auto_rebuild:
        rebuilt = await allocator.rebuild_today_plan(scheduler=scheduler_service)
    return {"config": cfg, "plan": rebuilt}


@router.post("/smart-plan/preview")
async def preview_smart_plan(req: SmartPlanUpdateReq | None = None, _: str = Depends(require_panel_auth)):
    allocator = _get_allocator()
    override: dict[str, Any] = {}
    if req is not None:
        override = {k: v for k, v in req.model_dump().items() if v is not None}
        if req.smart_slots is not None:
            override["smart_slots"] = [s.model_dump() for s in req.smart_slots]
    return await allocator.preview_today(override_cfg=override or None)


@router.post("/smart-plan/rebuild")
async def rebuild_smart_plan(_: str = Depends(require_panel_auth)):
    allocator = _get_allocator()
    return await allocator.rebuild_today_plan(scheduler=scheduler_service)


@router.get("/smart-plan/today")
async def get_smart_plan_today(_: str = Depends(require_panel_auth)):
    today_str = repo.cn_today_str()
    slices = [_enrich_slice(s) for s in await repo.list_daily_allocations(today_str)]
    return {"plan_date": today_str, "slices": slices}


@router.post("/smart-plan/slices/{slice_id}/skip")
async def skip_smart_slice(slice_id: int, _: str = Depends(require_panel_auth)):
    sl = await repo.get_daily_allocation(slice_id)
    if not sl:
        raise HTTPException(status_code=404, detail="时段切片不存在")
    await repo.update_daily_allocation(slice_id, {"status": "skipped"})
    if scheduler_service is not None:
        job = scheduler_service.scheduler.get_job(f"smart_slice_{slice_id}")
        if job:
            job.remove()
    event_bus.publish("slice_update", {"slice_id": slice_id, "status": "skipped"})
    return {"ok": True, "slice": _enrich_slice(await repo.get_daily_allocation(slice_id) or sl)}


@router.get("/guard")
async def get_guard_state(_: str = Depends(require_panel_auth)):
    return await _get_guard().get_config()


@router.put("/guard")
async def update_guard_state(req: GuardUpdateReq, _: str = Depends(require_panel_auth)):
    payload = req.model_dump()
    if req.guard_dnd_slots is not None:
        payload["guard_dnd_slots"] = [s.model_dump() for s in req.guard_dnd_slots]
    state = await _get_guard().save_config(payload)
    if scheduler_service is not None and req.guard_dnd_slots is not None:
        await _get_allocator().rebuild_today_plan(scheduler=scheduler_service)
    return state


@router.post("/guard/mute")
async def mute_guard(req: GuardMuteReq, _: str = Depends(require_panel_auth)):
    return await _get_guard().set_mute(minutes=req.minutes, source=req.source, book_title=req.book_title)


@router.post("/guard/resume")
async def resume_guard(req: GuardResumeReq | None = None, _: str = Depends(require_panel_auth)):
    src = req.source if req else "manual"
    return await _get_guard().resume_from_mute(source=src)


@router.post("/guard/probe")
async def probe_guard(_: str = Depends(require_panel_auth)):
    acct = await repo.get_primary_account()
    client = await client_registry.get_client(acct, wrpa_client) if acct else None
    dec = await _get_guard().probe(client=client, manual_override=False)
    state = await _get_guard().get_config()
    return {"decision": dec.to_dict(), "guard": state}


@router.get("/system/telemetry")
async def get_system_telemetry(_: str = Depends(require_panel_auth)):
    wrpa_metrics = await wrpa_client.health_metrics()
    snap = telemetry.snapshot()
    snap["wrpa_sidecar"] = wrpa_metrics
    snap["sse_subscribers"] = event_bus.subscriber_count
    snap["running_tasks_count"] = len(scheduler_service.running_tasks) if scheduler_service else 0
    return snap


@router.get("/system/backup")
async def download_sqlite_backup(_: str = Depends(require_panel_auth)):
    fd, tmp_path = tempfile.mkstemp(prefix="wxread-auto-", suffix=".db")
    os.close(fd)
    try:
        await create_sqlite_backup(tmp_path)
    except Exception as exc:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise HTTPException(status_code=500, detail=f"备份失败: {exc}") from exc
    stamp = datetime.now(timezone(timedelta(hours=8))).strftime("%Y%m%d-%H%M%S")
    return FileResponse(
        tmp_path,
        media_type="application/octet-stream",
        filename=f"wxread-auto-{stamp}.db",
        background=BackgroundTask(os.unlink, tmp_path),
    )


@router.get("/dashboard")
async def get_dashboard(_: str = Depends(require_panel_auth)):
    acct, tasks, logs, cfg, wrpa_ok, guard_state, today_slices = await asyncio.gather(
        repo.get_primary_account(),
        repo.list_tasks(),
        repo.list_run_logs(200),
        repo.get_settings_map(),
        wrpa_client.health(),
        _get_guard().get_config(),
        repo.list_daily_allocations(repo.cn_today_str()),
    )
    if acct:
        acct, cfg = await _backfill_account_meta(acct, cfg)
    books = await repo.list_books_cache(acct["id"]) if acct else []
    books_map = {str(b["book_id"]): b for b in books}
    official_sec = await fetch_official_today_seconds(cfg.get("weread_api_key") or settings.weread_api_key)
    cn_tz = timezone(timedelta(hours=8))
    today_cn = datetime.now(cn_tz).date()
    local_today_sec = 0
    for l in logs:
        raw_ts = l.get("started_at") or ""
        try:
            norm_ts = raw_ts[:-1] + "+00:00" if raw_ts.endswith("Z") else raw_ts
            if datetime.fromisoformat(norm_ts).astimezone(cn_tz).date() == today_cn:
                local_today_sec += int(l.get("actual_seconds") or 0)
        except Exception:
            pass
    today_total_sec = official_sec if official_sec is not None else local_today_sec
    auto_today_sec = min(local_today_sec, today_total_sec) if official_sec is not None else local_today_sec
    manual_today_sec = max(0, today_total_sec - auto_today_sec) if official_sec is not None else 0

    running = [_enrich_task(t, books_map) for t in tasks if t.get("status") in ("running", "queued", "stopping", "yielding")]
    failed = [_enrich_task(t, books_map) for t in tasks if t.get("status") in ("failed", "paused_auth_expired") and t.get("last_error")]
    daily_goal_minutes = int(cfg.get("daily_goal_minutes") or settings.default_daily_goal_minutes)
    panel_pwd = cfg.get("panel_password") or settings.panel_password
    return {
        "account": {"id": acct["id"], "name": acct["name"], "avatar": acct.get("avatar", ""), "wr_vid": acct["wr_vid"], "status": acct["status"], "last_renew_at": acct.get("last_renew_at", "")} if acct else None,
        "wrpa_ok": wrpa_ok,
        "today_seconds": today_total_sec,
        "official_seconds": official_sec,
        "auto_today_seconds": auto_today_sec,
        "manual_today_seconds": manual_today_sec,
        "daily_goal_minutes": daily_goal_minutes,
        "is_default_password": panel_pwd == "weread123",
        "ports": {"mobile": settings.mobile_port, "desktop": settings.desktop_port},
        "server_time_ms": int(time.time() * 1000),
        "running_tasks": running,
        "alert_tasks": failed[:2],
        "tasks_count": len(tasks),
        "books_count": len(books),
        "recent_logs": [_enrich_log(l) for l in logs[:10]],
        "guard": guard_state,
        "smart_plan_today": [_enrich_slice(s) for s in today_slices],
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
