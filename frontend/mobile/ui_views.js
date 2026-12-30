function updateMobileChrome(data) {
  const pill = document.getElementById('wrpa-pill');
  if (pill) {
    pill.className = `status-pill ${data.wrpa_ok ? 'ok' : 'err'}`;
    pill.innerHTML = `<span class="dot"></span><span>${data.wrpa_ok ? '引擎在线' : '引擎离线'}</span>`;
  }
  const desktopLink = document.getElementById('link-desktop-ui');
  if (desktopLink && data.ports?.desktop) {
    const port = Number(window.location.port || 0);
    desktopLink.href = port === data.ports.mobile ? `${window.location.protocol}//${window.location.hostname}:${data.ports.desktop}/` : '/desktop';
  }
}

async function loadDashboard() {
  const data = await api('/dashboard');
  state.dashboard = data;
  state.dashFetchedAt = Date.now();
  renderDashboard();
}

function renderDashboard() {
  const data = state.dashboard;
  if (!data) return;
  updateMobileChrome(data);
  const el = document.getElementById('tab-dashboard');
  const acct = data.account;
  const runningList = data.running_tasks || [];
  let pendingTotal = 0;
  const runHtml = runningList.map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    if (t.status === 'queued') {
      return `<div class="card"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="margin:6px 0 8px;">等待前一本书完成后自动开始 · 目标 ${t.target_minutes} 分钟</div><div style="margin-top:10px;text-align:right;"><button class="btn sm danger" onclick="stopTaskNow(${t.id},this)">取消排队</button></div></div>`;
    }
    const prog = calcLiveTaskSec(t, data);
    pendingTotal += Math.max(0, prog.live - prog.settled);
    const pct = Math.min(100, Math.round((prog.live / prog.target) * 100));
    return `<div class="card"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)} ${pct}%</span></div><div class="muted" style="margin:6px 0 8px;">已刷 ${fmtSec(prog.live)}（已入账 ${fmtSec(prog.settled)}） / 目标 ${t.target_minutes} 分钟 · 第${t.current_chapter_idx || 1}章</div><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><div style="margin-top:10px;text-align:right;"><button class="btn sm danger" onclick="stopTaskNow(${t.id},this)">停止任务</button></div></div>`;
  }).join('');

  const todaySec = Number(data.today_seconds || 0) + pendingTotal;
  const goalSec = Math.max(300, Number(data.daily_goal_minutes || 60) * 60);
  const pctRing = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const dashOffset = (194.8 * (1 - pctRing / 100)).toFixed(1);
  const hero = `<div class="card hero-card"><div class="row"><div><div class="muted">今日累计阅读 ${data.official_seconds != null ? '· 官方接口已校准' : ''}</div><div style="font-size:28px;font-weight:700;margin:4px 0 6px;">${fmtSec(todaySec)}</div><div class="muted">运行中 ${runningList.length} 个 · 计划共 ${data.tasks_count || 0} 个</div></div><div class="ring-wrap"><svg class="ring-svg" viewBox="0 0 76 76"><circle class="ring-bg" cx="38" cy="38" r="31"/><circle class="ring-fg" cx="38" cy="38" r="31" stroke-dasharray="194.8" stroke-dashoffset="${dashOffset}"/></svg><div class="ring-label">${pctRing}%</div></div></div></div>`;

  const avatarHtml = acct && acct.avatar
    ? `<img src="${esc(acct.avatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.remove();this.nextElementSibling.classList.remove('hidden')" /><span class="hidden">${esc((acct.name || '读')[0])}</span>`
    : `<span>${esc((acct?.name || '读')[0])}</span>`;
  const acctCard = acct
    ? `<div class="card"><div class="row" style="justify-content:flex-start;gap:12px;"><div class="avatar-circle">${avatarHtml}</div><div style="font-weight:700;font-size:16px;">${esc(acct.name)}</div></div></div>`
    : `<div class="card"><div class="row"><div><strong>尚未绑定微信读书</strong><div class="muted">扫码后自动同步书架并开启自动阅读</div></div><button class="btn sm" onclick="openQrModal(false)">立即扫码</button></div></div>`;

  const alertsHtml = (data.alert_tasks || []).map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    return `<div class="card" style="border-color:rgba(220,38,38,0.28);background:#fff9f9;"><div class="row"><strong>${esc(t.book_title)} 异常提醒</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="color:var(--danger);margin:6px 0 8px;">${esc(t.last_error)}</div><div style="text-align:right;"><button class="btn sm" onclick="startTaskNow(${t.id},this)">重新启动</button></div></div>`;
  }).join('');

  const logsList = state.showAllLogs && state.logs.length ? state.logs : (data.recent_logs || []);
  const logsHtml = logsList.map((l) => {
    const st = getStatusMeta(l.status, l.status_label);
    return `<div class="timeline-row row"><div><div style="font-size:14px;font-weight:600;">${esc(l.book_title || l.book_id)}</div><div class="muted">${fmtShortTime(l.started_at)}${l.error_msg ? ' · ' + esc(l.error_msg) : ''}</div></div><div style="text-align:right;"><div style="font-weight:600;font-size:13px;">${fmtSec(l.actual_seconds)}</div><span class="badge ${st.cls}">${esc(st.label)}</span></div></div>`;
  }).join('') || '<div class="muted" style="padding:8px 0;">暂无执行记录</div>';
  el.innerHTML = `${hero}${acctCard}${alertsHtml}${runHtml}<div class="card"><div class="row" style="margin-bottom:6px;"><strong>最近执行记录</strong><div class="row" style="gap:4px;"><button class="btn sm ghost" style="color:var(--danger);" onclick="clearLogsNow(this)">清除记录</button><button class="btn sm ghost" onclick="toggleAllLogs(this)">${state.showAllLogs ? '收起' : '查看全部'}</button></div></div>${logsHtml}</div>`;
}

