function updateMobileChrome(data) {
  const desktopLink = document.getElementById('link-desktop-ui');
  if (desktopLink && data.ports?.desktop) {
    const port = Number(window.location.port || 0);
    desktopLink.href = port === data.ports.mobile ? `${window.location.protocol}//${window.location.hostname}:${data.ports.desktop}/` : '/desktop';
  }
  updateMobileMuteButton(data.guard || state.guard);
}

function updateMobileMuteButton(guard) {
  if (guard) state.guard = guard;
  const g = guard || state.guard || {};
  const btn = document.getElementById('btn-guard-mute');
  const lbl = document.getElementById('guard-mute-label');
  if (!btn || !lbl) return;
  const active = Boolean(g.muted || g.phone_active);
  btn.classList.toggle('active', active);
  if (g.muted) lbl.textContent = '避让中';
  else if (g.phone_active) lbl.textContent = '冷却中';
  else lbl.textContent = '看书';
}

async function toggleGuardMuteMobile(btn) {
  const g = state.guard || {};
  await withBtnBusy(btn, '...', async () => {
    if (g.muted) {
      const r = await api('/guard/resume', { method: 'POST', body: JSON.stringify({ source: 'manual' }) });
      state.guard = r;
      showToast('已恢复挂机任务', 'ok');
    } else {
      const r = await api('/guard/mute', { method: 'POST', body: JSON.stringify({ minutes: 0, source: 'manual' }) });
      state.guard = r;
      showToast('已开启静音避让，放心看书', 'ok');
    }
    updateMobileMuteButton(state.guard);
    if (state.tab === 'dashboard') await loadDashboard();
    else if (state.tab === 'tasks' && state.mobileTasksSubTab === 'smart') await loadTasks();
  });
}

async function loadDashboard() {
  const data = await api('/dashboard');
  state.dashboard = data;
  state.guard = data.guard || state.guard;
  state.dashFetchedAt = Date.now();
  renderDashboard();
}

