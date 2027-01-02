import type {
  BookAnalyzeResult,
  BookDetailData,
  BookItem,
  ChapterItem,
  DashboardData,
  GuardState,
  IdleRandomState,
  RunLogItem,
  SettingsData,
  SmartPlanData,
  StatsOverview,
  TaskItem,
  TelemetryData,
} from '../types/api';

const TOKEN_KEY = 'wr_panel_token';

type AuthExpiredListener = () => void;
const authListeners = new Set<AuthExpiredListener>();

export function getAuthToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAuthToken(token: string): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function onAuthExpired(cb: AuthExpiredListener): () => void {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  if (!headers.has('Content-Type') && opts.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  const tok = getAuthToken();
  if (tok) headers.set('Authorization', `Bearer ${tok}`);

  const res = await fetch(`/api${path}`, { ...opts, headers });
  if (res.status === 401) {
    setAuthToken('');
    authListeners.forEach((cb) => cb());
    throw new ApiError(401, '登录已过期，请重新登录');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.detail || '请求失败');
  }
  return data as T;
}

export const api = {
  login: (password: string) =>
    apiFetch<{ token: string }>('/panel/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  prewarm: () => apiFetch<{ ok: boolean }>('/weauth/prewarm', { method: 'POST' }),
  dashboard: (signal?: AbortSignal) => apiFetch<DashboardData>('/dashboard', { signal }),
  statsOverview: (signal?: AbortSignal) => apiFetch<StatsOverview>('/stats/overview', { signal }),
  books: (signal?: AbortSignal) =>
    apiFetch<{ books: BookItem[] }>('/shelf/books', { signal }).then((r) => r.books || []),
  syncShelf: () =>
    apiFetch<{ count: number; books: BookItem[] }>('/shelf/sync', { method: 'POST' }).then((r) => r.books || []),
  chapters: (bookId: string, refresh = false) =>
    apiFetch<{ chapters: ChapterItem[] }>(
      `/shelf/books/${encodeURIComponent(bookId)}/chapters${refresh ? '?refresh=true' : ''}`,
    ).then((r) => r.chapters || []),
  analyzeBook: (bookId: string) =>
    apiFetch<BookAnalyzeResult>(`/books/${encodeURIComponent(bookId)}/analyze`, { method: 'POST' }),
  bookDetail: (bookId: string, limit = 100) =>
    apiFetch<BookDetailData>(`/books/${encodeURIComponent(bookId)}/detail?limit=${limit}`),
  markBookFinish: (bookId: string, finished: boolean, syncOfficial = true) =>
    apiFetch<{ ok: boolean; is_finished: boolean; official_synced: boolean; official_error?: string }>(
      `/books/${encodeURIComponent(bookId)}/mark-finish`,
      { method: 'POST', body: JSON.stringify({ finished, sync_official: syncOfficial }) },
    ),
  tasks: (signal?: AbortSignal) =>
    apiFetch<{ tasks: TaskItem[] }>('/tasks', { signal }).then((r) => r.tasks || []),
  createTask: (body: Record<string, unknown>) =>
    apiFetch<{ task: TaskItem }>('/tasks', { method: 'POST', body: JSON.stringify(body) }).then((r) => r.task),
  updateTask: (id: number, body: Record<string, unknown>) =>
    apiFetch<{ task: TaskItem }>(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(body) }).then((r) => r.task),
  deleteTask: (id: number) => apiFetch<{ ok: boolean }>(`/tasks/${id}`, { method: 'DELETE' }),
  startTask: (id: number) => apiFetch<{ started: boolean }>(`/tasks/${id}/start`, { method: 'POST' }),
  stopTask: (id: number) => apiFetch<{ stopped: boolean }>(`/tasks/${id}/stop`, { method: 'POST' }),
  batchTasks: (enabled: boolean) =>
    apiFetch<{ updated: number }>('/tasks/batch', { method: 'POST', body: JSON.stringify({ enabled }) }),
  batchAddSmartPlan: (body: {
    book_ids: string[];
    target_minutes?: number;
    words_per_hour?: number;
    in_smart_plan?: boolean;
  }) =>
    apiFetch<{ created: number; updated: number; total: number }>('/tasks/batch-add-smart', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  smartPlan: (signal?: AbortSignal) => apiFetch<SmartPlanData>('/smart-plan', { signal }),
  updateSmartPlan: (body: Record<string, unknown>) =>
    apiFetch<unknown>('/smart-plan', { method: 'PUT', body: JSON.stringify(body) }),
  rebuildSmartPlan: () => apiFetch<unknown>('/smart-plan/rebuild', { method: 'POST' }),
  updateIdleRandom: (body: { enabled?: boolean; daily_hours?: number; reshuffle?: boolean }) =>
    apiFetch<IdleRandomState & { capacity_warning?: string }>('/smart-plan/idle-random', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  skipSlice: (sliceId: number) =>
    apiFetch<{ ok: boolean }>(`/smart-plan/slices/${sliceId}/skip`, { method: 'POST' }),
  muteGuard: (minutes: number) =>
    apiFetch<GuardState>('/guard/mute', { method: 'POST', body: JSON.stringify({ minutes, source: 'manual' }) }),
  resumeGuard: () =>
    apiFetch<GuardState>('/guard/resume', { method: 'POST', body: JSON.stringify({ source: 'manual' }) }),
  probeGuard: () =>
    apiFetch<{ decision: { allowed?: boolean; reason?: string }; guard: GuardState }>('/guard/probe', {
      method: 'POST',
    }),
  updateGuard: (body: Record<string, unknown>) =>
    apiFetch<GuardState>('/guard', { method: 'PUT', body: JSON.stringify(body) }),
  logs: (status: string, signal?: AbortSignal) => {
    const q = status && status !== 'all' ? `&status=${encodeURIComponent(status)}` : '';
    return apiFetch<{ logs: RunLogItem[] }>(`/logs?limit=120${q}`, { signal }).then((r) => r.logs || []);
  },
  clearLogs: () => apiFetch<{ cleared: number }>('/logs', { method: 'DELETE' }),
  settings: (signal?: AbortSignal) => apiFetch<SettingsData>('/settings', { signal }),
  updateSettings: (body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean }>('/settings', { method: 'PUT', body: JSON.stringify(body) }),
  autoApiKey: () => apiFetch<{ weread_api_key: string }>('/settings/auto-apikey', { method: 'POST' }),
  testPush: () => apiFetch<{ sent: boolean; reason?: string; status?: string }>('/settings/test-push', { method: 'POST' }),
  telemetry: (signal?: AbortSignal) => apiFetch<TelemetryData>('/system/telemetry', { signal }),
  logoutAccount: () => apiFetch<{ ok: boolean }>('/weauth/logout', { method: 'POST' }),
  getQr: (reauth: boolean) =>
    apiFetch<{ uid: string; qr_url: string; qr_image: string }>(`/weauth/qr?reauth=${reauth ? 'true' : 'false'}`),
  pollQr: (uid: string, signal?: AbortSignal) =>
    apiFetch<{ status: string; scanned?: boolean; name?: string }>(
      `/weauth/poll?uid=${encodeURIComponent(uid)}`,
      { signal },
    ),
  verifyOtp: (uid: string, otp: string) =>
    apiFetch<{ status: string }>('/weauth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ uid, otp }),
    }),
};

export async function downloadProtectedFile(apiPath: string, fallbackName: string): Promise<void> {
  const headers: Record<string, string> = {};
  const tok = getAuthToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const res = await fetch(`/api${apiPath}`, { headers });
  if (!res.ok) throw new Error('文件下载失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const cd = res.headers.get('content-disposition') || '';
  const m = cd.match(/filename="?([^";]+)"?/i);
  a.download = m ? m[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
