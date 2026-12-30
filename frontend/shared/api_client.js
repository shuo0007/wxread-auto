const state = {
  token: localStorage.getItem('wr_panel_token') || '',
  tab: 'dashboard',
  dashboard: null,
  stats: null,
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
};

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
    state.token = '';
    localStorage.removeItem('wr_panel_token');
    if (typeof showLogin === 'function') showLogin();
    throw new Error('登录已过期，请重新登录');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || '请求失败');
  return data;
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

function calcLiveTaskSec(t, data) {
  const settled = Math.max(0, Number(t.elapsed_seconds || 0));
  const target = Math.max(60, Number(t.target_minutes || 30) * 60);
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
