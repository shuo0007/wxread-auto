from typing import Any
from pydantic import BaseModel, Field


class PanelLoginReq(BaseModel):
    password: str


class VerifyCodeReq(BaseModel):
    uid: str
    otp: str
    cached_params: dict[str, Any] | None = None


class TaskCreateReq(BaseModel):
    account_id: int = 1
    book_id: str
    book_title: str = ""
    mode: str = "duration"
    target_minutes: int = Field(default=30, ge=1, le=600)
    schedule_type: str = "daily"
    cron_expr: str = "0 8 * * *"
    run_at: str = ""
    time_window_end: str = ""
    jitter_minutes: int = Field(default=5, ge=0, le=60)
    current_chapter_uid: int = 0
    enabled: bool = True


class TaskUpdateReq(BaseModel):
    target_minutes: int | None = Field(default=None, ge=1, le=600)
    schedule_type: str | None = None
    cron_expr: str | None = None
    run_at: str | None = None
    time_window_end: str | None = None
    jitter_minutes: int | None = Field(default=None, ge=0, le=60)
    current_chapter_uid: int | None = None
    enabled: bool | None = None


class TaskBatchReq(BaseModel):
    enabled: bool


class SettingsUpdateReq(BaseModel):
    panel_password: str | None = None
    weread_api_key: str | None = None
    push_channel: str | None = None
    push_target: str | None = None
    preset_id: str | None = None
    daily_goal_minutes: int | None = Field(default=None, ge=5, le=1440)
