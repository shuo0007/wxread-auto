import time
import httpx

from .env_factory import BrowserEnvProfile
from .telemetry import telemetry


class WrpaClient:
    """Async client talking to local Node VM WRPA sidecar."""

    def __init__(self, base_url: str = "http://127.0.0.1:28765", timeout: float = 5.0):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self._client: httpx.AsyncClient | None = None

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            limits = httpx.Limits(max_connections=20, max_keepalive_connections=10, keepalive_expiry=60.0)
            self._client = httpx.AsyncClient(timeout=self.timeout, trust_env=False, limits=limits)
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def sign(
        self,
        profile: BrowserEnvProfile,
        cookies: dict[str, str],
        page_url: str,
        referer: str = "https://weread.qq.com/",
        body: dict | None = None,
        query: dict | None = None,
    ) -> str:
        cookie_str = "; ".join(f"{k}={v}" for k, v in cookies.items() if v is not None)
        payload = {"body": body} if body is not None else {"query": {k: str(v) for k, v in (query or {}).items()}}
        req_data = {
            "envProfile": profile.to_wrpa_env(cookie=cookie_str, page_url=page_url, referer=referer),
            "payload": payload,
            "cookie": cookie_str,
            "pageUrl": page_url,
            "referrer": referer,
        }
        client = self._get_client()
        t0 = time.perf_counter()
        resp = await client.post(f"{self.base_url}/sign", json=req_data)
        resp.raise_for_status()
        telemetry.record_wrpa((time.perf_counter() - t0) * 1000.0)
        return resp.json()["header"]

    async def health(self) -> bool:
        try:
            r = await self._get_client().get(f"{self.base_url}/health", timeout=2.0)
            return r.status_code == 200 and bool(r.json().get("ok"))
        except Exception:
            return False

    async def health_metrics(self) -> dict:
        try:
            r = await self._get_client().get(f"{self.base_url}/health", timeout=2.0)
            if r.status_code == 200:
                return r.json()
        except Exception:
            pass
        return {"ok": False}

    async def warmup(self, profile: BrowserEnvProfile) -> bool:
        try:
            env = profile.to_wrpa_env(
                cookie="",
                page_url="https://weread.qq.com/web/shelf",
                referer="https://weread.qq.com/",
            )
            r = await self._get_client().post(f"{self.base_url}/warmup", json={"envProfile": env}, timeout=5.0)
            return r.status_code == 200 and bool(r.json().get("ok"))
        except Exception:
            return False
