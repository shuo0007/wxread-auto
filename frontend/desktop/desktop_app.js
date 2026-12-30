function closeDrawer() {
  const r = document.getElementById('drawer-root');
  r.classList.add('hidden');
  r.innerHTML = '';
}

function closeModal() {
  if (state.qrAbort) { state.qrAbort.abort(); state.qrAbort = null; }
  const m = document.getElementById('modal-root');
  m.classList.add('hidden');
  m.innerHTML = '';
}

function showLogin() {
  document.getElementById('login-view').classList.remove('hidden');
  document.getElementById('main-view').classList.add('hidden');
}

function showMain() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('main-view').classList.remove('hidden');
  switchTab(state.tab);
  api('/weauth/prewarm', { method: 'POST' }).catch(() => {});
}

async function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.sb-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === tab));
  document.querySelectorAll('.tab-pane').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${tab}`).classList.remove('hidden');
  const titles = { dashboard: '总览看板', shelf: '书架管理', tasks: '阅读计划', logs: '执行记录', settings: '账号与设置' };
  document.getElementById('hdr-title').textContent = titles[tab] || '工作台';
  try {
    if (tab === 'dashboard') await loadDesktopDashboard();
    if (tab === 'shelf') await loadDesktopShelf();
    if (tab === 'tasks') await loadDesktopTasks();
    if (tab === 'logs') await loadDesktopLogs();
    if (tab === 'settings') await loadDesktopSettings();
  } catch (err) {
    showToast(err?.message || '页面加载失败', 'error');
  }
}

function onGlobalSearch(val) {
  state.shelfQuery = val;
  if (state.tab !== 'shelf') {
    switchTab('shelf');
  } else {
    renderDesktopShelf();
  }
}

async function syncShelfDesktop(btn) {
  await withBtnBusy(btn, '同步中...', async () => {
    const r = await api('/shelf/sync', { method: 'POST' });
    state.books = r.books || [];
    showToast(`书架同步完成，共 ${state.books.length} 本`, 'ok');
    if (state.tab === 'shelf') renderDesktopShelf();
    else if (state.tab === 'dashboard') await loadDesktopDashboard();
  });
}

async function startTaskDesktop(id, btn) { await withBtnBusy(btn, '启动...', async () => { await api(`/tasks/${id}/start`, { method: 'POST' }); showToast('阅读任务已开始', 'ok'); await switchTab('dashboard'); }); }
async function stopTaskDesktop(id, btn) { await withBtnBusy(btn, '停止...', async () => { await api(`/tasks/${id}/stop`, { method: 'POST' }); showToast('已发送停止指令'); await loadDesktopDashboard(); if (state.tab === 'tasks') await loadDesktopTasks(); }); }
async function toggleTaskDesktop(id, en, btn) { await withBtnBusy(btn, '...', async () => { await api(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify({ enabled: Boolean(en) }) }); showToast(en ? '计划已启用' : '计划已停用', 'ok'); await loadDesktopTasks(); }); }
async function deleteTaskDesktop(id, btn) { await withBtnBusy(btn, '删除...', async () => { await api(`/tasks/${id}`, { method: 'DELETE' }); showToast('计划已删除', 'ok'); await loadDesktopTasks(); }); }
async function batchTasksDesktop(enabled, btn) { await withBtnBusy(btn, '处理中...', async () => { await api('/tasks/batch', { method: 'POST', body: JSON.stringify({ enabled }) }); showToast(enabled ? '已启用全部计划' : '已停用全部计划', 'ok'); await loadDesktopTasks(); }); }
async function clearLogsDesktop(btn) { await withBtnBusy(btn, '清除中...', async () => { const r = await api('/logs', { method: 'DELETE' }); showToast(`已清除 ${r.cleared || 0} 条历史记录`, 'ok'); if (state.tab === 'logs') await loadDesktopLogs(); else await loadDesktopDashboard(); }); }
async function autoApiKeyDesktop(btn) { await withBtnBusy(btn, '获取中...', async () => { const r = await api('/settings/auto-apikey', { method: 'POST' }); if (r.weread_api_key) { document.getElementById('set-apikey').value = r.weread_api_key; showToast('API Key 已自动获取并保存', 'ok'); } else showToast('未获取到 API Key', 'error'); }); }
async function saveSettingsDesktop(btn) { await withBtnBusy(btn, '保存中...', async () => { await api('/settings', { method: 'PUT', body: JSON.stringify({ weread_api_key: document.getElementById('set-apikey')?.value, daily_goal_minutes: Number(document.getElementById('set-goal')?.value || 60), push_channel: document.getElementById('set-ch')?.value, push_target: document.getElementById('set-target')?.value, panel_password: document.getElementById('set-pwd')?.value }) }); showToast('设置已保存', 'ok'); await loadDesktopDashboard(); }); }
async function testPushDesktop(btn) { await withBtnBusy(btn, '测试中...', async () => { const r = await api('/settings/test-push', { method: 'POST' }); showToast(r.sent ? '推送发送成功' : `未发送: ${r.reason || r.status}`, r.sent ? 'ok' : 'error'); }); }
async function logoutAccountDesktop(btn) { await withBtnBusy(btn, '解绑中...', async () => { await api('/weauth/logout', { method: 'POST' }); showToast('账号已解绑', 'ok'); await loadDesktopSettings(); }); }
function logoutPanelDesktop() { state.token = ''; localStorage.removeItem('wr_panel_token'); showLogin(); showToast('已退出登录'); }

function openDesktopTaskDrawer(bookId, runNow) {
  const b = state.books.find((x) => String(x.book_id) === String(bookId)) || { book_id: bookId, title: bookId };
  openDesktopDrawerForm({ bookId: String(b.book_id), bookTitle: b.title || String(b.book_id), mode: runNow ? 'immediate' : 'daily', minutes: 45, time: '08:30', runAt: '', jitter: 5, chapterUid: 0, editId: null });
}

function openEditTaskDrawer(taskId) {
  const t = state.tasks.find((x) => Number(x.id) === Number(taskId));
  if (!t) return;
  const parts = String(t.cron_expr || '0 8 * * *').split(/\s+/);
  const hhmm = `${String(parts[1] || '8').padStart(2, '0')}:${String(parts[0] || '0').padStart(2, '0')}`;
  openDesktopDrawerForm({ bookId: t.book_id, bookTitle: t.book_title, mode: t.schedule_type || 'daily', minutes: t.target_minutes || 30, time: hhmm, runAt: t.run_at || '', jitter: Number(t.jitter_minutes ?? 5), chapterUid: Number(t.current_chapter_uid || 0), editId: t.id, enabled: Boolean(t.enabled) });
}

function openDesktopDrawerForm(cfg) {
  state.drawerTarget = { bookId: cfg.bookId, bookTitle: cfg.bookTitle, origRunAt: cfg.runAt || '', origEnabled: cfg.enabled !== false };
  const root = document.getElementById('drawer-root');
  root.classList.remove('hidden');
  const mins = [15, 30, 45, 60, 90, 120].map((v) => `<button type="button" class="pill ${cfg.minutes === v ? 'active' : ''}" onclick="pickDwVal('dw-min',${v},this)">${v}分</button>`).join('');
  const jits = [0, 3, 5, 10, 15].map((v) => `<button type="button" class="pill ${cfg.jitter === v ? 'active' : ''}" onclick="pickDwVal('dw-jitter',${v},this)">±${v}分</button>`).join('');
  const firstVal = cfg.editId ? 'manual' : 'immediate';
  const firstLbl = cfg.editId ? '手动触发' : '立即开刷';
  const runAtVal = cfg.runAt || (cfg.mode === 'once' ? defaultOnceRunAt() : '');
  root.innerHTML = `<div class="drawer" onclick="event.stopPropagation()"><div class="row" style="margin-bottom:16px;"><div><strong style="font-size:17px;">${esc(cfg.bookTitle)}</strong><div class="muted">${cfg.editId ? '编辑阅读计划' : '创建阅读任务'}</div></div><button class="btn sm sec" onclick="closeDrawer()">关闭</button></div><div class="col" style="gap:12px;"><div class="muted">阅读时长（分钟）</div><div class="pill-grid">${mins}</div><input id="dw-min" type="number" class="input" value="${cfg.minutes}" min="1" max="600" /><div class="muted">执行方式</div><input id="dw-type" type="hidden" value="${cfg.mode}" /><div class="seg"><button type="button" class="${cfg.mode === firstVal ? 'active' : ''}" onclick="setDwMode('${firstVal}',this)">${firstLbl}</button><button type="button" class="${cfg.mode === 'daily' ? 'active' : ''}" onclick="setDwMode('daily',this)">每天定时</button><button type="button" class="${cfg.mode === 'once' ? 'active' : ''}" onclick="setDwMode('once',this)">单次定时</button></div><div id="dw-daily-box" class="${cfg.mode === 'daily' ? '' : 'hidden'}"><label class="muted">每日开刷时间</label><input id="dw-time" type="time" class="input" value="${esc(cfg.time)}" /></div><div id="dw-once-box" class="${cfg.mode === 'once' ? '' : 'hidden'}"><label class="muted">指定日期时间</label><input id="dw-runat" type="datetime-local" class="input" value="${esc(runAtVal)}" /></div><div class="muted">随机浮动延迟（分钟）</div><div class="pill-grid">${jits}</div><input id="dw-jitter" type="number" class="input" value="${cfg.jitter}" min="0" max="60" /><div class="row"><span class="muted">起始章节</span><button type="button" class="btn sm ghost" onclick="loadDwChapters('${esc(cfg.bookId)}',${cfg.chapterUid},true)">刷新目录</button></div><select id="dw-chap"><option value="${cfg.chapterUid}">正在加载章节目录...</option></select><button class="btn lg" style="margin-top:8px;" onclick="submitDwTask(${cfg.editId || 'null'},this)">${cfg.editId ? '保存修改' : (cfg.mode === 'immediate' ? '保存并立即开刷' : '保存计划')}</button></div></div>`;
  loadDwChapters(cfg.bookId, cfg.chapterUid, false);
}

function pickDwVal(id, val, btn) { document.getElementById(id).value = val; btn.parentElement.querySelectorAll('.pill').forEach((p) => p.classList.remove('active')); btn.classList.add('active'); }
function setDwMode(mode, btn) { document.getElementById('dw-type').value = mode; btn.parentElement.querySelectorAll('button').forEach((b) => b.classList.remove('active')); btn.classList.add('active'); document.getElementById('dw-daily-box').classList.toggle('hidden', mode !== 'daily'); document.getElementById('dw-once-box').classList.toggle('hidden', mode !== 'once'); if (mode === 'once') { const el = document.getElementById('dw-runat'); if (el && !el.value) el.value = defaultOnceRunAt(); } }

async function loadDwChapters(bookId, selUid, force) {
  try {
    const chs = await fetchBookChaptersCached(bookId, force);
    const sel = document.getElementById('dw-chap');
    if (sel) sel.innerHTML = `<option value="0">自动匹配微信读书当前云端进度</option>` + chs.map((c) => `<option value="${c.chapterUid}" ${Number(c.chapterUid) === Number(selUid) ? 'selected' : ''}>第${c.chapterIdx}章 ${esc(c.title)}</option>`).join('');
  } catch (_) {
    const sel = document.getElementById('dw-chap');
    if (sel) sel.innerHTML = `<option value="${selUid || 0}">自动匹配当前云端进度</option>`;
  }
}

async function submitDwTask(editId, btn) {
  const { bookId, bookTitle, origRunAt, origEnabled } = state.drawerTarget || {};
  await withBtnBusy(btn, '保存中...', async () => {
    const stype = document.getElementById('dw-type').value;
    const mins = Number(document.getElementById('dw-min').value);
    if (!Number.isFinite(mins) || mins < 1 || mins > 600) throw new Error('阅读时长需在 1 ~ 600 分钟之间');
    const jitter = Number(document.getElementById('dw-jitter').value || 0);
    if (!Number.isFinite(jitter) || jitter < 0 || jitter > 60) throw new Error('随机浮动延迟需在 0 ~ 60 分钟之间');
    const runAt = document.getElementById('dw-runat').value || '';
    if (stype === 'once') {
      if (!runAt) throw new Error('请选择单次执行时间');
      if (Date.parse(runAt) <= Date.now()) throw new Error('单次执行时间必须晚于当前时间');
    }
    const [hh, mm] = (document.getElementById('dw-time').value || '08:30').split(':');
    const body = { target_minutes: Math.round(mins), schedule_type: stype === 'immediate' ? 'manual' : stype, cron_expr: `${Number(mm || 0)} ${Number(hh || 8)} * * *`, run_at: runAt, jitter_minutes: Math.round(jitter), current_chapter_uid: Number(document.getElementById('dw-chap').value || 0) };
    if (editId && stype === 'once' && !origEnabled && runAt !== origRunAt) body.enabled = true;
    if (editId) { await api(`/tasks/${editId}`, { method: 'PUT', body: JSON.stringify(body) }); closeDrawer(); showToast('计划已更新', 'ok'); await loadDesktopTasks(); }
    else { body.book_id = bookId; body.book_title = bookTitle; const res = await api('/tasks', { method: 'POST', body: JSON.stringify(body) }); closeDrawer(); if (stype === 'immediate' && res.task?.id) { await api(`/tasks/${res.task.id}/start`, { method: 'POST' }); showToast('任务已启动', 'ok'); await switchTab('dashboard'); } else { showToast('计划已保存', 'ok'); await switchTab('tasks'); } }
  });
}

async function openDesktopQrModal(reauth) {
  closeModal();
  const m = document.getElementById('modal-root');
  m.classList.remove('hidden');
  m.innerHTML = `<div class="modal-card" onclick="event.stopPropagation()"><div class="row" style="margin-bottom:12px;"><strong>微信扫码登录 / 续期</strong><div class="row" style="gap:6px;"><button class="btn sm sec" onclick="openDesktopQrModal(${Boolean(reauth)})">刷新</button><button class="btn sm sec" onclick="closeModal()">关闭</button></div></div><div id="qr-body" class="muted" style="padding:30px 0;">正在生成二维码...</div></div>`;
  try {
    const data = await api(`/weauth/qr?reauth=${reauth ? 'true' : 'false'}`);
    if (document.getElementById('modal-root').classList.contains('hidden')) return;
    document.getElementById('qr-body').innerHTML = `<img src="${data.qr_image}" style="width:210px;height:210px;padding:10px;border:1px solid var(--border);border-radius:14px;background:#fff;" /><div id="qr-status-pill" style="margin-top:12px;"><span class="badge run">等待微信扫码确认...</span></div><div id="otp-box" class="hidden col" style="margin-top:14px;"><input id="qr-otp" class="input" placeholder="输入 6 位异地登录验证码" /><button class="btn lg" onclick="submitDesktopOtp('${esc(data.uid)}',this)">提交验证</button></div>`;
    const ctrl = new AbortController(); state.qrAbort = ctrl;
    while (!ctrl.signal.aborted) {
      try {
        const p = await api(`/weauth/poll?uid=${encodeURIComponent(data.uid)}`, { signal: ctrl.signal });
        if (ctrl.signal.aborted) break;
        if (p.status === 'success') { closeModal(); showToast(`欢迎回来，${p.name || '微信读书用户'}`, 'ok'); await loadDesktopDashboard(); api('/shelf/sync', { method: 'POST' }).then((r) => { state.books = r.books || []; }).catch(() => {}); break; }
        if (p.status === 'waiting' && p.scanned) document.getElementById('qr-status-pill').innerHTML = '<span class="badge ok">已扫描，请在手机确认登录</span>';
        if (p.status === 'need_otp') { document.getElementById('otp-box')?.classList.remove('hidden'); break; }
        if (p.status === 'expired') { document.getElementById('qr-status-pill').innerHTML = '<span class="badge err">二维码已过期，请点击刷新</span>'; break; }
      } catch (e) { if (ctrl.signal.aborted) break; }
      await new Promise((r) => setTimeout(r, 80));
    }
  } catch (err) { document.getElementById('qr-body').innerHTML = `<div style="color:var(--danger);">${esc(err.message)}</div>`; }
}

async function submitDesktopOtp(uid, btn) { await withBtnBusy(btn, '验证中...', async () => { const res = await api('/weauth/verify-code', { method: 'POST', body: JSON.stringify({ uid, otp: document.getElementById('qr-otp').value.trim() }) }); if (res.status === 'success') { closeModal(); showToast('验证成功', 'ok'); await loadDesktopDashboard(); } else showToast('验证失败', 'error'); }); }

async function doDesktopLogin() { await withBtnBusy(document.getElementById('btn-panel-login'), '登录中...', async () => { const res = await api('/panel/login', { method: 'POST', body: JSON.stringify({ password: document.getElementById('panel-pwd').value }) }); state.token = res.token; localStorage.setItem('wr_panel_token', res.token); showMain(); }); }
document.getElementById('btn-panel-login').addEventListener('click', doDesktopLogin);
document.getElementById('panel-pwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') doDesktopLogin(); });
document.querySelectorAll('.sb-item').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); closeModal(); } });
setInterval(() => { if (state.token && state.tab === 'dashboard' && !document.getElementById('main-view').classList.contains('hidden')) loadDesktopDashboard().catch(() => {}); }, 5000);
setInterval(() => { if (state.token && state.tab === 'dashboard' && state.dashboard?.running_tasks?.length) renderDesktopDashboard(); }, 1000);
if (state.token) showMain(); else showLogin();
