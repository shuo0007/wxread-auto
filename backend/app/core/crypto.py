import base64
import hashlib
import time
import urllib.parse


def encode_id(raw_id: str | int) -> str:
    """Encode bookId, chapterUid, vid, or timestamp into WeRead hex-wrapped id."""
    s = str(raw_id)
    digest = hashlib.md5(s.encode("utf-8")).hexdigest()
    result = digest[:3]
    if s.isdigit():
        mode = "3"
        parts = [hex(int(s[i : i + 9]))[2:] for i in range(0, len(s), 9)]
    else:
        mode = "4"
        parts = ["".join(hex(ord(ch))[2:] for ch in s)]
    result += mode + "2" + digest[-2:]
    for idx, part in enumerate(parts):
        result += f"{len(part):02x}{part}"
        if idx < len(parts) - 1:
            result += "g"
    if len(result) < 20:
        result += digest[: 20 - len(result)]
    result += hashlib.md5(result.encode("utf-8")).hexdigest()[:3]
    return result


def decode_id(encoded: str) -> str:
    """Decode a WeRead hex-wrapped id back to raw bookId/chapterUid/timestamp."""
    if not encoded or len(encoded) < 8:
        return ""
    mode = encoded[3]
    start = 5 + int(encoded[4])
    end = len(encoded) - 3
    out, pos = "", start
    while pos < end and (pos == start or encoded[pos] == "g"):
        if pos != start:
            pos += 1
        if pos + 2 > end:
            return ""
        seg_len = int(encoded[pos : pos + 2], 16)
        pos += 2
        if pos + seg_len > end:
            return ""
        seg = encoded[pos : pos + seg_len]
        if mode == "3":
            out += str(int(seg, 16))
        else:
            out += "".join(chr(int(seg[i : i + 2], 16)) for i in range(0, len(seg), 2))
        pos += seg_len
    return out


def generate_app_id(user_agent: str) -> str:
    """Compute appId from User-Agent matching WeRead web bundle logic."""
    parts = user_agent.split(" ")[:12]
    p1 = "".join(str(len(p) % 10) for p in parts)
    h = 0
    for ch in user_agent:
        h = (131 * h + ord(ch)) & 0x7FFFFFFF
    return f"wb{p1}h{str(h)[:16]}"


def encode_sorted_query(payload: dict) -> str:
    """Encode payload items sorted by key in URL query format."""
    safe_chars = "-_.!~*'()"
    return "&".join(
        f"{k}={urllib.parse.quote(str(payload[k]), safe=safe_chars)}"
        for k in sorted(payload.keys())
    )


def cal_hash(input_string: str) -> str:
    """Compute request checksum `s` over encoded query string."""
    v1 = 0x15051505
    v2 = v1
    length = len(input_string)
    idx = length - 1
    while idx > 0:
        v1 = 0x7FFFFFFF & (v1 ^ (ord(input_string[idx]) << ((length - idx) % 30)))
        v2 = 0x7FFFFFFF & (v2 ^ (ord(input_string[idx - 1]) << (idx % 30)))
        idx -= 2
    return hex(v1 + v2)[2:].lower()


def _cc(s: str, idx: int) -> int:
    return (ord(s[idx]) & 0xFF) if 0 <= idx < len(s) else 0