function patchMobileLiveTicks() {
  const data = state.dashboard;
  if (!data || state.tab !== 'dashboard') return;
  const running = data.running_tasks || [];
  let pendingTotal = 0;
  running.forEach((t) => {
    if (t.status === 'queued' || t.status === 'yielding') return;
    const p = calcLiveTaskSec(t, data);
    pendingTotal += Math.max(0, p.live - p.settled);
    const pct = Math.min(100, Math.round((p.live / p.target) * 100));
    const secEl = document.querySelector(`[data-live-task-sec="${t.id}"]`);
    const pctEl = document.querySelector(`[data-live-task-pct="${t.id}"]`);
    const barEl = document.querySelector(`[data-live-task-bar="${t.id}"]`);
    if (secEl) secEl.textContent = fmtSec(p.live);
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (barEl) barEl.style.width = `${pct}%`;
  });
  const todaySec = Number(data.today_seconds || 0) + pendingTotal;
  const goalSec = Math.max(300, Number(data.daily_goal_minutes || 60) * 60);
  const pctRing = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const todayEl = document.querySelector('[data-live-today]');
  const pctEl = document.querySelector('[data-live-goal-pct]');
  const outer = document.querySelector('[data-live-outer-ring]');
  if (todayEl) todayEl.textContent = fmtSec(todaySec);
  if (pctEl) pctEl.textContent = `${pctRing}%`;
  if (outer) outer.setAttribute('stroke-dashoffset', (226.2 * (1 - pctRing / 100)).toFixed(1));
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
      return `<div class="card"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="margin:6px 0 8px;">等待前一本书完成后自动开始 · 目标 ${t.target_minutes} 分钟</div><div style="text-align:right;"><button class="btn sm danger" onclick="stopTaskNow(${t.id},this)">取消排队</button></div></div>`;
    }
    if (t.status === 'yielding') {
      return `<div class="card" style="border-color:rgba(217,119,6,0.4);"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge warn">${esc(st.label)}</span></div><div class="muted" style="margin:6px 0 8px;">${esc(t.last_error || '检测到手机端在读或免打扰时段，挂机已暂停避让')}</div><div class="row" style="justify-content:flex-end;gap:8px;"><button class="btn sm sec" onclick="toggleGuardMuteMobile(this)">解除避让</button><button class="btn sm danger" onclick="stopTaskNow(${t.id},this)">停止</button></div></div>`;
    }
    const prog = calcLiveTaskSec(t, data);
    pendingTotal += Math.max(0, prog.live - prog.settled);
    const pct = Math.min(100, Math.round((prog.live / prog.target) * 100));
    return `<div class="card"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)} <span class="num" data-live-task-pct="${t.id}">${pct}%</span></span></div><div class="muted num" style="margin:6px 0 8px;">已刷 <span data-live-task-sec="${t.id}">${fmtSec(prog.live)}</span>（入账 ${fmtSec(prog.settled)}） / 目标 ${t.target_minutes}m · 第${t.current_chapter_idx || 1}章 · ${Number(t.progress_pct || 0).toFixed(1)}%</div><div class="progress-track"><div class="progress-fill" data-live-task-bar="${t.id}" style="width:${pct}%"></div></div><div style="margin-top:10px;text-align:right;"><button class="btn sm danger" onclick="stopTaskNow(${t.id},this)">停止任务</button></div></div>`;
  }).join('');

  const todaySec = Number(data.today_seconds || 0) + pendingTotal;
  const autoSec = Number(data.auto_today_seconds || 0) + pendingTotal;
  const manualSec = Number(data.manual_today_seconds || 0);
  const goalSec = Math.max(300, Number(data.daily_goal_minutes || 60) * 60);
  const pctRing = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const autoShare = todaySec > 0 ? Math.min(100, Math.round((autoSec / todaySec) * 100)) : 0;
  const outerOffset = (226.2 * (1 - pctRing / 100)).toFixed(1);
  const innerOffset = (163.4 * (1 - autoShare / 100)).toFixed(1);

  const hero = `<div class="card hero-card"><div class="row"><div><div class="muted">今日累计阅读 ${data.official_seconds != null ? '· 官方校准' : ''}</div><div class="num" data-live-today style="font-size:27px;font-weight:700;margin:4px 0 5px;">${fmtSec(todaySec)}</div><div class="muted num" style="font-size:12px;">自动 ${fmtSec(autoSec)} · 手机手读 ${fmtSec(manualSec)}</div><div class="muted" style="font-size:12px;margin-top:2px;">运行中 ${runningList.length} 个 · 计划 ${data.tasks_count || 0} 个</div></div><div class="dual-ring-wrap"><svg class="dual-ring-svg" viewBox="0 0 88 88"><circle class="dual-ring-track" cx="44" cy="44" r="36" stroke-width="6"/><circle class="dual-ring-outer" data-live-outer-ring cx="44" cy="44" r="36" stroke-width="6" stroke-dasharray="226.2" stroke-dashoffset="${outerOffset}"/><circle class="dual-ring-track" cx="44" cy="44" r="26" stroke-width="5"/><circle class="dual-ring-inner" cx="44" cy="44" r="26" stroke-width="5" stroke-dasharray="163.4" stroke-dashoffset="${innerOffset}"/></svg><div class="dual-ring-center"><span class="dual-ring-pct num" data-live-goal-pct>${pctRing}%</span><span class="dual-ring-sub">目标</span></div></div></div></div>`;

  const g = data.guard || {};
  const isYielding = Boolean(g.muted || g.phone_active || g.in_dnd);
  const gText = g.muted
    ? (g.mute_source === 'android_app' ? 'Android 客户端触发：微信读书前台运行，自动避让中' : '已开启「我在看书」静音避让')
    : g.phone_active
      ? `检测到手机在读《${g.last_phone_book || '其他书籍'}》，冷却避让中`
      : g.in_dnd
        ? `免打扰禁刷时段（${g.dnd_label || '晚间'}）`
        : '手机空闲 · 3 信号防冲突守卫运行中';
  const guardCard = `<div class="guard-banner ${isYielding ? 'yielding' : 'idle'}" style="margin-bottom:12px;"><div class="row" style="gap:8px;"><span class="guard-dot"></span><div style="font-size:12px;"><strong>防冲突守卫</strong><div class="muted" style="font-size:11px;">${esc(gText)}</div></div></div><button class="btn sm ${g.muted ? '' : 'warn'}" onclick="toggleGuardMuteMobile(this)">${g.muted ? '恢复' : '静音'}</button></div>`;

  const avatarHtml = acct && acct.avatar
    ? `<img src="${esc(acct.avatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.remove();this.nextElementSibling.classList.remove('hidden')" /><span class="hidden">${esc((acct.name || '读')[0])}</span>`
    : `<span>${esc((acct?.name || '读')[0])}</span>`;
  const acctCard = acct
    ? `<div class="card"><div class="row"><div class="row" style="gap:10px;"><div class="avatar-circle">${avatarHtml}</div><div><div style="font-weight:700;font-size:15px;">${esc(acct.name)}</div><div class="muted" style="font-size:11px;">${data.wrpa_ok ? '签名引擎在线' : '引擎离线'} · ${state.sseConnected ? 'SSE 实时' : '轮询同步'}</div></div></div><button class="btn sm sec" onclick="openQrModal(true)">续期</button></div></div>`
    : `<div class="card"><div class="row"><div><strong>尚未绑定微信读书</strong><div class="muted">扫码后自动同步书架并开启自动阅读</div></div><button class="btn sm" onclick="openQrModal(false)">立即扫码</button></div></div>`;

  const alertsHtml = (data.alert_tasks || []).map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    return `<div class="card" style="border-color:rgba(220,38,38,0.3);"><div class="row"><strong>${esc(t.book_title)} 异常提醒</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="color:var(--danger);margin:6px 0 8px;">${esc(t.last_error)}</div><div style="text-align:right;"><button class="btn sm" onclick="startTaskNow(${t.id},this)">重新启动</button></div></div>`;
  }).join('');

  const logsList = state.showAllLogs && state.logs.length ? state.logs : (data.recent_logs || []);
  const logsHtml = logsList.map((l) => {
    const st = getStatusMeta(l.status, l.status_label);
    return `<div class="timeline-row row"><div><div style="font-size:14px;font-weight:600;">${esc(l.book_title || l.book_id)}</div><div class="muted num">${fmtShortTime(l.started_at)}${l.error_msg ? ' · ' + esc(l.error_msg) : ''}</div></div><div style="text-align:right;"><div class="num" style="font-weight:600;font-size:13px;">${fmtSec(l.actual_seconds)}</div><span class="badge ${st.cls}">${esc(st.label)}</span></div></div>`;
  }).join('') || '<div class="muted" style="padding:8px 0;">暂无执行记录</div>';
  el.innerHTML = `${hero}${guardCard}${acctCard}${alertsHtml}${runHtml}<div class="card"><div class="row" style="margin-bottom:6px;"><strong>最近执行记录</strong><div class="row" style="gap:4px;"><button class="btn sm ghost" style="color:var(--danger);" onclick="clearLogsNow(this)">清除记录</button><button class="btn sm ghost" onclick="toggleAllLogs(this)">${state.showAllLogs ? '收起' : '查看全部'}</button></div></div>${logsHtml}</div>`;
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
    const pr = Math.min(100, Math.max(0, Number(b.progress_pct || b.progress || 0)));
    const wTxt = b.total_words ? ` · ${fmtWords(b.total_words)}` : '';
    return `<div class="book-item"><div class="cover-box"><div class="cover-fallback" style="background:${coverGrad(b.book_id)};">${esc((b.title || '书')[0])}</div><img class="book-cover" src="${esc(b.cover_url)}" loading="lazy" onerror="this.style.display='none'" /></div><div class="col" style="flex:1;min-width:0;justify-content:space-between;"><div><div class="clamp-2" style="font-weight:700;font-size:14px;">${esc(b.title)}</div><div class="muted num" style="margin-top:2px;">${esc(b.author || '未知作者')}${wTxt} · ${pr.toFixed(0)}%</div></div><div class="progress-track" style="margin:4px 0;"><div class="progress-fill" style="width:${pr}%"></div></div><div class="row" style="gap:6px;"><button class="btn sm" style="flex:1;" onclick="openTaskSheetById('${esc(b.book_id)}',true)">立即刷</button><button class="btn sm sec" style="flex:1;" onclick="openTaskSheetById('${esc(b.book_id)}',false)">配速定时</button><button class="btn sm sec" onclick="analyzeBookMobile('${esc(b.book_id)}',this)">测字</button></div></div></div>`;
  }).join('') || `<div class="col" style="padding:26px 0;text-align:center;"><div class="muted">${state.books.length ? '没有匹配筛选条件的书籍' : '书架暂无缓存书籍'}</div><div><button class="btn sm" onclick="syncShelfNow(this)">立即同步书架</button></div></div>`;
}

