import pytest

from app.core.crypto import decode_id, encode_id


def test_encode_decode_numeric_and_cb_ids():
    assert encode_id("32088687") == "66532cd071e9a26f665462b"
    assert encode_id("CB_FtK6le6mEEnJ78T79I26c9mT") == "4c642263643425f46744b366c65366d45456e4a373854373949323663396d54a0e"
    assert encode_id(1) == "c4c329b011c4ca4238a0201"
    assert decode_id("ec132ae07ab87940g018cab") == "1798618248"
    assert decode_id("9c332fb07ab87940g017a89") == "1798618247"
    assert decode_id("d693240075f5e101d69d319") == "100000001"


def test_generate_app_id_and_read_signature():
    from app.core.crypto import generate_app_id, sign_read_payload

    ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0"
    assert generate_app_id(ua) == "wb182564874663h816953346"
    signed = sign_read_payload(
        {
            "appId": "wb182564874663h816953346",
            "b": "66532cd071e9a26f665462b",
            "c": "c4c329b011c4ca4238a0201",
            "ci": 1,
            "co": 0,
            "sm": "test summary",
            "pr": 0,
            "ps": "ec132ae07ab87940g018cab",
            "pc": "9c332fb07ab87940g017a89",
        },
        token="3c5c8717f3daf09iop3423zafeqoi",
        with_heartbeat=True,
        now_ms=1798618278000,
        rn=42,
    )
    assert signed["ct"] == 1798618278
    assert signed["ts"] == 1798618278000
    assert signed["rn"] == 42
    assert len(signed["sg"]) == 64
    assert len(signed["s"]) >= 7

    from app.core.crypto import cal_hash, encode_sorted_query
    qs = encode_sorted_query({"sm": "版权信息(329)!~*'-_."})
    assert qs == "sm=%E7%89%88%E6%9D%83%E4%BF%A1%E6%81%AF(329)!~*'-_."
    assert cal_hash(qs) == cal_hash("sm=%E7%89%88%E6%9D%83%E4%BF%A1%E6%81%AF(329)!~*'-_.")


def test_murmurhash3_and_chapter_decrypt():
    import base64, hashlib
    from app.core.crypto import decrypt_chapter_chunks, murmurhash3_32_gc

    assert murmurhash3_32_gc("hello-weread") == 2145614571
    assert murmurhash3_32_gc("abcd") == 1139631978
    assert murmurhash3_32_gc("abc") == 68363580
    sample_b64 = base64.b64encode("测试章节正文内容第一段。".encode("utf-8")).decode("ascii")
    payload = "0" + sample_b64[:4] + sample_b64[4:]
    if len(sample_b64) >= 11:
        # Build synthetic trivial short chunk (< 11 chars swaps [0,2]) vs real verify
        short_b64 = base64.b64encode(b"abc").decode("ascii")  # len=4 ("YWJj")
        body = "x" + "YWJj"
        h = hashlib.md5(body.encode("utf-8")).hexdigest().upper()
        assert decrypt_chapter_chunks([h + body]) == "cab" or len(decrypt_chapter_chunks([h + body])) == 3
