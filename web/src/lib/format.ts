import type { DashboardData, TaskItem } from '../types/api';

export interface StatusMeta {
  label: string;
  tone: 'ok' | 'run' | 'warn' | 'err' | 'muted';
}

export const STATUS_META: Record<string, StatusMeta> = {
  idle: { label: '空闲中', tone: 'muted' },
  queued: { label: '排队中', tone: 'warn' },
  running: { label: '刷读中', tone: 'run' },
  yielding: { label: '手读暂停中', tone: 'warn' },
  stopping: { label: '停止中', tone: 'warn' },
  stopped: { label: '已停止', tone: 'muted' },
  completed: { label: '已完成', tone: 'ok' },
  failed: { label: '执行失败', tone: 'err' },
  paused_auth_expired: { label: '需扫码续期', tone: 'err' },
  interrupted: { label: '已中断', tone: 'warn' },
  pending: { label: '待执行', tone: 'muted' },
  skipped: { label: '已跳过', tone: 'muted' },
  cancelled: { label: '已取消', tone: 'muted' },
};

export function getStatusMeta(status?: string, fallbackLabel?: string): StatusMeta {
  const key = String(status || 'idle');
  return STATUS_META[key] || { label: fallbackLabel || '未知状态', tone: 'muted' };
}

export function isTaskActive(status?: string): boolean {
  return status === 'running' || status === 'queued' || status === 'stopping' || status === 'yielding';
}

export function fmtSec(sec?: number | null): string {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}小时${m}分`;
  if (m > 0) return `${m}分${r}秒`;
  return `${r}秒`;
}

export function fmtMinutes(sec?: number | null): string {
  const s = Math.max(0, Number(sec || 0));
  if (s <= 0) return '0h';
  const h = s / 3600;
  if (h >= 1) return `${h.toFixed(1)} 小时`;
  return `${Math.max(0.1, h).toFixed(1)} 小时`;
}

export function fmtHoursBar(sec?: number | null): string {
  const s = Math.max(0, Number(sec || 0));
  if (s <= 0) return '0';
  const h = s / 3600;
  if (h >= 0.1) return `${h.toFixed(1)}h`;
  return '<0.1h';
}

export function fmtDurationHours(minutes?: number | null): string {
  const m = Math.max(0, Number(minutes || 0));
  if (m <= 0) return '0h';
  const h = m / 60;
  if (Math.abs(h - Math.round(h)) < 0.01) return `${Math.round(h)}h`;
  return `${h.toFixed(1)}h`;
}

export function fmtSecHours(sec?: number | null): string {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  if (s <= 0) return '0h';
  if (s < 60) return `${s}秒`;
  return `${(s / 3600).toFixed(1)}小时`;
}

export function fmtWords(words?: number | null): string {
  const w = Math.max(0, Math.round(Number(words || 0)));
  if (w >= 10000) return `${(w / 10000).toFixed(1)} 万字`;
  if (w > 0) return `${w.toLocaleString()} 字`;
  return '获取字数中';
}

export function fmtEta(hours?: number, days?: number, dateStr?: string): string {
  const h = Number(hours || 0);
  const d = Number(days || 0);
  if (h <= 0) return '待测字数';
  if (d > 0 && dateStr) return `约 ${h.toFixed(1)} 小时 (${d} 天, ${dateStr})`;
  return `约 ${h.toFixed(1)} 小时`;
}

export function fmtShortTime(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 19).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtCountdown(iso?: string | null): string {
  if (!iso) return '手动触发';
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms)) return '-';
  if (ms <= 0) return '即将执行';
  const min = Math.floor(ms / 60000);
  const h = Math.floor(min / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}天${h % 24}小时后`;
  if (h > 0) return `${h}小时${min % 60}分后`;
  return `${Math.max(1, min)}分钟后`;
}