function setArchiveIdx(idx) { state.shelfArchive = (state.shelfGroups || ['全部'])[idx] || '全部'; renderShelfItems(); }
function onShelfSearch(v) { state.shelfQuery = v; const inp = document.getElementById('shelf-q'); if (inp && inp.value !== v) inp.value = v; renderShelfItems(); }
async function syncShelfNow(btn) { await withBtnBusy(btn, '同步中...', async () => { const data = await api('/shelf/sync', { method: 'POST' }); state.books = data.books || []; renderShelf(); showToast(`书架同步完成，共 ${state.books.length} 本书`, 'ok'); }); }
async function analyzeBookMobile(bookId, btn) {
  await withBtnBusy(btn, '...', async () => {
    const r = await api(`/books/${encodeURIComponent(bookId)}/analyze`, { method: 'POST' });
    const idx = state.books.findIndex((b) => String(b.book_id) === String(bookId));
    if (idx >= 0) { state.books[idx].total_words = r.total_words; state.books[idx].progress_pct = r.progress_pct; }
    showToast(`${fmtWords(r.total_words)} · 已读 ${Number(r.progress_pct || 0).toFixed(1)}%`, 'ok');
    if (state.tab === 'shelf') renderShelfItems();
    if (state.taskFormTarget && String(state.taskFormTarget.bookId) === String(bookId)) {
      state.taskFormTarget.totalWords = r.total_words;
      state.taskFormTarget.readWords = r.read_words;
      refreshTkEstimate('wph');
    }
  });
}