async function clearLogsNow(btn) { await withBtnBusy(btn, '清除中...', async () => { const r = await api('/logs', { method: 'DELETE' }); state.logs = []; showToast(`已清除 ${r.cleared || 0} 条执行记录`, 'ok'); await loadDashboard(); }); }
async function toggleAllLogs(btn) { await withBtnBusy(btn, '加载中...', async () => { state.showAllLogs = !state.showAllLogs; if (state.showAllLogs) { state.logs = (await api('/logs?limit=40')).logs || []; } renderDashboard(); }); }

async function loadShelf() {
  const el = document.getElementById('tab-shelf');
  if (!state.books.length && !document.getElementById('shelf-q')) el.innerHTML = '<div class="card muted">正在加载书架...</div>';
  const data = await api('/shelf/books');
  state.books = data.books || [];
  renderShelf();
}

function renderShelf() {
  const el = document.getElementById('tab-shelf');
  if (!document.getElementById('shelf-q')) {
    el.innerHTML = `<div class="card"><div class="row" style="margin-bottom:8px;"><div class="search-wrap"><input id="shelf-q" class="input" placeholder="搜索书名或作者" value="${esc(state.shelfQuery)}" oninput="onShelfSearch(this.value)" /><button id="shelf-clear" class="search-clear ${state.shelfQuery ? '' : 'hidden'}" onclick="onShelfSearch('')">×</button></div><button class="btn sm" style="white-space:nowrap;" onclick="syncShelfNow(this)">同步书架</button></div><div id="shelf-chips" class="chips"></div><div id="shelf-list"></div></div>`;
  }
  renderShelfItems();
}

