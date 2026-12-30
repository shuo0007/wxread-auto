from dataclasses import dataclass, field
import hashlib
import json
import random
from typing import Any

from .crypto import encode_id, generate_app_id, murmurhash3_32_gc


@dataclass
class BrowserEnvProfile:
    """Consistent browser environment profile shared by HTTP headers and WRPA VM."""

    profile_id: str
    user_agent: str
    app_version: str
    platform: str
    vendor: str
    language: str
    languages: list[str]
    hardware_concurrency: int
    device_memory: int
    max_touch_points: int
    screen_width: int
    screen_height: int
    avail_width: int
    avail_height: int
    inner_width: int
    inner_height: int
    device_pixel_ratio: float
    timezone: str
    timezone_offset: int
    sec_ch_ua: str
    sec_ch_ua_platform: str
    sec_ch_ua_mobile: str = "?0"
    webgl_vendor: str = "Google Inc. (NVIDIA)"
    webgl_renderer: str = "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)"
    canvas_hash: int = 0
    webgl_hash: int = 0
    fp: str = ""
    wr_gid: str = ""
    app_id: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "profile_id": self.profile_id,
            "user_agent": self.user_agent,
            "app_version": self.app_version,
            "platform": self.platform,
            "vendor": self.vendor,
            "language": self.language,
            "languages": self.languages,
            "hardware_concurrency": self.hardware_concurrency,
            "device_memory": self.device_memory,
            "max_touch_points": self.max_touch_points,
            "screen_width": self.screen_width,
            "screen_height": self.screen_height,
            "avail_width": self.avail_width,
            "avail_height": self.avail_height,
            "inner_width": self.inner_width,
            "inner_height": self.inner_height,
            "device_pixel_ratio": self.device_pixel_ratio,
            "timezone": self.timezone,
            "timezone_offset": self.timezone_offset,
            "sec_ch_ua": self.sec_ch_ua,
            "sec_ch_ua_platform": self.sec_ch_ua_platform,
            "sec_ch_ua_mobile": self.sec_ch_ua_mobile,
            "webgl_vendor": self.webgl_vendor,
            "webgl_renderer": self.webgl_renderer,
            "canvas_hash": self.canvas_hash,
            "webgl_hash": self.webgl_hash,
            "fp": self.fp,
            "wr_gid": self.wr_gid,
            "app_id": self.app_id,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "BrowserEnvProfile":
        if not isinstance(data, dict) or not data:
            return BrowserEnvFactory.create_profile()
        defaults = BrowserEnvFactory.create_profile(preset_id=data.get("profile_id")).to_dict()
        defaults.update(data)
        valid_keys = set(defaults.keys())
        return cls(**{k: v for k, v in defaults.items() if k in valid_keys})

    def to_http_headers(self, referer: str = "https://weread.qq.com/web/shelf") -> dict[str, str]:
        return {
            "User-Agent": self.user_agent,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": f"{self.language},zh;q=0.9,en;q=0.8",
            "Origin": "https://weread.qq.com",
            "Referer": referer,
            "sec-ch-ua": self.sec_ch_ua,
            "sec-ch-ua-mobile": self.sec_ch_ua_mobile,
            "sec-ch-ua-platform": self.sec_ch_ua_platform,
        }

    def to_wrpa_env(self, cookie: str, page_url: str, referer: str = "https://weread.qq.com/") -> dict[str, Any]:
        return {
            "profileId": self.profile_id,
            "userAgent": self.user_agent,
            "language": self.language,
            "languages": self.languages,
            "platform": self.platform,
            "hardwareConcurrency": self.hardware_concurrency,
            "deviceMemory": self.device_memory,
            "vendor": self.vendor,
            "screenWidth": self.screen_width,
            "screenHeight": self.screen_height,
            "availWidth": self.avail_width,
            "availHeight": self.avail_height,
            "innerWidth": self.inner_width,
            "innerHeight": self.inner_height,
            "devicePixelRatio": self.device_pixel_ratio,
            "cookie": cookie,
            "pageUrl": page_url,
            "referrer": referer,
        }


