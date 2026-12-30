import asyncio
import os
import socket
import subprocess
import httpx
import pytest

from app.core.config import settings
from app.core.env_factory import BrowserEnvFactory
from app.core.wrpa_client import WrpaClient
from app.main import app
from app.models.db import init_db


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@pytest.mark.asyncio
async def test_live_node_vm_sidecar_and_dashboard(tmp_path, monkeypatch):
    port = _free_port()
    env = dict(os.environ, WRPA_PORT=str(port), WRPA_HOST="127.0.0.1")
    sidecar_js = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "wrpa_sidecar", "server.js"))
    proc = subprocess.Popen(["node", sidecar_js], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        client = WrpaClient(f"http://127.0.0.1:{port}")
        for _ in range(25):
            if proc.poll() is not None:
                raise AssertionError(f"Sidecar exited prematurely with code {proc.returncode}")
            if await client.health():
                break
            await asyncio.sleep(0.15)
        assert await client.health() is True
        prof = BrowserEnvFactory.create_profile(seed="live-test", preset_id="win11_edge_131")
        sig = await client.sign(prof, {"wr_vid": "100000001", "wr_fp": prof.fp}, "https://weread.qq.com/web/shelf", body={"bookIds": ["32088687"]})
        parts = sig.split(",")
        assert len(parts) == 3 and len(parts[0]) == 128 and len(parts[1]) == 512

        monkeypatch.setattr(settings, "data_dir", str(tmp_path))
        await init_db()
        monkeypatch.setattr("app.api.routes.wrpa_client", client)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as ac:
            tok = (await ac.post("/api/panel/login", json={"password": settings.panel_password})).json()["token"]
            dash = (await ac.get("/api/dashboard", headers={"Authorization": f"Bearer {tok}"})).json()
            assert dash["wrpa_ok"] is True
    finally:
        proc.kill()
        proc.wait(timeout=5)