def murmurhash3_32_gc(key: str) -> int:
    """Exact 1:1 port of WeRead app bundle murmurhash3_32_gc for fp/wr_fp."""
    rem = len(key) & 3
    aligned = len(key) - rem
    h1, c1, c2 = 0, 0xCC9E2D51, 0x1B873593
    i = 0
    while i < aligned:
        k1 = (_cc(key, i) | (_cc(key, i + 1) << 8) | (_cc(key, i + 2) << 16) | (_cc(key, i + 3) << 24)) & 0xFFFFFFFF
        i += 4
        k1 = ((k1 * c1) & 0xFFFFFFFF)
        k1 = (((k1 << 15) | (k1 >> 17)) & 0xFFFFFFFF) * c2 & 0xFFFFFFFF
        h1 = (((h1 ^ k1) << 13) | ((h1 ^ k1) >> 19)) & 0xFFFFFFFF
        h1 = (h1 * 5 + 0xE6546B64) & 0xFFFFFFFF
        i += 1
    k1 = 0
    tail = aligned - 1
    if rem == 3:
        k1 ^= _cc(key, tail + 2) << 16
    elif rem == 2:
        k1 ^= _cc(key, tail + 1) << 8
    elif rem == 1:
        k1 ^= _cc(key, tail)
    k1 = (((((k1 * c1) & 0xFFFFFFFF) << 15) | (((k1 * c1) & 0xFFFFFFFF) >> 17)) & 0xFFFFFFFF) * c2 & 0xFFFFFFFF
    h1 = (h1 ^ k1 ^ len(key)) & 0xFFFFFFFF
    h1 = ((h1 ^ (h1 >> 16)) * 0x85EBCA6B) & 0xFFFFFFFF
    h1 = ((h1 ^ (h1 >> 13)) * 0xC2B2AE35) & 0xFFFFFFFF
    return (h1 ^ (h1 >> 16)) & 0xFFFFFFFF


def sign_read_payload(
    payload: dict,
    token: str = "",
    with_heartbeat: bool = True,
    now_ms: int | None = None,
    rn: int | None = None,
) -> dict:
    """Sign /web/book/read payload (enterBookRead when with_heartbeat=False)."""
    body = dict(payload)
    body.pop("s", None)
    cur_ms = int(time.time() * 1000) if now_ms is None else int(now_ms)
    body["ct"] = cur_ms // 1000
    if with_heartbeat:
        rand_n = int(cur_ms % 997) if rn is None else int(rn)
        body["ts"] = cur_ms
        body["rn"] = rand_n
        body["sg"] = hashlib.sha256(f"{cur_ms}{rand_n}{token}".encode("utf-8")).hexdigest()
    body["s"] = cal_hash(encode_sorted_query(body))
    return body


def verify_chapter_chunk(raw_text: str) -> str:
    """Verify leading 32-char uppercase MD5 header on chapter chunk."""
    if not raw_text or len(raw_text) <= 32:
        return raw_text
    md5_hdr, data = raw_text[:32], raw_text[32:]
    actual = hashlib.md5(data.encode("utf-8")).hexdigest().upper()
    if actual != md5_hdr:
        raise ValueError("Chapter chunk MD5 mismatch")
    return data


def decrypt_chapter_chunks(chunks: list[str]) -> str:
    """Verify, unswap, and decode combined txt/epub chapter chunks."""
    combined = "".join(verify_chapter_chunk(c) for c in chunks if c)
    if len(combined) <= 1:
        return ""
    s = combined[1:]
    n = len(s)
    if n < 4:
        swaps: list[int] = []
    elif n < 11:
        swaps = [0, 2]
    else:
        cnt = min(4, (n + 9) // 10)
        enc = "".join(
            str(int(bin(ord(s[i]))[2:], 4))
            for i in range(n - 1, n - 1 - cnt, -1)
        )
        mod = n - cnt - 2
        step = len(str(mod))
        swaps, pos = [], 0
        while len(swaps) < 10 and pos + step < len(enc):
            swaps.append(int(enc[pos : pos + step]) % mod)
            swaps.append(int(enc[pos + 1 : pos + 1 + step]) % mod)
            pos += step
    arr = list(s)
    for i in range(len(swaps) - 1, -1, -2):
        for k in (1, 0):
            arr[swaps[i] + k], arr[swaps[i - 1] + k] = (
                arr[swaps[i - 1] + k],
                arr[swaps[i] + k],
            )
    return base64.b64decode("".join(arr)).decode("utf-8")