DEVICE_PRESETS: list[dict[str, Any]] = [
    {
        "profile_id": "win11_edge_131",
        "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
        "app_version": "5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
        "platform": "Win32",
        "vendor": "Google Inc.",
        "screen_width": 1536, "screen_height": 864,
        "avail_width": 1536, "avail_height": 816,
        "inner_width": 1536, "inner_height": 735,
        "device_pixel_ratio": 1.25,
        "hardware_concurrency": 8, "device_memory": 8,
        "sec_ch_ua": '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "sec_ch_ua_platform": '"Windows"',
    },
    {
        "profile_id": "win11_chrome_131",
        "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "app_version": "5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "platform": "Win32",
        "vendor": "Google Inc.",
        "screen_width": 1920, "screen_height": 1080,
        "avail_width": 1920, "avail_height": 1032,
        "inner_width": 1920, "inner_height": 945,
        "device_pixel_ratio": 1.0,
        "hardware_concurrency": 16, "device_memory": 8,
        "sec_ch_ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "sec_ch_ua_platform": '"Windows"',
    },
    {
        "profile_id": "mac_chrome_131",
        "user_agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "app_version": "5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "platform": "MacIntel",
        "vendor": "Google Inc.",
        "screen_width": 1440, "screen_height": 900,
        "avail_width": 1440, "avail_height": 875,
        "inner_width": 1440, "inner_height": 789,
        "device_pixel_ratio": 2.0,
        "hardware_concurrency": 8, "device_memory": 8,
        "sec_ch_ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "sec_ch_ua_platform": '"macOS"',
    },
]


class BrowserEnvFactory:
    """Constructs coherent, deterministic browser fingerprints and runtime profiles."""

    @staticmethod
    def build_fp_object(profile: BrowserEnvProfile) -> dict[str, Any]:
        return {
            "appCodeName": "Mozilla",
            "appName": "Netscape",
            "appVersion": profile.app_version,
            "canvas": profile.canvas_hash,
            "cookieEnabled": True,
            "deviceMemory": profile.device_memory,
            "devicePixelRatio": int(profile.device_pixel_ratio),
            "doNotTrack": None,
            "hardwareConcurrency": profile.hardware_concurrency,
            "language": profile.language,
            "languages": profile.languages,
            "maxTouchPoints": profile.max_touch_points,
            "platform": profile.platform,
            "product": "Gecko",
            "productSub": "20030107",
            "timezone": profile.timezone,
            "timezoneOffset": profile.timezone_offset,
            "touchSupport": profile.max_touch_points > 0,
            "userAgent": profile.user_agent,
            "vendor": profile.vendor,
            "vendorSub": "",
            "webgl": profile.webgl_hash or None,
            "webglInfo": None,
        }

    @classmethod
    def create_profile(
        cls,
        seed: str | None = None,
        preset_id: str | None = None,
        custom_ua: str | None = None,
    ) -> BrowserEnvProfile:
        rng = random.Random(seed) if seed else random.SystemRandom()
        preset = next((p for p in DEVICE_PRESETS if p["profile_id"] == preset_id), None)
        if preset is None:
            preset = rng.choice(DEVICE_PRESETS)
        ua = custom_ua or preset["user_agent"]
        app_ver = ua[8:] if ua.startswith("Mozilla/") else preset["app_version"]
        canvas_seed = f"canvas::{preset['profile_id']}::{ua}::{rng.randint(1000, 999999)}"
        canvas_hash = murmurhash3_32_gc(canvas_seed)
        profile = BrowserEnvProfile(
            profile_id=preset["profile_id"],
            user_agent=ua,
            app_version=app_ver,
            platform=preset["platform"],
            vendor=preset["vendor"],
            language="zh-CN",
            languages=["zh-CN", "zh", "en"],
            hardware_concurrency=preset["hardware_concurrency"],
            device_memory=preset["device_memory"],
            max_touch_points=0,
            screen_width=preset["screen_width"],
            screen_height=preset["screen_height"],
            avail_width=preset["avail_width"],
            avail_height=preset["avail_height"],
            inner_width=preset["inner_width"],
            inner_height=preset["inner_height"],
            device_pixel_ratio=preset["device_pixel_ratio"],
            timezone="Asia/Shanghai",
            timezone_offset=-480,
            sec_ch_ua=preset["sec_ch_ua"],
            sec_ch_ua_platform=preset["sec_ch_ua_platform"],
            canvas_hash=canvas_hash,
            wr_gid=str(rng.randint(200_000_000, 299_999_999)),
            app_id=generate_app_id(ua),
        )
        fp_json = json.dumps(cls.build_fp_object(profile), indent=4, separators=(", ", ": "))
        profile.fp = str(murmurhash3_32_gc(fp_json))
        return profile

    @staticmethod
    def ensure_account_cookies(cookies: dict[str, str], profile: BrowserEnvProfile) -> dict[str, str]:
        merged = dict(cookies)
        merged.setdefault("wr_fp", profile.fp)
        merged.setdefault("wr_gid", profile.wr_gid)
        vid = merged.get("wr_vid", "")
        if vid and "wr_localvid" not in merged:
            merged["wr_localvid"] = encode_id(vid)
        merged.setdefault("wr_ql", "0")
        return merged
