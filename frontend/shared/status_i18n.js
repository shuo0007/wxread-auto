const STATUS_META = {
  idle: { label: '空闲中', cls: 'ok' },
  queued: { label: '排队中', cls: 'warn' },
  running: { label: '刷读中', cls: 'run' },
  yielding: { label: '避让手机中', cls: 'warn' },
  stopping: { label: '停止中', cls: 'warn' },
  stopped: { label: '已停止', cls: 'warn' },
  completed: { label: '已完成', cls: 'ok' },
  failed: { label: '执行失败', cls: 'err' },
  paused_auth_expired: { label: '需扫码续期', cls: 'err' },
  interrupted: { label: '已中断', cls: 'warn' },
  pending: { label: '待执行', cls: 'warn' },
  skipped: { label: '已跳过', cls: 'warn' },
  cancelled: { label: '已取消', cls: 'warn' },
};

function getStatusMeta(status, fallbackLabel) {
  const key = String(status || 'idle');
  return STATUS_META[key] || { label: fallbackLabel || '未知状态', cls: 'warn' };
}

function getTheme() {
  const saved = localStorage.getItem('wr_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('wr_theme', t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0f1115' : '#f7f5f0');
  document.querySelectorAll('[data-theme-label]').forEach((el) => {
    el.textContent = t === 'dark' ? '浅色' : '深色';
  });
  return t;
}

function toggleTheme() {
  return applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

function fmtSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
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

function fmtWords(words) {
  const w = Math.max(0, Math.round(Number(words || 0)));
  if (w >= 10000) return `${(w / 10000).toFixed(1)} 万字`;
  if (w > 0) return `${w.toLocaleString()} 字`;
  return '待分析';
}

function fmtEta(hours, days, dateStr) {
  const h = Number(hours || 0);
  const d = Number(days || 0);
  if (h <= 0) return '待分析字数';
  if (d > 0 && dateStr) return `约 ${h.toFixed(1)} 小时 · ${d} 天（预计 ${dateStr}）`;
  return `约 ${h.toFixed(1)} 小时`;
}

function classifySpeedLocal(wph) {
  const v = Number(wph || 4.0);
  if (v <= 5.0) return { level: 'realistic', label: '拟真精读', hint: '最贴近真人阅读节奏' };
  if (v <= 12.0) return { level: 'fast', label: '高效速读', hint: '适合百万字长篇稳健推进' };
  return { level: 'extreme', label: '极速推进', hint: '高于常规速读，建议配合免打扰窗与每日上限' };
}

function estimatePlanLocal({ totalWords = 0, readWords = 0, wph = 4.0, days = 0, dailyMin = 60 }) {
  const totalW = Math.max(0, Math.round(Number(totalWords || 0)));
  const readW = Math.min(totalW, Math.max(0, Math.round(Number(readWords || 0))));
  const remW = Math.max(0, totalW - readW);
  const dMin = Math.max(1, Math.round(Number(dailyMin || 60)));
  let effWph = Number(wph || 4.0);
  let exceeded = false;
  if (days > 0 && remW > 0) {
    const budgetH = (Number(days) * dMin) / 60.0;
    if (budgetH > 0) effWph = (remW / 10000.0) / budgetH;
  }
  if (effWph > 50.0) exceeded = true;
  effWph = Math.round(Math.max(0.3, Math.min(50.0, effWph)) * 100) / 100;
  const totalHours = totalW > 0 ? Math.round(((totalW / 10000.0) / effWph) * 100) / 100 : 0;
  const remHours = remW > 0 ? Math.round(((remW / 10000.0) / effWph) * 100) / 100 : 0;
  const remDays = remHours > 0 ? Math.ceil((remHours * 60.0) / dMin) : 0;
  const dt = new Date(Date.now() + remDays * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  const etaDate = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  const risk = classifySpeedLocal(effWph);
  return { totalWords: totalW, readWords: readW, remainingWords: remW, wordsPerHour: effWph, exceededCap: exceeded, totalHours, remainingHours: remHours, remainingDays: remDays, etaDate, risk };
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

function hhmmToMin(hhmm) {
  const p = String(hhmm || '00:00').split(':');
  return Math.max(0, Math.min(1439, Number(p[0] || 0) * 60 + Number(p[1] || 0)));
}

function renderGantt24hHtml(slots = [], dndSlots = [], slices = []) {
  const now = new Date();
  const cnNowMin = ((now.getUTCHours() + 8) % 24) * 60 + now.getUTCMinutes();
  const toPct = (m) => ((Math.max(0, Math.min(1440, m)) / 1440) * 100).toFixed(2);

  const expand = (s, e) => (s < e ? [[s, e]] : s > e ? [[0, e], [s, 1440]] : []);
  const winHtml = (slots || []).filter((x) => x && x.enabled !== false).flatMap((x) =>
    expand(hhmmToMin(x.start), hhmmToMin(x.end)).map(([a, b]) =>
      `<div class="gantt-win" style="left:${toPct(a)}%;width:${toPct(b - a)}%;" title="允许窗口 ${esc(x.label || '')} ${esc(x.start)}-${esc(x.end)}"></div>`
    )
  ).join('');

  const dndHtml = (dndSlots || []).filter((x) => x && x.enabled !== false).flatMap((x) =>
    expand(hhmmToMin(x.start), hhmmToMin(x.end)).map(([a, b]) =>
      `<div class="gantt-dnd" style="left:${toPct(a)}%;width:${toPct(b - a)}%;" title="免打扰 ${esc(x.label || '')} ${esc(x.start)}-${esc(x.end)}"></div>`
    )
  ).join('');

  const sliceHtml = (slices || []).map((sl) => {
    let sm = Number(sl.start_minute);
    let em = Number(sl.end_minute);
    if (!Number.isFinite(sm) && sl.planned_start_at) {
      const d = new Date(sl.planned_start_at);
      if (!Number.isNaN(d.getTime())) {
        sm = ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes();
        em = Math.min(1440, sm + Number(sl.planned_minutes || 25));
      }
    }
    if (!Number.isFinite(sm)) return '';
    if (!Number.isFinite(em)) em = Math.min(1440, sm + Number(sl.planned_minutes || 25));
    const cls = sl.status || 'pending';
    return `<div class="gantt-slice ${esc(cls)}" style="left:${toPct(sm)}%;width:${Math.max(1.2, Number(toPct(em - sm)))}%;" title="${esc(sl.book_title)} · ${sl.planned_minutes}分钟">${esc(sl.book_title)}</div>`;
  }).join('');

  return `
    <div class="gantt-wrap">
      <div class="gantt-track">
        ${winHtml}${dndHtml}${sliceHtml}
        <div class="gantt-now" style="left:${toPct(cnNowMin)}%;" title="当前时间"></div>
      </div>
      <div class="gantt-axis num"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
      <div class="gantt-legend">
        <span class="gantt-legend-item"><span class="gantt-swatch" style="background:var(--primary-soft);border:1px dashed var(--primary);"></span>允许挂机窗</span>
        <span class="gantt-legend-item"><span class="gantt-swatch" style="background:var(--dnd-stripe);border:1px solid var(--danger);"></span>手机手读免打扰</span>
        <span class="gantt-legend-item"><span class="gantt-swatch" style="background:var(--primary);"></span>已排书籍切片</span>
        <span class="gantt-legend-item"><span class="gantt-swatch" style="background:var(--danger);width:3px;"></span>当前时刻</span>
      </div>
    </div>`;
}
