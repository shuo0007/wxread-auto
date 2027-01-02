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
    target_minutes: int = Field(default=30, ge=1, le=720)
    schedule_type: str = "daily"
    cron_expr: str = "0 8 * * *"
    run_at: str = ""
    time_window_end: str = ""
    jitter_minutes: int = Field(default=5, ge=0, le=60)
    current_chapter_uid: int = 0
    enabled: bool = True
    words_per_hour: float = Field(default=4.0, ge=0.3, le=50.0)
    target_finish_days: int = Field(default=0, ge=0, le=3650)
    progress_sync_mode: str = "cloud_latest"
    on_finish_action: str = "mark_stop"
    auto_mark_finish: bool = True
    weight: int = Field(default=10, ge=1, le=100)
    priority: int = Field(default=100, ge=1, le=9999)
    in_smart_plan: bool = False


class TaskUpdateReq(BaseModel):
    target_minutes: int | None = Field(default=None, ge=1, le=720)
    schedule_type: str | None = None
    cron_expr: str | None = None
    run_at: str | None = None
    time_window_end: str | None = None
    jitter_minutes: int | None = Field(default=None, ge=0, le=60)
    current_chapter_uid: int | None = None
    enabled: bool | None = None
    words_per_hour: float | None = Field(default=None, ge=0.3, le=50.0)
    target_finish_days: int | None = Field(default=None, ge=0, le=3650)
    progress_sync_mode: str | None = None
    on_finish_action: str | None = None
    auto_mark_finish: bool | None = None
    weight: int | None = Field(default=None, ge=1, le=100)
    priority: int | None = Field(default=None, ge=1, le=9999)
    in_smart_plan: bool | None = None


class TaskBatchReq(BaseModel):
    enabled: bool


class TaskBatchAddSmartReq(BaseModel):
    book_ids: list[str] = Field(min_length=1, max_length=200)
    target_minutes: int = Field(default=60, ge=10, le=720)
    words_per_hour: float = Field(default=4.0, ge=0.3, le=50.0)
    in_smart_plan: bool = True


class BookEstimateReq(BaseModel):
    total_words: int | None = Field(default=None, ge=0)
    read_words: int | None = Field(default=None, ge=0)
    words_per_hour: float | None = Field(default=None, ge=0.3, le=50.0)
    target_finish_days: int | None = Field(default=None, ge=1, le=3650)
    daily_minutes: int | None = Field(default=None, ge=5, le=1440)
    target_total_hours: float | None = Field(default=None, gt=0.0, le=20000.0)


class BookMarkFinishReq(BaseModel):
    finished: bool = True
    sync_official: bool = True


class IdleRandomReq(BaseModel):
    enabled: bool | None = None
    daily_hours: float | None = Field(default=None, ge=0.25, le=18.0)
    reshuffle: bool = False


class TimeSlotSchema(BaseModel):
    label: str = ""
    start: str
    end: str
    enabled: bool = True


class SmartPlanUpdateReq(BaseModel):
    smart_plan_enabled: bool | None = None
    smart_preset: str | None = None
    apply_preset_slots: bool = False
    smart_strategy: str | None = None
    smart_daily_budget_minutes: int | None = Field(default=None, ge=15, le=1080)
    smart_daily_hard_cap_minutes: int | None = Field(default=None, ge=0, le=1440)
    smart_slice_min_minutes: int | None = Field(default=None, ge=10, le=120)
    smart_slice_max_minutes: int | None = Field(default=None, ge=15, le=180)
    smart_slots: list[TimeSlotSchema] | None = None
    count_manual_reading_toward_goal: bool | None = None
    auto_rebuild: bool = True


class GuardUpdateReq(BaseModel):
    guard_enabled: bool | None = None
    guard_cooldown_minutes: int | None = Field(default=None, ge=2, le=60)
    guard_auto_resume: bool | None = None
    guard_dnd_slots: list[TimeSlotSchema] | None = None
    count_manual_reading_toward_goal: bool | None = None


class GuardMuteReq(BaseModel):
    minutes: int = Field(default=60, ge=0, le=1440)
    source: str = "manual"
    book_title: str = ""


class GuardResumeReq(BaseModel):
    source: str = "manual"


class SettingsUpdateReq(BaseModel):
    panel_password: str | None = None
    weread_api_key: str | None = None
    push_channel: str | None = None
    push_target: str | None = None
    preset_id: str | None = None
    daily_goal_minutes: int | None = Field(default=None, ge=5, le=1440)
