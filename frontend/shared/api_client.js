const state = {
  token: localStorage.getItem('wr_panel_token') || '',
  tab: 'dashboard',
  mobileTasksSubTab: 'smart',
  dashboard: null,
  stats: null,
  smartPlan: null,
  guard: null,
  telemetry: null,
  books: [],
  tasks: [],
  logs: [],
  settings: {},
  shelfQuery: '',
  shelfArchive: '全部',
  shelfSort: 'recent',
  shelfView: 'grid',
  logStatusFilter: 'all',
  chapterCache: {},
  qrAbort: null,
  showAllLogs: false,
  dashFetchedAt: 0,
  sseConnected: false,
};

let _sseSource = null;
let _sseRetryTimer = null;
let _sseRetryDelay = 2000;
let _sseHandlers = null;

function showToast(msg, kind = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('fade'); setTimeout(() => el.remove(), 220); }, 2600);
}

async function withBtnBusy(btn, busyLabel, fn) {
  if (!btn) return fn();
  if (btn.disabled) return;
  const oldHtml = btn.innerHTML;
  btn.disabled = true;
  btn.classList.add('loading');
  if (busyLabel) btn.textContent = busyLabel;
  try {
    return await fn();
  } catch (err) {
    showToast(err?.message || '操作失败', 'error');
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
    if (document.body.contains(btn)) btn.innerHTML = oldHtml;
  }
}

async function api(path, opts = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(`/api${path}`, Object.assign({}, opts, { headers }));
  if (res.status === 401) {
    disconnectEventStream();
    state.token = '';
    localStorage.removeItem('wr_panel_token');
    if (typeof showLogin === 'function') showLogin();
    throw new Error('登录已过期，请重新登录');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || '请求失败');
  return data;
}

function disconnectEventStream() {
  if (_sseRetryTimer) {
    clearTimeout(_sseRetryTimer);
    _sseRetryTimer = null;
  }
  if (_sseSource) {
    try { _sseSource.close(); } catch (_) {}
    _sseSource = null;
  }
  state.sseConnected = false;
  if (_sseHandlers && typeof _sseHandlers.onStatus === 'function') {
    _sseHandlers.onStatus(false);
  }
}

function connectEventStream(handlers = {}) {
  _sseHandlers = handlers;
  if (!state.token || typeof EventSource === 'undefined') return;
  disconnectEventStream();
  try {
    const src = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
    _sseSource = src;
    src.addEventListener('hello', () => {
      state.sseConnected = true;
      _sseRetryDelay = 2000;
      if (typeof handlers.onStatus === 'function') handlers.onStatus(true);
    });
    const bindEv = (evName, cb) => {
      if (typeof cb !== 'function') return;
      src.addEventListener(evName, (ev) => {
        try { cb(JSON.parse(ev.data || '{}')); } catch (_) { cb({}); }
      });
    };
    bindEv('task_heartbeat', handlers.onTaskHeartbeat);
    bindEv('task_status', handlers.onTaskStatus);
    bindEv('guard_state', handlers.onGuardState);
    bindEv('slice_update', handlers.onSliceUpdate);
    src.onerror = () => {
      state.sseConnected = false;
      if (typeof handlers.onStatus === 'function') handlers.onStatus(false);
      try { src.close(); } catch (_) {}
      _sseSource = null;
      if (state.token && !_sseRetryTimer) {
        const delay = _sseRetryDelay;
        _sseRetryDelay = Math.min(15000, Math.round(_sseRetryDelay * 1.8));
        _sseRetryTimer = setTimeout(() => {
          _sseRetryTimer = null;
          if (state.token) connectEventStream(_sseHandlers || {});
        }, delay);
      }
    };
  } catch (_) {}
}

async function downloadLogsCsv() {
  const headers = {};
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch('/api/logs/export', { headers });
  if (!res.ok) throw new Error('导出失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'weread-run-logs.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function downloadDbBackup() {
  const headers = {};
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch('/api/system/backup', { headers });
  if (!res.ok) throw new Error('数据库备份下载失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const cd = res.headers.get('content-disposition') || '';
  const m = cd.match(/filename="?([^";]+)"?/i);
  a.download = m ? m[1] : 'wxread-auto-backup.db';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function calcLiveTaskSec(t, data) {
  const settled = Math.max(0, Number(t.elapsed_seconds || 0));
  const target = Math.max(60, Number(t.target_minutes || 30) * 60);
  if (t.status === 'yielding' || t.status === 'queued') {
    return { settled, live: settled, target };
  }
  const startMs = t.last_run_at ? Date.parse(t.last_run_at) : NaN;
  const serverNowMs = Number(data?.server_time_ms || Date.now());
  if (!Number.isFinite(startMs)) return { settled, live: settled, target };
  const wallSec = Math.max(0, Math.floor((serverNowMs - startMs + Math.max(0, Date.now() - (state.dashFetchedAt || Date.now()))) / 1000));
  const pending = Math.min(38, Math.max(0, wallSec - settled));
  return { settled, live: Math.min(target, settled + pending), target };
}

async function fetchBookChaptersCached(bookId, force = false) {
  if (!force && state.chapterCache[bookId]) return state.chapterCache[bookId];
  const r = await api(`/shelf/books/${encodeURIComponent(bookId)}/chapters${force ? '?refresh=true' : ''}`);
  const chs = r.chapters || [];
  state.chapterCache[bookId] = chs;
  return chs;
}