function setMobileTasksSubTab(sub) { state.mobileTasksSubTab = sub; loadTasks(); }

async function loadTasks() {
  const [tData, spData] = await Promise.all([api('/tasks'), api('/smart-plan').catch(() => null)]);
  state.tasks = tData.tasks || [];
  state.smartPlan = spData;
  const el = document.getElementById('tab-tasks');
  const sub = state.mobileTasksSubTab || 'smart';
  const switcher = `<div class="card" style="padding:10px;"><div class="seg two"><button class="${sub === 'smart' ? 'active' : ''}" onclick="setMobileTasksSubTab('smart')">智能配时</button><button class="${sub === 'list' ? 'active' : ''}" onclick="setMobileTasksSubTab('list')">单书计划 (${state.tasks.length})</button></div></div>`;

  if (sub === 'smart' && spData) {
    const g = spData.guard || {};
    const prev = spData.preview || {};
    const slices = (spData.today_slices && spData.today_slices.length) ? spData.today_slices : (prev.slices || []);
    const presets = spData.presets || {};
    const presetHtml = ['idle_mix', 'sleep_only', 'always_yield'].map((k) => {
      const p = presets[k] || { name: k, desc: '' };
      return `<button type="button" class="preset-card ${spData.smart_preset === k ? 'active' : ''}" onclick="applyPresetMobile('${k}',this)"><div class="preset-title">${esc(p.name)}</div><div class="preset-desc">${esc(p.desc)}</div></button>`;
    }).join('');
    const sliceHtml = slices.map((sl) => {
      const st = getStatusMeta(sl.status || 'pending', sl.status_label);
      const tStr = sl.planned_start_at ? fmtShortTime(sl.planned_start_at).slice(11, 16) : '—';
      return `<div class="timeline-row row"><div><div style="font-weight:600;font-size:13px;">${tStr} · ${esc(sl.book_title)}</div><div class="muted num">${sl.planned_minutes} 分钟 · ${esc(sl.slot_label || '智能窗')}</div></div><div class="row" style="gap:6px;"><span class="badge ${st.cls}">${esc(st.label)}</span>${sl.id && sl.status === 'pending' ? `<button class="btn sm sec" onclick="skipSliceMobile(${sl.id},this)">跳过</button>` : ''}</div></div>`;
    }).join('') || '<div class="muted" style="padding:10px 0;">暂无今日切片，请先在「单书计划」编辑勾选纳入智能配时</div>';

    el.innerHTML = `${switcher}
      <div class="card col" style="gap:10px;">
        <div class="row"><strong>多书智能配时</strong><label class="row" style="gap:6px;font-size:12px;"><input id="msp-en" type="checkbox" class="switch-input" ${spData.smart_plan_enabled ? 'checked' : ''} /> 启用</label></div>
        <div class="col" style="gap:8px;">${presetHtml}</div>
        <div class="form-grid-2">
          <div><label class="muted">每日预算(分)</label><input id="msp-budget" type="number" class="input num" value="${Number(spData.smart_daily_budget_minutes || 120)}" /></div>
          <div><label class="muted">分配策略</label><select id="msp-strat"><option value="deadline" ${spData.smart_strategy==='deadline'?'selected':''}>截止天数</option><option value="weighted" ${spData.smart_strategy==='weighted'?'selected':''}>书籍权重</option><option value="sequential" ${spData.smart_strategy==='sequential'?'selected':''}>顺序逐本</option></select></div>
        </div>
        <div class="row" style="gap:8px;"><button class="btn sm" style="flex:1;" onclick="saveSmartMobile(this)">保存并重算</button><button class="btn sm sec" onclick="rebuildSmartMobile(this)">立即重算</button></div>
      </div>
      <div class="card"><strong>24 小时甘特排程</strong>${renderGantt24hHtml(spData.smart_slots, g.guard_dnd_slots || [], slices)}</div>
      <div class="card"><div class="row" style="margin-bottom:6px;"><strong>今日切片清单</strong><span class="muted num">已排 ${prev.allocated_minutes || 0} 分</span></div>${sliceHtml}</div>`;
    return;
  }

  const enCount = state.tasks.filter((t) => t.enabled).length;
  const hdr = `<div class="card row" style="padding:12px 15px;"><div><strong>全部计划 (${state.tasks.length})</strong><div class="muted">已启用 ${enCount} 个</div></div><button class="btn sm" onclick="switchTab('shelf')">+ 选书新建</button></div>`;
  const cards = state.tasks.map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    const isActive = ['running', 'queued', 'stopping', 'yielding'].includes(t.status);
    const nextHint = t.enabled && t.next_run_at ? ` · 下次${fmtCountdown(t.next_run_at)}` : '';
    return `<div class="card"><div class="row"><strong>${esc(t.book_title)}</strong><div class="row" style="gap:4px;">${t.in_smart_plan ? '<span class="badge run">智能池</span>' : ''}<span class="badge ${st.cls}">${esc(st.label)}</span></div></div><div class="muted num" style="margin:6px 0;">${t.target_minutes}m · ${Number(t.words_per_hour || 4).toFixed(1)} 万字/时 · ${Number(t.progress_pct || 0).toFixed(1)}% · ${fmtCronLabel(t)}${esc(nextHint)}</div>${t.last_error ? `<div class="muted" style="color:var(--danger);margin-bottom:6px;">${esc(t.last_error)}</div>` : ''}<div class="row" style="margin-top:8px;"><div class="row" style="gap:6px;"><button class="btn sm" onclick="${isActive ? `stopTaskNow(${t.id},this)` : `startTaskNow(${t.id},this)`}">${isActive ? '停止' : '立即刷'}</button><button class="btn sm sec" onclick="openEditTaskSheet(${t.id})">编辑</button><button class="btn sm sec" onclick="toggleTask(${t.id},${t.enabled ? 0 : 1},this)">${t.enabled ? '已启用' : '已停用'}</button></div><button class="btn sm danger" onclick="deleteTaskNow(${t.id},this)">删除</button></div></div>`;
  }).join('') || '<div class="card muted" style="text-align:center;padding:24px;">还没有阅读计划，点击右上角「选书新建」吧</div>';
  el.innerHTML = switcher + hdr + cards;
}

