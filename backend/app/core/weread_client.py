import asyncio
import json
import os
import random
import re
import time
import urllib.parse
from typing import Any, Callable, Awaitable

import httpx

try:
    import h2 as _h2_mod  # noqa: F401
    _HAS_H2 = True
except Exception:
    _HAS_H2 = False

_ORIG_HTTPX_INIT = httpx.AsyncClient.__init__

from .crypto import cal_hash, decrypt_chapter_chunks, encode_id, encode_sorted_query, sign_read_payload
from .env_factory import BrowserEnvFactory, BrowserEnvProfile
from .telemetry import telemetry
from .wrpa_client import WrpaClient


BASE_URL = "https://weread.qq.com"
DEFAULT_TOKEN = "3c5c8717f3daf09iop3423zafeqoi"
AUTH_EXPIRED_CODES = {-2010, -2012, -2013}
TOKEN_REFRESH_CODE = -2054
CAPTCHA_CODE = -2041


class WeReadAuthError(RuntimeError):
    """Raised when session cookies expire and cannot be renewed automatically."""


class WeReadCaptchaError(RuntimeError):
    """Raised when server requests TencentCaptcha (-2041)."""


class WeReadClient:
    """Async WeRead web protocol client with persistent env profile & auto-renewal."""

    def __init__(
        self,
        profile: BrowserEnvProfile,
        cookies: dict[str, str] | None = None,
        wrpa_client: WrpaClient | None = None,
        on_cookies_updated: Callable[[dict[str, str]], Awaitable[None]] | None = None,
        timeout: float = 20.0,
    ):
        self.profile = profile
        self.cookies = BrowserEnvFactory.ensure_account_cookies(cookies or {}, profile)
        self.wrpa = wrpa_client or WrpaClient()
        self.on_cookies_updated = on_cookies_updated
        self.timeout = timeout
        self.token = DEFAULT_TOKEN
        self._client: httpx.AsyncClient | None = None

    def _get_http_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            has_proxy = bool(os.environ.get("HTTP_PROXY") or os.environ.get("HTTPS_PROXY"))
            limits = httpx.Limits(max_connections=20, max_keepalive_connections=10, keepalive_expiry=60.0)
            kwargs: dict[str, Any] = {
                "timeout": httpx.Timeout(self.timeout, connect=6.0),
                "trust_env": has_proxy,
                "limits": limits,
            }
            if not has_proxy and httpx.AsyncClient.__init__ is _ORIG_HTTPX_INIT:
                kwargs["transport"] = httpx.AsyncHTTPTransport(local_address="0.0.0.0", limits=limits, http2=_HAS_H2)
                kwargs["http2"] = _HAS_H2
            self._client = httpx.AsyncClient(**kwargs)
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def prewarm_tls(self) -> None:
        try:
            client = self._get_http_client()
            await client.get(f"{BASE_URL}/web/getConfig", headers=self.profile.to_http_headers(), timeout=5.0)
            client.cookies.clear()
        except Exception:
            pass

    def _merge_set_cookies(self, response: httpx.Response) -> bool:
        changed = False
        for k, v in response.cookies.items():
            if self.cookies.get(k) != v:
                self.cookies[k] = v
                changed = True
        if "wr_vid" in self.cookies and "wr_localvid" not in self.cookies:
            self.cookies["wr_localvid"] = encode_id(self.cookies["wr_vid"])
            changed = True
        return changed

    async def request_json(
        self,
        method: str,
        path: str,
        json_body: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        page_url: str | None = None,
        referer: str | None = None,
        extra_headers: dict[str, str] | None = None,
        auto_renew: bool = True,
        request_timeout: float | None = None,
    ) -> dict[str, Any]:
        target_page = page_url or "https://weread.qq.com/web/shelf"
        ref = referer or target_page
        headers = self.profile.to_http_headers(referer=ref)
        if self.cookies:
            headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in self.cookies.items() if v is not None)
        if extra_headers:
            headers.update(extra_headers)
        if not path.startswith("http"):
            wrpa = await self.wrpa.sign(
                profile=self.profile,
                cookies=self.cookies,
                page_url=target_page,
                referer=ref,
                body=json_body if method.upper() == "POST" else None,
                query=params if method.upper() == "GET" else None,
            )
            headers["x-wrpa-0"] = wrpa
        url = path if path.startswith("http") else f"{BASE_URL}{path}"
        client = self._get_http_client()
        req_kw: dict[str, Any] = {"json": json_body, "params": params, "headers": headers}
        if request_timeout is not None:
            req_kw["timeout"] = request_timeout
        t0 = time.perf_counter()
        resp = await client.request(method.upper(), url, **req_kw)
        telemetry.record_weread_rtt(path, (time.perf_counter() - t0) * 1000.0)
        changed = self._merge_set_cookies(resp)
        client.cookies.clear()
        if changed and self.on_cookies_updated:
            await self.on_cookies_updated(dict(self.cookies))
        data = resp.json() if "application/json" in resp.headers.get("content-type", "") or resp.text.startswith("{") else {"raw": resp.text}
        err_code = data.get("errCode") if isinstance(data, dict) else None
        if auto_renew and err_code in AUTH_EXPIRED_CODES and path != "/web/login/renewal":
            if await self.renew_cookie(path):
                return await self.request_json(
                    method, path, json_body=json_body, params=params,
                    page_url=page_url, referer=referer, extra_headers=extra_headers, auto_renew=False
                )
            raise WeReadAuthError(f"Cookie expired (errCode={err_code}) and renewal failed")
        if err_code == CAPTCHA_CODE:
            raise WeReadCaptchaError(f"TencentCaptcha required (errCode={err_code})")
        return data

    async def renew_cookie_state(self, rq_path: str = "/web/shelf") -> str:
        """Refresh wr_skey via /web/login/renewal -> 'ok' | 'expired' | 'network_error'."""
        ql = self.cookies.get("wr_ql") == "1"
        try:
            data = await self.request_json(
                "POST",
                "/web/login/renewal",
                json_body={"rq": urllib.parse.quote(rq_path, safe=""), "ql": ql},
                auto_renew=False,
            )
        except httpx.HTTPError:
            return "network_error"
        except Exception:
            return "network_error"
        if not isinstance(data, dict):
            return "network_error"
        if data.get("succ") == 1 or data.get("errCode") == -12013:
            return "ok"
        if data.get("errCode") in AUTH_EXPIRED_CODES or data.get("errCode") == -12010 or data.get("succ") == 0:
            return "expired"
        return "network_error"

    async def renew_cookie(self, rq_path: str = "/web/shelf") -> bool:
        """Refresh wr_skey via /web/login/renewal and persist updated cookies."""
        return (await self.renew_cookie_state(rq_path)) == "ok"

    async def get_login_uid(self, reauth: bool = False) -> dict[str, Any]:
        body = {"purpose": "reauth"} if reauth else {}
        data = await self.request_json("POST", "/web/login/getuid", json_body=body, auto_renew=False)
        uid = data.get("uid", "")
        vid = self.cookies.get("wr_vid", "")
        if reauth and vid:
            qr_url = f"{BASE_URL}/web/confirm/auth?pf=2&uid={urllib.parse.quote(uid)}&forceLogin=1&vid={vid}"
        else:
            qr_url = f"{BASE_URL}/web/confirm?pf=2&uid={urllib.parse.quote(uid)}"
        return {"uid": uid, "qr_url": qr_url, "raw": data}

    async def poll_login_and_init(self, uid: str, otp: str | None = None, cached_params: dict | None = None) -> dict[str, Any]:
        """Poll getinfo -> weblogin -> session/init on warm persistent pool."""
        if cached_params is None:
            try:
                info = await self.request_json(
                    "POST", "/web/login/getinfo", json_body={"uid": uid}, auto_renew=False, request_timeout=25.0
                )
            except httpx.TimeoutException:
                return {"status": "waiting", "scanned": False, "info": {}}
            if info.get("isExpired") or info.get("errCode") in (-12010, -2010):
                return {"status": "expired", "data": info}
            if not (info.get("vid") and info.get("skey") and info.get("code")):
                return {"status": "waiting", "scanned": bool(info.get("vid") or info.get("scaned")), "info": info}
            login_req = {
                "vid": info["vid"],
                "skey": info["skey"],
                "code": info["code"],
                "fp": self.profile.fp,
                "isAutoLogout": info.get("isAutoLogout", 0),
                "uid": uid,
            }
            pf = info.get("pf", 2)
        else:
            login_req = dict(cached_params)
            pf = login_req.pop("_pf", 2)
        if otp:
            login_req["otp"] = otp
        res = await self.request_json("POST", "/web/login/weblogin", json_body=login_req, auto_renew=False)
        if res.get("needRemoteLoginVerify"):
            login_req["_pf"] = pf
            return {"status": "need_otp", "cached_params": login_req, "data": res}
        if res.get("verifyCodeExpired") or res.get("reachMaxAttemptTimes"):
            return {"status": "expired", "data": res}
        if res.get("isVerifyFailed"):
            return {"status": "otp_failed", "data": res}
        if res.get("vid") and res.get("accessToken") and res.get("refreshToken"):
            init_res = await self.request_json(
                "POST",
                "/web/login/session/init",
                json_body={
                    "vid": res["vid"],
                    "skey": res["accessToken"],
                    "rt": res["refreshToken"],
                    "pf": pf,
                    "ql": 0,
                },
                auto_renew=False,
            )
            self.cookies = BrowserEnvFactory.ensure_account_cookies(self.cookies, self.profile)
            if self.on_cookies_updated:
                await self.on_cookies_updated(dict(self.cookies))
            return {"status": "success", "vid": str(res["vid"]), "init": init_res, "cookies": dict(self.cookies)}
        return {"status": "error", "data": res}

    async def sync_shelf(self) -> dict[str, Any]:
        """Fetch full shelf books, archives, and reading progress via GET sync + POST syncBook."""
        data = await self.request_json("GET", "/web/shelf/sync", params={})
        books = list(data.get("books") or data.get("rawBooks") or [])
        archives = list(data.get("archive") or [])
        progress_list = list(data.get("bookProgress") or [])
        progress_map = {str(p.get("bookId")): p for p in progress_list if p.get("bookId")}
        known_ids = {str(b.get("bookId")) for b in books if b.get("bookId")}
        all_ids: list[str] = list(known_ids)
        for item in data.get("rawIndexes") or []:
            bid = str(item.get("bookId") or "")
            if bid and bid not in known_ids:
                all_ids.append(bid)
        for arch in archives:
            for bid in arch.get("bookIds") or []:
                s_bid = str(bid)
                if s_bid not in known_ids and s_bid not in all_ids:
                    all_ids.append(s_bid)
        missing = [bid for bid in all_ids if bid not in known_ids]
        if missing:
            sem = asyncio.Semaphore(4)

            async def _fetch_batch(batch: list[str]) -> list[dict[str, Any]]:
                async with sem:
                    more = await self.request_json("POST", "/web/shelf/syncBook", json_body={"bookIds": batch})
                    return list(more.get("books") or [])

            batches = [missing[i : i + 50] for i in range(0, len(missing), 50)]
            for res_books in await asyncio.gather(*(_fetch_batch(b) for b in batches)):
                for b in res_books:
                    bid = str(b.get("bookId") or "")
                    if bid and bid not in known_ids:
                        known_ids.add(bid)
                        books.append(b)
        arch_by_book: dict[str, list[str]] = {}
        for arch in archives:
            name = (arch.get("name") or "").strip()
            for bid in arch.get("bookIds") or []:
                arch_by_book.setdefault(str(bid), []).append(name)
        for b in books:
            bid = str(b.get("bookId", ""))
            b["archives"] = arch_by_book.get(bid, [])
            b["progressInfo"] = progress_map.get(bid, {})
        return {"books": books, "archives": archives, "progressMap": progress_map}

    async def fetch_shelf_progress_light(self) -> dict[str, Any]:
        """Lightweight single-GET shelf sync for cross-book phone activity detection (~100ms)."""
        data = await self.request_json("GET", "/web/shelf/sync", params={})
        books = list(data.get("books") or data.get("rawBooks") or [])
        titles = {str(b.get("bookId")): str(b.get("title") or "") for b in books if b.get("bookId")}
        return {
            "bookProgress": list(data.get("bookProgress") or []),
            "bookTitles": titles,
        }

    async def get_book_info(self, book_id: str) -> dict[str, Any]:
        """Fetch official book metadata including totalWords and chapterSize."""
        reader_url = f"{BASE_URL}/web/reader/{encode_id(book_id)}"
        try:
            data = await self.request_json(
                "GET",
                "/web/book/info",
                params={"bookId": str(book_id)},
                page_url=reader_url,
                referer=reader_url,
            )
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    async def mark_book_finish(self, book_id: str, cancel: bool = False) -> dict[str, Any]:
        """Call official WeRead /web/book/markStatus to mark (or unmark) a book as finished."""
        reader_url = f"{BASE_URL}/web/reader/{encode_id(book_id)}"
        return await self.request_json(
            "POST",
            "/web/book/markStatus",
            json_body={
                "status": 4,
                "bookId": str(book_id),
                "isCancel": 1 if cancel else 0,
                "finishInfo": 0 if cancel else 1,
            },
            page_url=reader_url,
            referer=reader_url,
        )

    async def get_chapter_infos(self, book_id: str) -> list[dict[str, Any]]:
        reader_url = f"{BASE_URL}/web/reader/{encode_id(book_id)}"
        data = await self.request_json(
            "POST",
            "/web/book/chapterInfos",
            json_body={"bookIds": [str(book_id)]},
            page_url=reader_url,
            referer=reader_url,
        )
        items = data.get("data") or []
        if not items:
            return []
        return list(items[0].get("updated") or [])

    async def get_progress(self, book_id: str) -> dict[str, Any]:
        reader_url = f"{BASE_URL}/web/reader/{encode_id(book_id)}"
        return await self.request_json(
            "GET",
            "/web/book/getProgress",
            params={"bookId": str(book_id)},
            page_url=reader_url,
            referer=reader_url,
        )

    async def get_user_info(self, vid: str | None = None) -> dict[str, Any]:
        user_vid = str(vid or self.cookies.get("wr_vid") or "")
        if not user_vid:
            return {}
        try:
            data = await self.request_json(
                "GET",
                f"{BASE_URL}/api/userInfo",
                params={"userVid": user_vid},
                referer=f"{BASE_URL}/web/shelf",
                auto_renew=False,
            )
            if isinstance(data, dict) and data.get("name"):
                return data
        except Exception:
            pass
        return {}

    async def get_skill_apikey(self, create_if_empty: bool = True) -> str:
        params = {} if create_if_empty else {"only_show": "1"}
        try:
            data = await self.request_json(
                "GET",
                f"{BASE_URL}/api/skills/apikeyGet",
                params=params,
                referer=f"{BASE_URL}/r/weread-skills",
                auto_renew=False,
            )
            key = data.get("apikey") if isinstance(data, dict) else ""
            return str(key or "")
        except Exception:
            return ""

    async def refresh_reader_token(self, book_id: str) -> str:
        reader_url = f"{BASE_URL}/web/reader/{encode_id(book_id)}"
        data = await self.request_json("GET", "/web/getConfig", params={}, page_url=reader_url)
        tok = data.get("token")
        if isinstance(tok, str) and tok:
            self.token = tok
        return self.token

    async def fetch_chapter_text(
        self, book_id: str, chapter_uid: int | str, is_epub: bool, psvts: str, pclts: str
    ) -> str:
        """Fetch and decrypt chapter plain text for authentic summary `sm` extraction."""
        reader_url = f"{BASE_URL}/web/reader/{encode_id(book_id)}"
        base = {
            "b": encode_id(book_id),
            "c": encode_id(chapter_uid),
            "r": int(10000 * random.random()) ** 2,
            "st": 0,
            "ct": int(time.time()),
            "ps": psvts,
            "pc": pclts,
            "sc": 0,
        }
        paths = ["/web/book/chapter/e_0", "/web/book/chapter/e_1", "/web/book/chapter/e_3"] if is_epub else [
            "/web/book/chapter/t_0", "/web/book/chapter/t_1"
        ]
        async def _fetch_chunk(p: str) -> str:
            body = dict(base)
            body["s"] = cal_hash(encode_sorted_query(body))
            res = await self.request_json("POST", p, json_body=body, page_url=reader_url, referer=reader_url)
            return res.get("raw", "") if isinstance(res, dict) else ""

        chunks = [raw for raw in await asyncio.gather(*(_fetch_chunk(p) for p in paths)) if raw]
        if not chunks:
            return ""
        decoded = decrypt_chapter_chunks(chunks)
        return re.sub(r"<[^>]+>", "", decoded).strip()

    async def report_read(
        self,
        book_id: str,
        chapter_uid: int | str,
        chapter_idx: int,
        offset: int,
        summary: str,
        progress: int,
        psvts: str,
        pclts: str,
        with_heartbeat: bool = True,
        rt_seconds: int = 30,
    ) -> dict[str, Any]:
        reader_url = f"{BASE_URL}/web/reader/{encode_id(book_id)}"
        payload: dict[str, Any] = {
            "appId": self.profile.app_id,
            "b": encode_id(book_id),
            "c": encode_id(chapter_uid),
            "ci": int(chapter_idx),
            "co": int(offset),
            "sm": summary[:20],
            "pr": max(0, min(100, int(progress))),
            "ps": psvts,
            "pc": pclts,
        }
        if with_heartbeat:
            payload["rt"] = max(1, int(rt_seconds))
        signed = sign_read_payload(payload, token=self.token, with_heartbeat=with_heartbeat)
        res = await self.request_json(
            "POST", "/web/book/read", json_body=signed, page_url=reader_url, referer=reader_url
        )
        if isinstance(res, dict) and res.get("errCode") == TOKEN_REFRESH_CODE:
            await self.refresh_reader_token(book_id)
            signed = sign_read_payload(payload, token=self.token, with_heartbeat=with_heartbeat)
            res = await self.request_json(
                "POST", "/web/book/read", json_body=signed, page_url=reader_url, referer=reader_url
            )
        return res
