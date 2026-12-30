const STATUS_META = {
  idle: { label: '空闲中', cls: 'ok' },
  queued: { label: '排队中', cls: 'warn' },
  running: { label: '刷读中', cls: 'run' },
  stopping: { label: '停止中', cls: 'warn' },
  stopped: { label: '已停止', cls: 'warn' },
  completed: { label: '已完成', cls: 'ok' },
  failed: { label: '执行失败', cls: 'err' },
  paused_auth_expired: { label: '需扫码续期', cls: 'err' },
  interrupted: { label: '已中断', cls: 'warn' },
};

function getStatusMeta(status, fallbackLabel) {
  const key = String(status || 'idle');
  return STATUS_META[key] || { label: fallbackLabel || '未知状态', cls: 'warn' };
}

function fmtSec(sec) {
  const s = Math.max(0, Number(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}小时${m}分`;
  if (m > 0) return `${m}分${r}秒`;
  return `${r}秒`;
}

function fmtMinutes(sec) {
  const m = Math.round(Math.max(0, Number(sec || 0)) / 60);
  if (m >= 60) return `${(m / 60).toFixed(1)} 小时`;
  return `${m} 分钟`;
}

function fmtShortTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 19).replace('T', ' ');
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function fmtCountdown(iso) {
  if (!iso) return '手动触发';
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms)) return '—';
  if (ms <= 0) return '即将执行';
  const min = Math.floor(ms / 60000);
  const h = Math.floor(min / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}天${h % 24}小时后`;
  if (h > 0) return `${h}小时${min % 60}分后`;
  return `${Math.max(1, min)}分钟后`;
}

function fmtCronLabel(t) {
  if (t.schedule_type === 'daily') {
    const parts = String(t.cron_expr || '0 8 * * *').split(/\s+/);
    const hh = String(parts[1] || '8').padStart(2, '0');
    const mm = String(parts[0] || '0').padStart(2, '0');
    return `每天 ${hh}:${mm}`;
  }
  return t.schedule_type === 'once' ? `单次 ${fmtShortTime(t.run_at)}` : '手动触发';
}

function defaultOnceRunAt() {
  const d = new Date(Date.now() + 3600 * 1000);
  d.setSeconds(0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function coverGrad(seed) {
  const grads = [
    'linear-gradient(135deg,#2563eb,#4f46e5)',
    'linear-gradient(135deg,#0f766e,#10b981)',
    'linear-gradient(135deg,#7c3aed,#db2777)',
    'linear-gradient(135deg,#b45309,#f59e0b)',
    'linear-gradient(135deg,#1e293b,#475569)',
  ];
  let h = 0;
  for (const ch of String(seed || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return grads[h % grads.length];
}