async function applyPresetMobile(k, btn) { await withBtnBusy(btn, null, async () => { await api('/smart-plan', { method: 'PUT', body: JSON.stringify({ smart_preset: k, apply_preset_slots: true, auto_rebuild: true }) }); showToast('已应用作息预设', 'ok'); await loadTasks(); }); }
async function saveSmartMobile(btn) { await withBtnBusy(btn, '保存...', async () => { await api('/smart-plan', { method: 'PUT', body: JSON.stringify({ smart_plan_enabled: Boolean(document.getElementById('msp-en')?.checked), smart_daily_budget_minutes: Number(document.getElementById('msp-budget')?.value || 120), smart_strategy: document.getElementById('msp-strat')?.value || 'deadline', auto_rebuild: true }) }); showToast('智能配时已保存', 'ok'); await loadTasks(); }); }
async function rebuildSmartMobile(btn) { await withBtnBusy(btn, '重算...', async () => { await api('/smart-plan/rebuild', { method: 'POST' }); showToast('排程已重算', 'ok'); await loadTasks(); }); }
async function skipSliceMobile(id, btn) { await withBtnBusy(btn, '...', async () => { await api(`/smart-plan/slices/${id}/skip`, { method: 'POST' }); showToast('已跳过该切片', 'ok'); await loadTasks(); }); }

