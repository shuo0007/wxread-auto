from datetime import datetime, timedelta, timezone
from fastapi import Depends, HTTPException, Header
import jwt

from ..core.config import settings


def create_panel_token() -> str:
    exp = datetime.now(timezone.utc) + timedelta(hours=settings.jwt_expire_hours)
    secret = settings.get_effective_jwt_secret()
    return jwt.encode({"sub": "panel_admin", "exp": exp}, secret, algorithm="HS256")


def require_panel_auth(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="未提供登录凭证")
    token = authorization.split(" ", 1)[1].strip()
    try:
        claims = jwt.decode(token, settings.get_effective_jwt_secret(), algorithms=["HS256"])
        return str(claims.get("sub", "panel_admin"))
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail=f"登录凭证已失效: {exc}") from exc
