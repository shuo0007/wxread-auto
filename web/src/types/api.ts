export interface AccountInfo {
  id: number;
  name: string;
  avatar: string;
  wr_vid: string;
  status: string;
  last_renew_at?: string;
}

export interface TimeSlot {
  label: string;
  start: string;
  end: string;
  enabled: boolean;
}

export interface GuardState {
  guard_enabled: boolean;
  guard_cooldown_minutes: number;
  guard_auto_resume: boolean;
  count_manual_reading_toward_goal: boolean;
  guard_dnd_slots: TimeSlot[];
  muted: boolean;
  mute_until: string;
  mute_source: string;
  in_dnd: boolean;
  dnd_label: string;
  phone_active: boolean;
  cooldown_remaining_seconds: number;
  last_phone_activity_at?: string;
  last_phone_book: string;
}

export interface BookItem {
  book_id: string;
  title: string;
  author: string;
  cover_url: string;
  format_str?: string;
  progress: number;
  progress_pct?: number;
  total_words: number;
  chapter_count?: number;
  current_chapter_idx?: number;
  reading_time?: number;
  archives?: string[];
  is_finished?: number | boolean;
}

export interface ChapterItem {
  chapterUid: number;
  chapterIdx: number;
  title: string;
  wordCount?: number;
}

export interface TaskItem {
  id: number;
  book_id: string;
  book_title: string;
  author?: string;
  cover_url?: string;
  target_minutes: number;
  schedule_type: 'manual' | 'daily' | 'once' | string;
  cron_expr: string;
  run_at: string;
  jitter_minutes: number;
  current_chapter_uid: number;
  current_chapter_idx: number;
  elapsed_seconds: number;
  enabled: number | boolean;
  status: string;
  status_label: string;
  last_run_at: string;
  next_run_at: string | null;
  last_error: string;
  words_per_hour: number;
  target_finish_days: number;
  progress_sync_mode: string;
  on_finish_action: string;
  auto_mark_finish?: number | boolean;
  in_smart_plan: number | boolean;
  weight: number;
  priority: number;
  progress_pct: number;
  total_words: number;
  remaining_words: number;
  eta_hours: number;
  eta_days: number;
  eta_date: string;
  risk_level?: string;
  is_finished?: number;
}

export interface SmartSlice {
  id: number;
  task_id: number;
  book_id: string;
  book_title: string;
  slot_label: string;
  planned_start_at: string;
  planned_minutes: number;
  planned_words: number;
  start_minute?: number;
  end_minute?: number;
  status: string;
  status_label: string;
}

export interface BookEtaItem {
  book_title: string;
  total_words: number;
  progress_pct: number;
  words_per_hour: number;
  today_allocated_minutes: number;
  remaining_hours: number;
  remaining_days: number;
  eta_date: string;
}

export interface SmartPlanData {
  smart_plan_enabled: boolean;
  smart_preset: string;
  smart_strategy: string;
  smart_daily_budget_minutes: number;
  smart_daily_hard_cap_minutes: number;
  smart_slice_min_minutes: number;
  smart_slice_max_minutes: number;
  smart_slots: TimeSlot[];
  count_manual_reading_toward_goal: boolean;
  presets?: Record<string, { name: string; desc: string }>;
  guard: GuardState;
  today_slices: SmartSlice[];
  preview?: {
    budget_minutes: number;
    already_today_minutes: number;
    allocated_minutes: number;
    capacity_warning?: string;
    slices: SmartSlice[];
    book_etas: BookEtaItem[];
  };
}

export interface RunLogItem {
  id: number;
  book_id: string;
  book_title: string;
  started_at: string;
  ended_at: string;
  actual_seconds: number;
  rounds: number;
  status: string;
  status_label: string;
  error_msg: string;
  start_chapter_idx?: number;
  end_chapter_idx?: number;
  end_chapter_title?: string;
  start_progress_pct?: number;
  end_progress_pct?: number;
  words_advanced?: number;
  words_per_hour?: number;
  trigger_source?: string;
  trigger_source_label?: string;
}

export interface ProgressBookItem {
  book_id: string;
  book_title: string;
  author: string;
  cover_url: string;
  task_id: number;
  status: string;
  status_label: string;
  progress_pct: number;
  total_words: number;
  remaining_words: number;
  current_chapter_idx: number;
  chapter_count: number;
  words_per_hour: number;
  target_minutes: number;
  eta_hours: number;
  is_finished: boolean;
  elapsed_seconds: number;
  last_run_at: string;
  last_error: string;
}

export interface IdleRandomState {
  enabled: boolean;
  daily_hours: number;
  daily_budget_minutes: number;
  allocated_minutes: number;
  pool_books_count: number;
  next_slice: SmartSlice | null;
}

export interface BookDetailData {
  book: BookItem;
  summary: {
    total_sessions: number;
    valid_sessions: number;
    total_seconds: number;
    total_rounds: number;
    total_words_advanced: number;
    cloud_reading_seconds: number;
    remaining_hours: number;
    remaining_words: number;
    words_per_hour: number;
    last_run_at: string;
  };
  tasks: TaskItem[];
  logs: RunLogItem[];
}

export interface DashboardData {
  account: AccountInfo | null;
  wrpa_ok: boolean;
  today_seconds: number;
  official_seconds: number | null;
  auto_today_seconds: number;
  manual_today_seconds: number;
  daily_goal_minutes: number;
  is_default_password: boolean;
  ports: { mobile: number; desktop: number };
  server_time_ms: number;
  running_tasks: TaskItem[];
  progress_books?: ProgressBookItem[];
  idle_random?: IdleRandomState;
  alert_tasks: TaskItem[];
  tasks_count: number;
  books_count: number;
  recent_logs: RunLogItem[];
  guard: GuardState;
  smart_plan_today: SmartSlice[];
}

export interface DailyPoint {
  date: string;
  label: string;
  seconds: number;
}

export interface StatsOverview {
  source: string;
  daily: DailyPoint[];
  today_seconds?: number;
  total_read_time: number;
  day_average_read_time?: number;
  read_days: number;
  rank_text: string;
}

export interface SettingsData {
  weread_api_key: string;
  push_channel: string;
  push_target: string;
  daily_goal_minutes: number;
  is_default_password: boolean;
  ports: { mobile: number; desktop: number };
}

export interface TelemetryData {
  uptime_sec: number;
  wrpa?: { p95_ms?: number; p50_ms?: number; count?: number };
  weread_rtt?: { p95_ms?: number; p50_ms?: number; count?: number };
  db?: { p95_ms?: number; p50_ms?: number; count?: number };
  chapter_cache?: { hit_rate_pct?: number; hits?: number; misses?: number };
  sse_subscribers?: number;
  running_tasks_count?: number;
  security?: {
    locked_ips?: number;
    failed_tracked_ips?: number;
    max_failures?: number;
    window_seconds?: number;
  };
}

export interface BookAnalyzeResult {
  book_id: string;
  title: string;
  total_words: number;
  chapter_count: number;
  read_words: number;
  remaining_words: number;
  progress_pct: number;
  is_finished: boolean;
}