async function toggleTask(id, en, btn) { await withBtnBusy(btn, '...', async () => { await api(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify({ enabled: Boolean(en) }) }); await loadTasks(); showToast(en ? '计划已启用' : '计划已停用', 'ok'); }); }
async function startTaskNow(id, btn) { await withBtnBusy(btn, '启动...', async () => { await api(`/tasks/${id}/start`, { method: 'POST' }); showToast('阅读任务已启动', 'ok'); await switchTab('dashboard'); }); }
async function stopTaskNow(id, btn) { await withBtnBusy(btn, '停止...', async () => { await api(`/tasks/${id}/stop`, { method: 'POST' }); showToast('已发送停止信号'); if (state.tab === 'tasks') await loadTasks(); else await loadDashboard(); }); }
async function deleteTaskNow(id, btn) { await withBtnBusy(btn, '删除...', async () => { await api(`/tasks/${id}`, { method: 'DELETE' }); showToast('计划已删除', 'ok'); await loadTasks(); }); }

async function loadSettings() {
  const [cfg, g, tel] = await Promise.all([api('/settings'), api('/guard').catch(() => ({})), api('/system/telemetry').catch(() => null)]);
  state.settings = cfg;
  const t = tel || {};
  document.getElementById('tab-settings').innerHTML = `
    <div class="card col" style="gap:10px;">
      <strong>手机在读守卫快捷配置</strong>
      <label class="switch-row"><span style="font-size:13px;">3 信号跨书自动避让</span><input id="mg-en" type="checkbox" class="switch-input" ${g.guard_enabled !== false ? 'checked' : ''} /></label>
      <div class="form-grid-2">
        <div><label class="muted">静默冷却(分钟)</label><input id="mg-cd" type="number" class="input num" min="2" max="60" value="${Number(g.guard_cooldown_minutes || 10)}" /></div>
        <div style="display:flex;align-items:flex-end;"><button class="btn sm" style="width:100%;" onclick="saveGuardMobile(this)">保存守卫</button></div>
      </div>
    </div>
    <div class="card col" style="gap:10px;">
      <strong>官方 API Key（自动同步）</strong>
      <div class="row" style="gap:8px;"><input id="set-apikey" class="input" placeholder="wrk-... 校准今日阅读总时长" value="${esc(cfg.weread_api_key || '')}" /><button class="btn sm sec" style="white-space:nowrap;" onclick="autoApiKeyNow(this)">自动获取</button></div>
      <strong>每日阅读目标（分钟）</strong>
      <input id="set-goal" type="number" class="input num" min="5" max="1440" value="${Number(cfg.daily_goal_minutes || 60)}" />
      <strong>消息推送通知</strong>
      <select id="set-ch"><option value="">关闭</option><option value="bark" ${cfg.push_channel === 'bark' ? 'selected' : ''}>Bark</option><option value="pushplus" ${cfg.push_channel === 'pushplus' ? 'selected' : ''}>PushPlus</option><option value="serverchan" ${cfg.push_channel === 'serverchan' ? 'selected' : ''}>Server酱</option><option value="telegram" ${cfg.push_channel === 'telegram' ? 'selected' : ''}>Telegram (bot_token|chat_id)</option><option value="webhook" ${cfg.push_channel === 'webhook' ? 'selected' : ''}>Webhook</option></select>
      <input id="set-target" class="input" placeholder="推送 Token / Webhook URL" value="${esc(cfg.push_target || '')}" />
      <strong>面板管理密码（留空不改）</strong>
      <input id="set-pwd" type="password" class="input" placeholder="新管理密码" />
      <div class="row" style="gap:8px;margin-top:4px;"><button class="btn" style="flex:1;" onclick="saveSettingsNow(this)">保存设置</button><button class="btn sec" onclick="testPushNow(this)">测试推送</button></div>
    </div>
    <div class="card col" style="gap:10px;">
      <div class="row"><strong>系统遥测与热备份</strong><button class="btn sm sec" onclick="withBtnBusy(this,'下载中...',downloadDbBackup)">导出 DB 备份</button></div>
      <div class="telem-grid num">
        <div class="telem-item"><div class="muted" style="font-size:11px;">WRPA P95</div><div class="telem-val">${Number(t.wrpa?.p95_ms || 0).toFixed(1)}ms</div></div>
        <div class="telem-item"><div class="muted" style="font-size:11px;">SQLite P95</div><div class="telem-val">${Number(t.db?.p95_ms || 0).toFixed(2)}ms</div></div>
        <div class="telem-item"><div class="muted" style="font-size:11px;">章节缓存命中</div><div class="telem-val">${Number(t.chapter_cache?.hit_rate_pct || 0).toFixed(0)}%</div></div>
        <div class="telem-item"><div class="muted" style="font-size:11px;">SSE 连接</div><div class="telem-val">${t.sse_subscribers || 0}</div></div>
      </div>
    </div>
    <div class="card row"><div><strong>控制台会话</strong><div class="muted">退出当前浏览器管理登录态</div></div><button class="btn sm danger" onclick="logoutPanel()">退出</button></div>`;
}

