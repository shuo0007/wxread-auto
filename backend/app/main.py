import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from .api import routes
from .core.client_registry import client_registry
from .models.db import close_db_pools, init_db
from .services.scheduler_service import SchedulerService

FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"
_RUNTIME_LOCK = asyncio.Lock()
_ACTIVE_APPS = 0
_WARM_TASK: asyncio.Task | None = None


class ImmutableStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope):
        resp = await super().get_response(path, scope)
        if resp.status_code == 200:
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return resp


@asynccontextmanager
async def _shared_lifespan(_: FastAPI):
    global _ACTIVE_APPS, _WARM_TASK
    async with _RUNTIME_LOCK:
        _ACTIVE_APPS += 1
        if _ACTIVE_APPS == 1:
            await init_db()
            svc = SchedulerService(routes.wrpa_client)
            routes.scheduler_service = svc
            await svc.start()
            _WARM_TASK = asyncio.create_task(routes.warm_startup())
    try:
        yield
    finally:
        async with _RUNTIME_LOCK:
            _ACTIVE_APPS = max(0, _ACTIVE_APPS - 1)
            if _ACTIVE_APPS == 0:
                if _WARM_TASK is not None:
                    _WARM_TASK.cancel()
                    await asyncio.gather(_WARM_TASK, return_exceptions=True)
                    _WARM_TASK = None
                if routes.scheduler_service:
                    await routes.scheduler_service.shutdown()
                    routes.scheduler_service = None
                await routes.close_cached_clients()
                await client_registry.close_all()
                await routes.wrpa_client.aclose()
                await close_db_pools()


def _resolve_ui_html(mode: str) -> Path:
    sub = FRONTEND_DIR / mode / "index.html"
    if sub.exists():
        return sub
    return FRONTEND_DIR / "index.html"


def _render_ui_response(mode: Literal["mobile", "desktop"]):
    dist_idx = FRONTEND_DIR / "dist" / "index.html"
    if dist_idx.exists():
        raw = dist_idx.read_text(encoding="utf-8")
        is_desk = mode == "desktop"
        html = (
            raw.replace("__WXREAD_UI_MODE__", mode)
            .replace("__WXREAD_TITLE__", "wxread-auto · 桌面阅读工作台" if is_desk else "wxread-auto · 手机控制台")
            .replace("__WXREAD_MODE_LABEL__", "桌面端控制台" if is_desk else "移动端管理面板")
        )
        return HTMLResponse(content=html, headers={"Cache-Control": "no-cache"})
    idx = _resolve_ui_html(mode)
    return FileResponse(str(idx), headers={"Cache-Control": "no-cache"}) if idx.exists() else {"status": "ok", "ui": mode}


def create_app(default_ui: Literal["mobile", "desktop"] = "mobile") -> FastAPI:
    title = "wxread-auto Mobile" if default_ui == "mobile" else "wxread-auto Desktop"
    instance = FastAPI(title=title, lifespan=_shared_lifespan)
    instance.add_middleware(GZipMiddleware, minimum_size=512)
    instance.include_router(routes.router)
    dist_assets = FRONTEND_DIR / "dist" / "assets"
    if dist_assets.exists():
        instance.mount("/assets", ImmutableStaticFiles(directory=str(dist_assets)), name="spa_assets")
    for sub in ("shared", "mobile", "desktop"):
        sub_dir = FRONTEND_DIR / sub
        if sub_dir.exists():
            instance.mount(f"/static/{sub}", StaticFiles(directory=str(sub_dir)), name=f"static_{sub}")
    if FRONTEND_DIR.exists():
        instance.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static_legacy")

    @instance.get("/")
    async def root_page():
        return _render_ui_response(default_ui)

    @instance.get("/mobile")
    @instance.get("/m")
    async def mobile_page():
        return _render_ui_response("mobile")

    @instance.get("/desktop")
    @instance.get("/pc")
    async def desktop_page():
        return _render_ui_response("desktop")

    return instance


app = create_app("mobile")
