import json
import httpx
import pytest

from app.core.env_factory import BrowserEnvFactory
from app.core.weread_client import WeReadClient


class DummyWrpa:
    async def sign(self, profile, cookies, page_url, referer="", body=None, query=None):
        return "0" * 128 + ",AA==,AA=="


@pytest.mark.asyncio
async def test_client_auto_renewal_and_retry(monkeypatch):
    profile = BrowserEnvFactory.create_profile(seed="u1", preset_id="win11_edge_131")
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path == "/web/book/getProgress" and calls.count("/web/book/getProgress") == 1:
            return httpx.Response(200, json={"errCode": -2012, "errMsg": "session timeout"})
        if request.url.path == "/web/login/renewal":
            return httpx.Response(200, json={"succ": 1}, headers={"Set-Cookie": "wr_skey=newkey99; Path=/"})
        return httpx.Response(200, json={"book": {"bookId": "32088687", "progress": 12}})

    transport = httpx.MockTransport(handler)
    orig_init = httpx.AsyncClient.__init__
    monkeypatch.setattr(httpx.AsyncClient, "__init__", lambda self, **kw: orig_init(self, transport=transport, **kw))
    client = WeReadClient(profile=profile, cookies={"wr_vid": "100000001", "wr_skey": "old"}, wrpa_client=DummyWrpa())
    res = await client.get_progress("32088687")
    assert res["book"]["progress"] == 12
    assert client.cookies["wr_skey"] == "newkey99"
    assert calls == ["/web/book/getProgress", "/web/login/renewal", "/web/book/getProgress"]


@pytest.mark.asyncio
async def test_poll_login_timeout_returns_waiting(monkeypatch):
    profile = BrowserEnvFactory.create_profile(seed="u2", preset_id="win11_edge_131")

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("long poll timeout", request=request)

    transport = httpx.MockTransport(handler)
    orig_init = httpx.AsyncClient.__init__
    monkeypatch.setattr(httpx.AsyncClient, "__init__", lambda self, **kw: orig_init(self, transport=transport, **kw))
    client = WeReadClient(profile=profile, cookies={}, wrpa_client=DummyWrpa())
    res = await client.poll_login_and_init("demo-uid")
    assert res["status"] == "waiting"
    await client.aclose()


@pytest.mark.asyncio
async def test_client_reuses_pool_and_concurrent_sync_shelf(monkeypatch):
    profile = BrowserEnvFactory.create_profile(seed="u3", preset_id="win11_edge_131")
    init_count = 0
    missing_ids = [f"b{i}" for i in range(75)]

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/web/shelf/sync":
            return httpx.Response(200, json={
                "books": [{"bookId": "b_main", "title": "Main"}],
                "rawIndexes": [{"bookId": bid} for bid in missing_ids],
                "archive": [{"name": "技术", "bookIds": ["b_main", "b0"]}],
                "bookProgress": [{"bookId": "b_main", "progress": 50, "readingTime": 1200}],
            })
        body = json.loads(request.content.decode())
        return httpx.Response(200, json={"books": [{"bookId": bid, "title": bid} for bid in body["bookIds"]]})

    transport = httpx.MockTransport(handler)
    orig_init = httpx.AsyncClient.__init__

    def fake_init(self, **kw):
        nonlocal init_count
        init_count += 1
        orig_init(self, transport=transport, **kw)

    monkeypatch.setattr(httpx.AsyncClient, "__init__", fake_init)
    client = WeReadClient(profile=profile, cookies={"wr_vid": "123", "wr_skey": "abc"}, wrpa_client=DummyWrpa())
    res = await client.sync_shelf()
    await client.aclose()
    assert len(res["books"]) == 76
    assert init_count == 1