async function saveGuardMobile(btn) { await withBtnBusy(btn, '保存...', async () => { const r = await api('/guard', { method: 'PUT', body: JSON.stringify({ guard_enabled: Boolean(document.getElementById('mg-en')?.checked), guard_cooldown_minutes: Number(document.getElementById('mg-cd')?.value || 10) }) }); state.guard = r; updateMobileMuteButton(r); showToast('守卫设置已保存', 'ok'); }); }
async function autoApiKeyNow(btn) { await withBtnBusy(btn, '获取中...', async () => { const r = await api('/settings/auto-apikey', { method: 'POST' }); if (r.weread_api_key) { document.getElementById('set-apikey').value = r.weread_api_key; showToast('已自动获取并保存 API Key', 'ok'); } else { showToast('未获取到 API Key，请确认已扫码登录', 'error'); } }); }
async function saveSettingsNow(btn) { await withBtnBusy(btn, '保存中...', async () => { await api('/settings', { method: 'PUT', body: JSON.stringify({ daily_goal_minutes: Number(document.getElementById('set-goal').value || 60), push_channel: document.getElementById('set-ch').value, push_target: document.getElementById('set-target').value, weread_api_key: document.getElementById('set-apikey').value, panel_password: document.getElementById('set-pwd').value }) }); showToast('设置已保存', 'ok'); }); }
async function testPushNow(btn) { await withBtnBusy(btn, '测试中...', async () => { const r = await api('/settings/test-push', { method: 'POST' }); showToast(r.sent ? '测试推送发送成功' : `未发送: ${r.reason || r.status}`, r.sent ? 'ok' : 'error'); }); }