export function fmtCronLabel(t: Pick<TaskItem, 'schedule_type' | 'cron_expr' | 'run_at'>): string {
  if (t.schedule_type === 'daily') {
    const parts = String(t.cron_expr || '0 8 * * *').split(/\s+/);
    const hh = String(parts[1] || '8').padStart(2, '0');
    const mm = String(parts[0] || '0').padStart(2, '0');
    return `每天 ${hh}:${mm}`;
  }
  return t.schedule_type === 'once' ? `单次 ${fmtShortTime(t.run_at)}` : '手动触发';
}

export function defaultOnceRunAt(): string {
  const d = new Date(Date.now() + 3600 * 1000);
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function calcLiveTaskSec(
  t: TaskItem,
  dash: DashboardData | null | undefined,
  dashFetchedAt: number,
  nowMs: number,
): { settled: number; live: number; target: number } {
  const settled = Math.max(0, Number(t.elapsed_seconds || 0));
  const target = Math.max(60, Number(t.target_minutes || 30) * 60);
  if (t.status !== 'running') {
    return { settled, live: settled, target };
  }
  const startMs = t.last_run_at ? Date.parse(t.last_run_at) : NaN;
  const serverNowMs = Number(dash?.server_time_ms || nowMs);
  if (!Number.isFinite(startMs)) return { settled, live: settled, target };
  const wallSec = Math.max(0, Math.floor((serverNowMs - startMs + Math.max(0, nowMs - dashFetchedAt)) / 1000));
  const pending = Math.min(38, Math.max(0, wallSec - settled));
  return { settled, live: Math.min(target, settled + pending), target };
}

export interface LocalPlanEstimate {
  totalWords: number;
  readWords: number;
  remainingWords: number;
  wordsPerHour: number;
  exceededCap: boolean;
  remainingHours: number;
  remainingDays: number;
  etaDate: string;
  risk: { level: 'realistic' | 'fast' | 'extreme'; label: string; hint: string };
}

export function estimatePlanLocal(params: {
  totalWords?: number;
  readWords?: number;
  wph?: number;
  days?: number;
  dailyMin?: number;
}): LocalPlanEstimate {
  const totalW = Math.max(0, Math.round(Number(params.totalWords || 0)));
  const readW = Math.min(totalW, Math.max(0, Math.round(Number(params.readWords || 0))));
  const remW = Math.max(0, totalW - readW);
  const dMin = Math.max(1, Math.round(Number(params.dailyMin || 60)));
  let effWph = Number(params.wph || 4.0);
  let exceeded = false;
  if ((params.days || 0) > 0 && remW > 0) {
    const budgetH = (Number(params.days) * dMin) / 60.0;
    if (budgetH > 0) effWph = (remW / 10000.0) / budgetH;
  }
  if (effWph > 50.0) exceeded = true;
  effWph = Math.round(Math.max(0.3, Math.min(50.0, effWph)) * 100) / 100;
  const remHours = remW > 0 ? Math.round(((remW / 10000.0) / effWph) * 100) / 100 : 0;
  const remDays = remHours > 0 ? Math.ceil((remHours * 60.0) / dMin) : 0;
  const dt = new Date(Date.now() + remDays * 86400000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const etaDate = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  const risk =
    effWph <= 5.0
      ? { level: 'realistic' as const, label: '拟真精读', hint: '贴近真人阅读节奏' }
      : effWph <= 12.0
        ? { level: 'fast' as const, label: '高效速读', hint: '适合百万字长篇稳健推进' }
        : { level: 'extreme' as const, label: '极速推进', hint: '高于常规速读，建议配合免打扰与每日上限' };
  return {
    totalWords: totalW,
    readWords: readW,
    remainingWords: remW,
    wordsPerHour: effWph,
    exceededCap: exceeded,
    remainingHours: remHours,
    remainingDays: remDays,
    etaDate,
    risk,
  };
}

export function coverColor(seed?: string): string {
  const palette = ['#2563eb', '#0d9488', '#334155', '#475569', '#1e40af', '#0f766e'];
  let h = 0;
  for (const ch of String(seed || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}