function renderShelfItems() {
  const counts = { 全部: state.books.length };
  state.books.forEach((b) => (b.archives || []).forEach((g) => { if (g) counts[g] = (counts[g] || 0) + 1; }));
  const groups = Object.keys(counts);
  state.shelfGroups = groups;
  if (!groups.includes(state.shelfArchive)) state.shelfArchive = '全部';
  const q = state.shelfQuery.trim().toLowerCase();
  document.getElementById('shelf-clear')?.classList.toggle('hidden', !state.shelfQuery);
  const filtered = state.books.filter((b) => (!q || (b.title || '').toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q)) && (state.shelfArchive === '全部' || (b.archives || []).includes(state.shelfArchive)));
  document.getElementById('shelf-chips').innerHTML = groups.map((g, idx) => `<button class="chip ${state.shelfArchive === g ? 'active' : ''}" onclick="setArchiveIdx(${idx})">${esc(g)} (${counts[g]})</button>`).join('');
  document.getElementById('shelf-list').innerHTML = filtered.map((b) => {
    const pr = Math.min(100, Math.max(0, Number(b.progress || 0)));
    const fmt = (b.format_str || '').toUpperCase();
    return `<div class="book-item"><div class="cover-box"><div class="cover-fallback" style="background:${coverGrad(b.book_id)};">${esc((b.title || '书')[0])}</div><img class="book-cover" src="${esc(b.cover_url)}" loading="lazy" onerror="this.style.display='none'" /></div><div class="col" style="flex:1;min-width:0;justify-content:space-between;"><div><div class="clamp-2" style="font-weight:700;font-size:14px;">${esc(b.title)}</div><div class="muted" style="margin-top:2px;">${esc(b.author || '未知作者')}${fmt ? ' · ' + esc(fmt) : ''} · 已读${pr}%</div></div><div class="progress-track" style="margin:4px 0;"><div class="progress-fill" style="width:${pr}%"></div></div><div class="row" style="gap:8px;"><button class="btn sm" style="flex:1;" onclick="openTaskSheetById('${esc(b.book_id)}',true)">立即刷</button><button class="btn sm sec" style="flex:1;" onclick="openTaskSheetById('${esc(b.book_id)}',false)">设定时</button></div></div></div>`;
  }).join('') || `<div class="col" style="padding:26px 0;text-align:center;"><div class="muted">${state.books.length ? '没有匹配筛选条件的书籍' : '书架暂无缓存书籍'}</div><div><button class="btn sm" onclick="syncShelfNow(this)">立即同步书架</button></div></div>`;
}

function setArchiveIdx(idx) { state.shelfArchive = (state.shelfGroups || ['全部'])[idx] || '全部'; renderShelfItems(); }
function onShelfSearch(v) { state.shelfQuery = v; const inp = document.getElementById('shelf-q'); if (inp && inp.value !== v) inp.value = v; renderShelfItems(); }
async function syncShelfNow(btn) { await withBtnBusy(btn, '同步中...', async () => { const data = await api('/shelf/sync', { method: 'POST' }); state.books = data.books || []; renderShelf(); showToast(`书架同步完成，共 ${state.books.length} 本书`, 'ok'); }); }

async function loadTasks() {
  const data = await api('/tasks');
  state.tasks = data.tasks || [];
  const el = document.getElementById('tab-tasks');
  const enCount = state.tasks.filter((t) => t.enabled).length;
  const hdr = `<div class="card row" style="padding:12px 15px;"><div><strong>全部计划 (${state.tasks.length})</strong><div class="muted">已启用 ${enCount} 个定时任务</div></div><button class="btn sm" onclick="switchTab('shelf')">+ 选书新建</button></div>`;
  const cards = state.tasks.map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    const isActive = ['running', 'queued', 'stopping'].includes(t.status);
    const nextHint = t.enabled && t.next_run_at ? ` · 下次${fmtCountdown(t.next_run_at)}` : '';
    return `<div class="card"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="margin:6px 0;">目标 ${t.target_minutes} 分钟 · ${fmtCronLabel(t)} · 浮动 ±${t.jitter_minutes}分钟${esc(nextHint)}</div>${t.last_error ? `<div class="muted" style="color:var(--danger);margin-bottom:6px;">${esc(t.last_error)}</div>` : ''}<div class="row" style="margin-top:8px;"><div class="row" style="gap:6px;"><button class="btn sm" onclick="${isActive ? `stopTaskNow(${t.id},this)` : `startTaskNow(${t.id},this)`}">${isActive ? '停止' : '立即刷'}</button><button class="btn sm sec" onclick="openEditTaskSheet(${t.id})">编辑</button><button class="btn sm sec" onclick="toggleTask(${t.id},${t.enabled ? 0 : 1},this)">${t.enabled ? '已启用' : '已停用'}</button></div><button class="btn sm danger" onclick="deleteTaskNow(${t.id},this)">删除</button></div></div>`;
  }).join('') || '<div class="card muted" style="text-align:center;padding:24px;">还没有阅读计划，点击右上角「选书新建」吧</div>';
  el.innerHTML = hdr + cards;
}

