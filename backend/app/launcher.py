import asyncio
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
import urllib.parse
import httpx
import uvicorn

from .core.config import settings
from .main import create_app


def _sidecar_port_from_url(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    return str(parsed.port or 28765)


class SidecarSupervisor:
    """Supervises the local Node VM WRPA sidecar subprocess."""

    def __init__(self):
        self.root_dir = Path(__file__).resolve().parents[2]
        self.server_js = self.root_dir / "wrpa_sidecar" / "server.js"
        self.proc: subprocess.Popen | None = None
        self.stopping = False

    def start(self) -> None:
        if not self.server_js.exists():
            raise FileNotFoundError(f"WRPA sidecar missing: {self.server_js}")
        env = dict(os.environ, WRPA_PORT=_sidecar_port_from_url(settings.wrpa_url), WRPA_HOST="127.0.0.1")
        self.proc = subprocess.Popen(["node", str(self.server_js)], env=env)

    async def wait_ready(self, timeout_sec: float = 8.0) -> None:
        deadline = time.monotonic() + timeout_sec
        async with httpx.AsyncClient(timeout=1.5, trust_env=False) as client:
            while time.monotonic() < deadline:
                if self.proc and self.proc.poll() is not None:
                    raise RuntimeError(f"WRPA sidecar exited unexpectedly (code={self.proc.returncode})")
                try:
                    r = await client.get(f"{settings.wrpa_url.rstrip('/')}/health")
                    if r.status_code == 200 and r.json().get("ok"):
                        return
                except Exception:
                    pass
                await asyncio.sleep(0.15)

    async def watch_loop(self) -> None:
        while not self.stopping:
            await asyncio.sleep(2.0)
            if self.stopping:
                break
            if self.proc is not None and self.proc.poll() is not None:
                print(f"[launcher] WRPA sidecar exited (code={self.proc.returncode}), restarting...", flush=True)
                self.start()
                await self.wait_ready(5.0)

    def stop(self) -> None:
        self.stopping = True
        if self.proc is not None and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                self.proc.kill()


async def run_dual_servers() -> None:
    supervisor = SidecarSupervisor()
    supervisor.start()
    await supervisor.wait_ready()

    mobile_app = create_app("mobile")
    desktop_app = create_app("desktop")
    cfg_mobile = uvicorn.Config(mobile_app, host=settings.host, port=settings.mobile_port, log_level="info")
    cfg_desktop = uvicorn.Config(desktop_app, host=settings.host, port=settings.desktop_port, log_level="info")
    srv_mobile = uvicorn.Server(cfg_mobile)
    srv_desktop = uvicorn.Server(cfg_desktop)
    srv_mobile.install_signal_handlers = lambda: None
    srv_desktop.install_signal_handlers = lambda: None

    def _handle_stop(*_: object) -> None:
        srv_mobile.should_exit = True
        srv_desktop.should_exit = True

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, _handle_stop)
        except Exception:
            pass

    print(
        f"\n========================================\n"
        f" wxread-auto Console Ready\n"
        f" Mobile  UI : http://127.0.0.1:{settings.mobile_port}/\n"
        f" Desktop UI : http://127.0.0.1:{settings.desktop_port}/\n"
        f"========================================\n",
        flush=True,
    )
    watch_task = asyncio.create_task(supervisor.watch_loop())
    try:
        await asyncio.gather(srv_mobile.serve(), srv_desktop.serve())
    finally:
        watch_task.cancel()
        await asyncio.gather(watch_task, return_exceptions=True)
        supervisor.stop()


def main() -> None:
    try:
        asyncio.run(run_dual_servers())
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
