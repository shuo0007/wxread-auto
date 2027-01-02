import asyncio
from typing import Any

from ..models import repository as repo
from .env_factory import BrowserEnvFactory, BrowserEnvProfile
from .weread_client import WeReadClient
from .wrpa_client import WrpaClient


class ClientRegistry:
    """Shared warm WeReadClient pool per account across routes, scheduler, and guard."""

    def __init__(self) -> None:
        self._clients: dict[int, WeReadClient] = {}
        self._lock = asyncio.Lock()

    async def get_client(self, account: dict[str, Any], wrpa_client: WrpaClient) -> WeReadClient:
        aid = int(account["id"])
        profile = BrowserEnvProfile.from_dict(account["env_profile"])
        async with self._lock:
            cached = self._clients.get(aid)
            if cached is not None:
                cached.profile = profile
                # Merge newer keys from DB without losing in-memory fresh cookies
                merged = dict(account["cookies"] or {})
                merged.update(cached.cookies)
                cached.cookies = BrowserEnvFactory.ensure_account_cookies(merged, profile)
                cached.on_cookies_updated = lambda c, _aid=aid: repo.update_account_cookies(_aid, c)
                return cached
            client = WeReadClient(
                profile=profile,
                cookies=account["cookies"],
                wrpa_client=wrpa_client,
                on_cookies_updated=lambda c, _aid=aid: repo.update_account_cookies(_aid, c),
            )
            self._clients[aid] = client
            return client

    async def replace_client(self, account_id: int, client: WeReadClient) -> None:
        aid = int(account_id)
        client.on_cookies_updated = lambda c, _aid=aid: repo.update_account_cookies(_aid, c)
        async with self._lock:
            old = self._clients.pop(aid, None)
            self._clients[aid] = client
        if old is not None and old is not client:
            try:
                await old.aclose()
            except Exception:
                pass

    async def close_account(self, account_id: int) -> None:
        async with self._lock:
            client = self._clients.pop(int(account_id), None)
        if client is not None:
            try:
                await client.aclose()
            except Exception:
                pass

    async def close_all(self) -> None:
        async with self._lock:
            clients = list(self._clients.values())
            self._clients.clear()
        for c in clients:
            try:
                await c.aclose()
            except Exception:
                pass


client_registry = ClientRegistry()
