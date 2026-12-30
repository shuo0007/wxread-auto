import os
import urllib.parse
import httpx

_ORIG_INIT = httpx.AsyncClient.__init__


async def send_push_notification(channel: str, target: str, title: str, content: str) -> dict:
    """Send status alerts to Bark, PushPlus, ServerChan, Telegram, or custom Webhook."""
    if not channel or not target:
        return {"sent": False, "reason": "unconfigured"}
    has_proxy = bool(os.environ.get("HTTP_PROXY") or os.environ.get("HTTPS_PROXY"))
    kwargs = {"timeout": 10.0, "trust_env": has_proxy}
    if not has_proxy and httpx.AsyncClient.__init__ is _ORIG_INIT:
        kwargs["transport"] = httpx.AsyncHTTPTransport(local_address="0.0.0.0")
    async with httpx.AsyncClient(**kwargs) as client:
        if channel == "bark":
            t_q = urllib.parse.quote(title, safe="")
            c_q = urllib.parse.quote(content, safe="")
            url = f"{target.rstrip('/')}/{t_q}/{c_q}"
            r = await client.get(url)
            return {"sent": r.is_success, "status": r.status_code}
        if channel == "pushplus":
            r = await client.post(
                "https://www.pushplus.plus/send",
                json={"token": target, "title": title, "content": content},
            )
            return {"sent": r.is_success, "status": r.status_code}
        if channel == "serverchan":
            r = await client.post(
                f"https://sctapi.ftqq.com/{target}.send",
                data={"title": title, "desp": content},
            )
            return {"sent": r.is_success, "status": r.status_code}
        if channel == "telegram" and "|" in target:
            bot_token, chat_id = [x.strip() for x in target.split("|", 1)]
            r = await client.post(
                f"https://api.telegram.org/bot{bot_token}/sendMessage",
                json={"chat_id": chat_id, "text": f"{title}\n{content}"},
            )
            return {"sent": r.is_success, "status": r.status_code}
        if channel == "webhook":
            r = await client.post(target, json={"title": title, "content": content})
            return {"sent": r.is_success, "status": r.status_code}
    return {"sent": False, "reason": f"unknown channel {channel}"}
