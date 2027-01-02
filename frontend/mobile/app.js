function showLogin() {
  disconnectEventStream();
  document.getElementById('login-view').classList.remove('hidden');
  document.getElementById('main-view').classList.add('hidden');
  document.getElementById('tabbar').classList.add('hidden');
}

function showMain() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('main-view').classList.remove('hidden');
  document.getElementById('tabbar').classList.remove('hidden');
  applyTheme(getTheme());
  startMobileSse();
  api('/health').then(updateMobileChrome).catch(() => {});
  switchTab(state.tab);
  api('/weauth/prewarm', { method: 'POST' }).catch(() => {});
}

function startMobileSse() {
  connectEventStream({
    onTaskHeartbeat: () => { if (state.tab === 'dashboard') loadDashboard().catch(() => {}); },
    onTaskStatus: () => {
      if (state.tab === 'dashboard') loadDashboard().catch(() => {});
      else if (state.tab === 'tasks') loadTasks().catch(() => {});
    },
    onGuardState: (g) => {
      state.guard = g;
      if (state.dashboard) state.dashboard.guard = g;
      updateMobileMuteButton(g);
      if (state.tab === 'dashboard') renderDashboard();
    },
    onSliceUpdate: () => {
      if (state.tab === 'tasks') loadTasks().catch(() => {});
    },
  });
}

function logoutPanel() {
  disconnectEventStream();
  state.token = '';
  localStorage.removeItem('wr_panel_token');
  showLogin();
  showToast('已退出控制台');
}

async function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === tab));
  document.querySelectorAll('.tab-pane').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${tab}`).classList.remove('hidden');
  const titles = { dashboard: '阅读看板', shelf: '我的书架', tasks: '智能与计划', settings: '系统设置' };
  document.getElementById('hdr-title').textContent = titles[tab] || '控制台';
  try {
    if (tab === 'dashboard') await loadDashboard();
    if (tab === 'shelf') await loadShelf();
    if (tab === 'tasks') await loadTasks();
    if (tab === 'settings') await loadSettings();
  } catch (err) {
    showToast(err?.message || '页面加载失败', 'error');
  }
}

async function doPanelLogin() {
  await withBtnBusy(document.getElementById('btn-panel-login'), '登录中...', async () => {
    const pwd = document.getElementById('panel-pwd').value;
    const res = await api('/panel/login', { method: 'POST', body: JSON.stringify({ password: pwd }) });
    state.token = res.token;
    localStorage.setItem('wr_panel_token', res.token);
    showToast('已进入控制台', 'ok');
    showMain();
  });
}

document.getElementById('btn-panel-login').addEventListener('click', doPanelLogin);
document.getElementById('panel-pwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') doPanelLogin(); });
document.getElementById('btn-open-qr').addEventListener('click', () => openQrModal(false));
document.getElementById('modal-root').addEventListener('click', closeModal);
document.querySelectorAll('.tab-item').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

setInterval(() => {
  if (!state.token || state.tab !== 'dashboard' || document.getElementById('main-view').classList.contains('hidden')) return;
  if (state.sseConnected && Date.now() - state.dashFetchedAt < 28000) return;
  loadDashboard().catch(() => {});
}, 8000);
setInterval(() => {
  if (state.token && state.tab === 'dashboard' && state.dashboard?.running_tasks?.length) patchMobileLiveTicks();
}, 1000);
applyTheme(getTheme());
if (state.token) showMain(); else showLogin();
