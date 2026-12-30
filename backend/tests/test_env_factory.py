from app.core.env_factory import BrowserEnvFactory


def test_env_factory_deterministic_profile_and_alignment():
    p1 = BrowserEnvFactory.create_profile(seed="acct-1", preset_id="win11_edge_131")
    p2 = BrowserEnvFactory.create_profile(seed="acct-1", preset_id="win11_edge_131")
    assert p1.fp == p2.fp
    assert p1.wr_gid == p2.wr_gid
    assert p1.app_id == p2.app_id
    assert len(p1.wr_gid) == 9
    headers = p1.to_http_headers("https://weread.qq.com/web/reader/123")
    wrpa_env = p1.to_wrpa_env("wr_vid=123", "https://weread.qq.com/web/reader/123")
    assert headers["User-Agent"] == wrpa_env["userAgent"]
    cookies = BrowserEnvFactory.ensure_account_cookies({"wr_vid": "100000001"}, p1)
    assert cookies["wr_fp"] == p1.fp
    assert cookies["wr_localvid"] == "d693240075f5e101d69d319"
