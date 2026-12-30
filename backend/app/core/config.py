import os
from pathlib import Path
import secrets
from pydantic_settings import BaseSettings

_PLACEHOLDER_SECRETS = {
    "",
    "change-me-in-prod-weread-secret-key-2026",
    "replace-with-random-long-secret-string",
}


class Settings(BaseSettings):
    app_name: str = "wxread-auto Console"
    data_dir: str = str(Path(__file__).resolve().parents[3] / "data")
    wrpa_url: str = "http://127.0.0.1:28765"
    panel_password: str = "weread123"
    jwt_secret: str = ""
    jwt_expire_hours: int = 168
    weread_api_key: str = ""
    default_preset_id: str = "win11_edge_131"
    host: str = "0.0.0.0"
    mobile_port: int = 26880
    desktop_port: int = 26881
    cookie_renew_hours: int = 6
    default_daily_goal_minutes: int = 60

    model_config = {"env_prefix": "WEREAD_", "env_file": ".env", "extra": "ignore"}

    @property
    def db_path(self) -> str:
        Path(self.data_dir).mkdir(parents=True, exist_ok=True)
        return os.path.join(self.data_dir, "weread.db")

    def get_effective_jwt_secret(self) -> str:
        if self.jwt_secret and self.jwt_secret not in _PLACEHOLDER_SECRETS:
            return self.jwt_secret
        Path(self.data_dir).mkdir(parents=True, exist_ok=True)
        secret_file = Path(self.data_dir) / ".jwt_secret"
        if secret_file.exists():
            val = secret_file.read_text(encoding="utf-8").strip()
            if val:
                return val
        val = secrets.token_hex(32)
        secret_file.write_text(val, encoding="utf-8")
        return val


settings = Settings()