async function toggleTask(id, en, btn) { await withBtnBusy(btn, '...', async () => { await api(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify({ enabled: Boolean(en) }) }); await loadTasks(); showToast(en ? '计划已启用' : '计划已停用', 'ok'); }); }
async function startTaskNow(id, btn) { await withBtnBusy(btn, '启动...', async () => { await api(`/tasks/${id}/start`, { method: 'POST' }); showToast('阅读任务已启动', 'ok'); await switchTab('dashboard'); }); }
async function stopTaskNow(id, btn) { await withBtnBusy(btn, '停止...', async () => { await api(`/tasks/${id}/stop`, { method: 'POST' }); showToast('已发送停止信号'); if (state.tab === 'tasks') await loadTasks(); else await loadDashboard(); }); }
async function deleteTaskNow(id, btn) { await withBtnBusy(btn, '删除...', async () => { await api(`/tasks/${id}`, { method: 'DELETE' }); showToast('计划已删除', 'ok'); await loadTasks(); }); }

async function loadSettings() {
  const cfg = await api('/settings');
  state.settings = cfg;
  document.getElementById('tab-settings').innerHTML = `<div class="card col" style="gap:10px;"><strong>官方 API Key（自动同步）</strong><div class="row" style="gap:8px;"><input id="set-apikey" class="input" placeholder="wrk-... 校准今日阅读总时长" value="${esc(cfg.weread_api_key || '')}" /><button class="btn sm sec" style="white-space:nowrap;" onclick="autoApiKeyNow(this)">自动获取</button></div><strong>每日阅读目标（分钟）</strong><input id="set-goal" type="number" class="input" min="5" max="1440" value="${Number(cfg.daily_goal_minutes || 60)}" /><strong>消息推送通知</strong><select id="set-ch"><option value="">关闭</option><option value="bark" ${cfg.push_channel === 'bark' ? 'selected' : ''}>Bark</option><option value="pushplus" ${cfg.push_channel === 'pushplus' ? 'selected' : ''}>PushPlus</option><option value="serverchan" ${cfg.push_channel === 'serverchan' ? 'selected' : ''}>Server酱</option><option value="telegram" ${cfg.push_channel === 'telegram' ? 'selected' : ''}>Telegram (bot_token|chat_id)</option><option value="webhook" ${cfg.push_channel === 'webhook' ? 'selected' : ''}>Webhook</option></select><input id="set-target" class="input" placeholder="推送 Token / Webhook URL" value="${esc(cfg.push_target || '')}" /><strong>面板管理密码（留空不改）</strong><input id="set-pwd" type="password" class="input" placeholder="新管理密码" /><div class="row" style="gap:8px;margin-top:4px;"><button class="btn" style="flex:1;" onclick="saveSettingsNow(this)">保存设置</button><button class="btn sec" onclick="testPushNow(this)">测试推送</button></div></div><div class="card row"><div><strong>控制台会话</strong><div class="muted">退出当前浏览器管理登录态</div></div><button class="btn sm danger" onclick="logoutPanel()">退出</button></div>`;
}

async function autoApiKeyNow(btn) { await withBtnBusy(btn, '获取中...', async () => { const r = await api('/settings/auto-apikey', { method: 'POST' }); if (r.weread_api_key) { document.getElementById('set-apikey').value = r.weread_api_key; showToast('已自动获取并保存 API Key', 'ok'); } else { showToast('未获取到 API Key，请确认已扫码登录', 'error'); } }); }
async function saveSettingsNow(btn) { await withBtnBusy(btn, '保存中...', async () => { await api('/settings', { method: 'PUT', body: JSON.stringify({ daily_goal_minutes: Number(document.getElementById('set-goal').value || 60), push_channel: document.getElementById('set-ch').value, push_target: document.getElementById('set-target').value, weread_api_key: document.getElementById('set-apikey').value, panel_password: document.getElementById('set-pwd').value }) }); showToast('设置已保存', 'ok'); }); }
async function testPushNow(btn) { await withBtnBusy(btn, '测试中...', async () => { const r = await api('/settings/test-push', { method: 'POST' }); showToast(r.sent ? '测试推送发送成功' : `未发送: ${r.reason || r.status}`, r.sent ? 'ok' : 'error'); }); }
