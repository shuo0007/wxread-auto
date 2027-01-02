import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .api import routes
from .core.client_registry import client_registry
from .models.db import close_db_pools, init_db
from .services.scheduler_service import SchedulerService

FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"
_RUNTIME_LOCK = asyncio.Lock()
_ACTIVE_APPS = 0
_WARM_TASK: asyncio.Task | None = None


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


def create_app(default_ui: Literal["mobile", "desktop"] = "mobile") -> FastAPI:
    title = "wxread-auto Mobile" if default_ui == "mobile" else "wxread-auto Desktop"
    instance = FastAPI(title=title, lifespan=_shared_lifespan)
    instance.add_middleware(GZipMiddleware, minimum_size=512)
    instance.include_router(routes.router)
    for sub in ("shared", "mobile", "desktop"):
        sub_dir = FRONTEND_DIR / sub
        if sub_dir.exists():
            instance.mount(f"/static/{sub}", StaticFiles(directory=str(sub_dir)), name=f"static_{sub}")
    if FRONTEND_DIR.exists():
        instance.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static_legacy")

    @instance.get("/")
    async def root_page():
        idx = _resolve_ui_html(default_ui)
        return FileResponse(str(idx)) if idx.exists() else {"status": "ok", "ui": default_ui}

    @instance.get("/mobile")
    @instance.get("/m")
    async def mobile_page():
        idx = _resolve_ui_html("mobile")
        return FileResponse(str(idx)) if idx.exists() else {"status": "ok", "ui": "mobile"}

    @instance.get("/desktop")
    @instance.get("/pc")
    async def desktop_page():
        idx = _resolve_ui_html("desktop")
        return FileResponse(str(idx)) if idx.exists() else {"status": "ok", "ui": "desktop"}

    return instance


app = create_app("mobile")
