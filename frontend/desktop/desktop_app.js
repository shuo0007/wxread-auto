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
  disconnectEventStream();
  document.getElementById('login-view').classList.remove('hidden');
  document.getElementById('main-view').classList.add('hidden');
}

function showMain() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('main-view').classList.remove('hidden');
  applyTheme(getTheme());
  startDesktopSse();
  switchTab(state.tab);
  api('/weauth/prewarm', { method: 'POST' }).catch(() => {});
}

function startDesktopSse() {
  connectEventStream({
    onStatus: (live) => updateSseBadge(live),
    onTaskHeartbeat: () => {
      if (state.tab === 'dashboard') loadDesktopDashboard().catch(() => {});
    },
    onTaskStatus: () => {
      if (state.tab === 'dashboard') loadDesktopDashboard().catch(() => {});
      else if (state.tab === 'tasks') loadDesktopTasks().catch(() => {});
    },
    onGuardState: (g) => {
      state.guard = g;
      if (state.dashboard) state.dashboard.guard = g;
      updateGuardMuteButton(g);
      if (state.tab === 'dashboard') renderDesktopDashboard();
      else if (state.tab === 'smart') loadDesktopSmartPlan().catch(() => {});
    },
    onSliceUpdate: () => {
      if (state.tab === 'smart') loadDesktopSmartPlan().catch(() => {});
      else if (state.tab === 'dashboard') loadDesktopDashboard().catch(() => {});
    },
  });
}

async function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.sb-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === tab));
  document.querySelectorAll('.tab-pane').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${tab}`)?.classList.remove('hidden');
  const titles = { dashboard: '总览看板', shelf: '我的书架', smart: '自动排程与免打扰', tasks: '阅读计划', logs: '执行记录', settings: '账号与设置' };
  document.getElementById('hdr-title').textContent = titles[tab] || '工作台';
  try {
    if (tab === 'dashboard') await loadDesktopDashboard();
    if (tab === 'shelf') await loadDesktopShelf();
    if (tab === 'smart') await loadDesktopSmartPlan();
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

async function analyzeBookDesktop(bookId, btn) {
  await withBtnBusy(btn, '分析中...', async () => {
    const r = await api(`/books/${encodeURIComponent(bookId)}/analyze`, { method: 'POST' });
    const idx = state.books.findIndex((b) => String(b.book_id) === String(bookId));
    if (idx >= 0) {
      state.books[idx].total_words = r.total_words;
      state.books[idx].chapter_count = r.chapter_count;
      state.books[idx].progress_pct = r.progress_pct;
      state.books[idx].is_finished = r.is_finished ? 1 : 0;
    }
    showToast(`字数分析完成：${fmtWords(r.total_words)}（${r.chapter_count} 章 · 已读 ${Number(r.progress_pct || 0).toFixed(1)}%）`, 'ok');
    if (state.tab === 'shelf') renderDesktopShelf();
    if (state.drawerTarget && String(state.drawerTarget.bookId) === String(bookId)) {
      state.drawerTarget.totalWords = r.total_words;
      state.drawerTarget.readWords = r.read_words;
      refreshDwEstimate('wph');
    }
  });
}

function closePauseMenuDesktop() {
  document.getElementById('pause-menu-desktop')?.classList.add('hidden');
}

function onPauseButtonDesktop(ev, btn) {
  if (ev) ev.stopPropagation();
  const g = state.guard || {};
  if (g.muted) {
    closePauseMenuDesktop();
    resumeGuardDesktop(btn);
    return;
  }
  document.getElementById('pause-menu-desktop')?.classList.toggle('hidden');
}

function openPauseModalDesktop() {
  closeModal();
  const m = document.getElementById('modal-root');
  m.classList.remove('hidden');
  m.innerHTML = `<div class="modal-card" style="text-align:left;" onclick="event.stopPropagation()">
    <div class="row" style="margin-bottom:8px;"><strong>选择暂停挂机时长</strong><button class="btn sm sec" onclick="closeModal()">关闭</button></div>
    <div class="muted" style="margin-bottom:12px;">暂停期间云端不会上报阅读时长，已排程进度完整保留</div>
    <div class="col" style="gap:6px;">
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="closeModal();pauseAutoDesktop(30)"><span class="pause-item-title">暂停 30 分钟</span><span class="pause-item-desc">短时手机阅读，到点自动恢复</span></button>
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="closeModal();pauseAutoDesktop(60)"><span class="pause-item-title">暂停 1 小时</span><span class="pause-item-desc">适合通勤或午休看书</span></button>
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="closeModal();pauseAutoDesktop(120)"><span class="pause-item-title">暂停 2 小时</span><span class="pause-item-desc">晚间沉浸手读，互不打扰</span></button>
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="closeModal();pauseAutoDesktop(0)"><span class="pause-item-title">一直暂停直到我恢复</span><span class="pause-item-desc">需你手动点击「恢复挂机」</span></button>
    </div>
  </div>`;
}

async function pauseAutoDesktop(minutes) {
  closePauseMenuDesktop();
  try {
    const res = await api('/guard/mute', { method: 'POST', body: JSON.stringify({ minutes: Number(minutes || 0), source: 'manual' }) });
    state.guard = res;
    updateGuardMuteButton(res);
    const lbl = Number(minutes) === 0
      ? '已暂停挂机，直到你手动恢复'
      : (Number(minutes) >= 60 ? `已暂停挂机 ${Number(minutes) / 60} 小时` : `已暂停挂机 ${minutes} 分钟`);
    showToast(lbl, 'ok');
    if (state.tab === 'dashboard') await loadDesktopDashboard();
    else if (state.tab === 'smart') await loadDesktopSmartPlan();
  } catch (err) {
    showToast(err?.message || '暂停失败', 'error');
  }
}

async function quickStartBookDesktop(bookId, btn) {
  const b = (state.books || []).find((x) => String(x.book_id) === String(bookId)) || { book_id: bookId, title: bookId };
  await withBtnBusy(btn, '启动中...', async () => {
    const existing = (state.tasks || []).find((t) => String(t.book_id) === String(bookId));
    if (existing) {
      await api(`/tasks/${existing.id}/start`, { method: 'POST' });
    } else {
      const res = await api('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          book_id: String(b.book_id),
          book_title: b.title || String(b.book_id),
          target_minutes: 45,
          schedule_type: 'manual',
          cron_expr: '30 8 * * *',
          words_per_hour: 4.0,
          progress_sync_mode: 'cloud_latest',
          on_finish_action: 'mark_stop',
          auto_mark_finish: true,
        }),
      });
      if (res.task?.id) await api(`/tasks/${res.task.id}/start`, { method: 'POST' });
    }
    showToast(`已开始挂机《${b.title || bookId}》`, 'ok');
    await switchTab('dashboard');
  });
}

async function toggleGuardMuteDesktop(btn) {
  const g = state.guard || {};
  if (g.muted) return resumeGuardDesktop(btn);
  return pauseAutoDesktop(0);
}

async function resumeGuardDesktop(btn) {
  await withBtnBusy(btn, '恢复中...', async () => {
    const res = await api('/guard/resume', { method: 'POST', body: JSON.stringify({ source: 'manual' }) });
    state.guard = res;
    updateGuardMuteButton(res);
    showToast('已恢复云端自动挂机', 'ok');
    if (state.tab === 'dashboard') await loadDesktopDashboard();
    else if (state.tab === 'smart') await loadDesktopSmartPlan();
  });
}

async function probeGuardDesktop(btn) {
  await withBtnBusy(btn, '探测中...', async () => {
    const res = await api('/guard/probe', { method: 'POST' });
    state.guard = res.guard || state.guard;
    updateGuardMuteButton(state.guard);
    const dec = res.decision || {};
    showToast(dec.reason || (dec.allowed ? '手机空闲' : '检测到避让条件'), dec.allowed ? 'ok' : 'info');
    if (state.tab === 'dashboard') await loadDesktopDashboard();
    else if (state.tab === 'smart') await loadDesktopSmartPlan();
  });
}

async function applySmartPresetDesktop(presetKey, btn) {
  await withBtnBusy(btn, null, async () => {
    await api('/smart-plan', {
      method: 'PUT',
      body: JSON.stringify({ smart_preset: presetKey, apply_preset_slots: true, auto_rebuild: true }),
    });
    showToast('已应用作息预设并重算排程', 'ok');
    await loadDesktopSmartPlan();
  });
}

function setSmartStrategyDesktop(strategy) {
  const inp = document.getElementById('sp-strategy');
  if (inp) inp.value = strategy;
  if (state.smartPlan) state.smartPlan.smart_strategy = strategy;
  renderDesktopSmartPlan();
}

function collectDndSlotsDesktop() {
  const list = [];
  document.querySelectorAll('#gd-dnd-list [data-dnd-idx]').forEach((row) => {
    list.push({
      label: row.querySelector('[data-dnd-field="label"]')?.value || '免打扰',
      start: row.querySelector('[data-dnd-field="start"]')?.value || '19:00',
      end: row.querySelector('[data-dnd-field="end"]')?.value || '23:59',
      enabled: Boolean(row.querySelector('[data-dnd-field="enabled"]')?.checked),
    });
  });
  return list;
}

function addDndSlotDesktop() {
  if (!state.smartPlan) return;
  if (!state.smartPlan.guard) state.smartPlan.guard = { guard_dnd_slots: [] };
  const cur = collectDndSlotsDesktop();
  cur.push({ label: '自定义免打扰', start: '20:00', end: '22:30', enabled: true });
  state.smartPlan.guard.guard_dnd_slots = cur;
  renderDesktopSmartPlan();
}

function removeDndSlotDesktop(idx) {
  if (!state.smartPlan?.guard) return;
  const cur = collectDndSlotsDesktop();
  cur.splice(idx, 1);
  state.smartPlan.guard.guard_dnd_slots = cur;
  renderDesktopSmartPlan();
}

async function saveSmartPlanDesktop(btn) {
  await withBtnBusy(btn, '保存中...', async () => {
    const body = {
      smart_plan_enabled: Boolean(document.getElementById('sp-enabled')?.checked),
      smart_strategy: document.getElementById('sp-strategy')?.value || 'deadline',
      smart_daily_budget_minutes: Number(document.getElementById('sp-budget')?.value || 120),
      smart_daily_hard_cap_minutes: Number(document.getElementById('sp-hardcap')?.value || 360),
      smart_slice_min_minutes: Number(document.getElementById('sp-smin')?.value || 20),
      smart_slice_max_minutes: Number(document.getElementById('sp-smax')?.value || 45),
      count_manual_reading_toward_goal: Boolean(document.getElementById('sp-count-manual')?.checked),
      auto_rebuild: true,
    };
    await api('/smart-plan', { method: 'PUT', body: JSON.stringify(body) });
    showToast('智能配时配置已保存并生成今日排程', 'ok');
    await loadDesktopSmartPlan();
  });
}

async function rebuildSmartPlanDesktop(btn) {
  await withBtnBusy(btn, '重算中...', async () => {
    await api('/smart-plan/rebuild', { method: 'POST' });
    showToast('今日智能配时排程已重算', 'ok');
    await loadDesktopSmartPlan();
  });
}

async function skipSliceDesktop(sliceId, btn) {
  await withBtnBusy(btn, '处理中...', async () => {
    await api(`/smart-plan/slices/${sliceId}/skip`, { method: 'POST' });
    showToast('已跳过该时段切片', 'ok');
    await loadDesktopSmartPlan();
  });
}

async function saveGuardDesktop(btn) {
  await withBtnBusy(btn, '保存中...', async () => {
    const body = {
      guard_enabled: Boolean(document.getElementById('gd-enabled')?.checked),
      guard_auto_resume: Boolean(document.getElementById('gd-autoresume')?.checked),
      guard_cooldown_minutes: Number(document.getElementById('gd-cooldown')?.value || 10),
      guard_dnd_slots: collectDndSlotsDesktop(),
    };
    const res = await api('/guard', { method: 'PUT', body: JSON.stringify(body) });
    state.guard = res;
    updateGuardMuteButton(res);
    showToast('手机在读守卫配置已更新', 'ok');
    await loadDesktopSmartPlan();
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
function logoutPanelDesktop() { disconnectEventStream(); state.token = ''; localStorage.removeItem('wr_panel_token'); showLogin(); showToast('已退出登录'); }

function openDesktopTaskDrawer(bookId, runNow) {
  const b = state.books.find((x) => String(x.book_id) === String(bookId)) || { book_id: bookId, title: bookId };
  const totalWords = Number(b.total_words || 0);
  const pct = Number(b.progress_pct || b.progress || 0);
  const readWords = totalWords > 0 ? Math.round(totalWords * Math.min(100, pct) / 100) : 0;
  openDesktopDrawerForm({
    bookId: String(b.book_id),
    bookTitle: b.title || String(b.book_id),
    mode: runNow ? 'immediate' : 'daily',
    minutes: 45,
    time: '08:30',
    runAt: '',
    jitter: 5,
    chapterUid: 0,
    editId: null,
    totalWords,
    readWords,
    wordsPerHour: 4.0,
    targetFinishDays: 0,
    progressSyncMode: 'cloud_latest',
    onFinishAction: 'mark_stop',
    autoMarkFinish: true,
    inSmartPlan: false,
    weight: 10,
    priority: 100,
  });
}

function openEditTaskDrawer(taskId) {
  const t = state.tasks.find((x) => Number(x.id) === Number(taskId));
  if (!t) return;
  const parts = String(t.cron_expr || '0 8 * * *').split(/\s+/);
  const hhmm = `${String(parts[1] || '8').padStart(2, '0')}:${String(parts[0] || '0').padStart(2, '0')}`;
  const totalWords = Number(t.total_words || 0);
  const remWords = Number(t.remaining_words || 0);
  openDesktopDrawerForm({
    bookId: t.book_id,
    bookTitle: t.book_title,
    mode: t.schedule_type || 'daily',
    minutes: t.target_minutes || 30,
    time: hhmm,
    runAt: t.run_at || '',
    jitter: Number(t.jitter_minutes ?? 5),
    chapterUid: Number(t.current_chapter_uid || 0),
    editId: t.id,
    enabled: Boolean(t.enabled),
    totalWords,
    readWords: Math.max(0, totalWords - remWords),
    wordsPerHour: Number(t.words_per_hour || 4.0),
    targetFinishDays: Number(t.target_finish_days || 0),
    progressSyncMode: t.progress_sync_mode || 'cloud_latest',
    onFinishAction: t.on_finish_action || 'mark_stop',
    autoMarkFinish: t.auto_mark_finish !== 0,
    inSmartPlan: Boolean(t.in_smart_plan),
    weight: Number(t.weight || 10),
    priority: Number(t.priority || 100),
  });
}

function refreshDwEstimate(driver = 'wph') {
  const tgt = state.drawerTarget || {};
  const wphInp = document.getElementById('dw-wph');
  const wphRange = document.getElementById('dw-wph-range');
  const daysInp = document.getElementById('dw-days');
  const minInp = document.getElementById('dw-min');
  const sumEl = document.getElementById('dw-speed-summary');
  if (!wphInp || !sumEl) return;

  const dailyMin = Math.max(15, Number(minInp?.value || 45));
  let wph = Number(wphInp.value || 4.0);
  let days = Number(daysInp?.value || 0);

  const est = driver === 'days' && days > 0 && tgt.totalWords > 0
    ? estimatePlanLocal({ totalWords: tgt.totalWords, readWords: tgt.readWords || 0, days, dailyMin })
    : estimatePlanLocal({ totalWords: tgt.totalWords || 0, readWords: tgt.readWords || 0, wph, dailyMin });

  if (driver === 'days' && days > 0 && tgt.totalWords > 0) {
    wphInp.value = est.wordsPerHour;
    if (wphRange) wphRange.value = est.wordsPerHour;
  } else {
    if (wphRange && driver === 'wph') wphRange.value = Math.min(50, Math.max(0.3, wph));
    if (wphInp && driver === 'range') wphInp.value = wphRange.value;
  }
  const wordsLabel = tgt.totalWords > 0
    ? `全书 ${fmtWords(tgt.totalWords)}（剩余 ${fmtWords(est.remainingWords)}） · 预计总耗时 ${est.remainingHours} 小时 · 约 ${est.remainingDays} 天读完（${est.etaDate}）`
    : '尚未获取全书字数，点击右侧「测字数」即可精确推算读完天数';
  sumEl.innerHTML = `<div class="row" style="margin-bottom:4px;"><span class="risk-badge ${est.risk.level}">${esc(est.risk.label)} · ${est.wordsPerHour} 万字/小时</span>${est.exceededCap ? '<span class="badge err">已触达 50 万字/小时安全上限</span>' : ''}</div><div class="muted num" style="font-size:12px;">${esc(wordsLabel)}</div><div class="muted" style="font-size:11px;margin-top:2px;">${esc(est.risk.hint)}</div>`;
}

function openDesktopDrawerForm(cfg) {
  state.drawerTarget = { bookId: cfg.bookId, bookTitle: cfg.bookTitle, origRunAt: cfg.runAt || '', origEnabled: cfg.enabled !== false, totalWords: cfg.totalWords || 0, readWords: cfg.readWords || 0 };
  const root = document.getElementById('drawer-root');
  root.classList.remove('hidden');
  const mins = [15, 30, 45, 60, 90, 120].map((v) => `<button type="button" class="pill ${cfg.minutes === v ? 'active' : ''}" onclick="pickDwVal('dw-min',${v},this);refreshDwEstimate('wph')">${v}分</button>`).join('');
  const jits = [0, 3, 5, 10, 15].map((v) => `<button type="button" class="pill ${cfg.jitter === v ? 'active' : ''}" onclick="pickDwVal('dw-jitter',${v},this)">±${v}分</button>`).join('');
  const firstVal = cfg.editId ? 'manual' : 'immediate';
  const firstLbl = cfg.editId ? '手动触发' : '立即开刷';
  const runAtVal = cfg.runAt || (cfg.mode === 'once' ? defaultOnceRunAt() : '');

  root.innerHTML = `<div class="drawer" onclick="event.stopPropagation()">
    <div class="row" style="margin-bottom:14px;">
      <div><strong style="font-size:17px;">${esc(cfg.bookTitle)}</strong><div class="muted">${cfg.editId ? '编辑阅读计划 · v2.0 控速引擎' : '创建阅读任务 · v2.0 控速引擎'}</div></div>
      <button class="btn sm sec" onclick="closeDrawer()">关闭</button>
    </div>
    <div class="col" style="gap:12px;">
      <div class="speed-box">
        <div class="row">
          <strong style="font-size:13px;">字数与阅读速度双向推算</strong>
          <button type="button" class="btn sm sec" onclick="analyzeBookDesktop('${esc(cfg.bookId)}',this)">实时分析字数</button>
        </div>
        <div class="form-grid-2">
          <div><label class="muted">阅读速度（万字/小时）</label><input id="dw-wph" type="number" step="0.1" min="0.3" max="50" class="input num" value="${cfg.wordsPerHour}" oninput="refreshDwEstimate('wph')" /></div>
          <div><label class="muted">目标读完天数（选填反推）</label><input id="dw-days" type="number" min="0" max="3650" class="input num" value="${cfg.targetFinishDays || ''}" placeholder="如 30 天" oninput="refreshDwEstimate('days')" /></div>
        </div>
        <input id="dw-wph-range" type="range" class="speed-range" min="0.3" max="50" step="0.1" value="${cfg.wordsPerHour}" oninput="document.getElementById('dw-wph').value=this.value;refreshDwEstimate('range')" />
        <div id="dw-speed-summary"></div>
      </div>

      <div class="muted">单次阅读时长（分钟）</div>
      <div class="pill-grid">${mins}</div>
      <input id="dw-min" type="number" class="input num" value="${cfg.minutes}" min="1" max="600" oninput="refreshDwEstimate('wph')" />

      <div class="muted">执行方式</div>
      <input id="dw-type" type="hidden" value="${cfg.mode}" />
      <div class="seg"><button type="button" class="${cfg.mode === firstVal ? 'active' : ''}" onclick="setDwMode('${firstVal}',this)">${firstLbl}</button><button type="button" class="${cfg.mode === 'daily' ? 'active' : ''}" onclick="setDwMode('daily',this)">每天定时</button><button type="button" class="${cfg.mode === 'once' ? 'active' : ''}" onclick="setDwMode('once',this)">单次定时</button></div>
      <div id="dw-daily-box" class="${cfg.mode === 'daily' ? '' : 'hidden'}"><label class="muted">每日开刷时间</label><input id="dw-time" type="time" class="input" value="${esc(cfg.time)}" /></div>
      <div id="dw-once-box" class="${cfg.mode === 'once' ? '' : 'hidden'}"><label class="muted">指定日期时间</label><input id="dw-runat" type="datetime-local" class="input" value="${esc(runAtVal)}" /></div>

      <div class="muted">随机浮动延迟（分钟）</div>
      <div class="pill-grid">${jits}</div>
      <input id="dw-jitter" type="number" class="input num" value="${cfg.jitter}" min="0" max="60" />

      <div class="form-grid-2">
        <div>
          <label class="muted">云端进度对齐</label>
          <select id="dw-sync"><option value="cloud_latest" ${cfg.progressSyncMode==='cloud_latest'?'selected':''}>防回退取较新进度</option><option value="force_cloud" ${cfg.progressSyncMode==='force_cloud'?'selected':''}>强制跟随云端</option><option value="local_only" ${cfg.progressSyncMode==='local_only'?'selected':''}>仅按本地章节</option></select>
        </div>
        <div>
          <label class="muted">读完 100% 动作</label>
          <select id="dw-finish"><option value="mark_stop" ${cfg.onFinishAction==='mark_stop'?'selected':''}>标记读完并停刷</option><option value="next_queue" ${cfg.onFinishAction==='next_queue'?'selected':''}>自动切下一本书</option><option value="loop_restart" ${cfg.onFinishAction==='loop_restart'?'selected':''}>从头循环重读</option></select>
        </div>
      </div>

      <label class="switch-row" style="cursor:pointer;"><span style="font-size:13px;font-weight:600;">纳入多书「自动排程」计划池</span><input id="dw-smart" type="checkbox" class="switch-input" ${cfg.inSmartPlan ? 'checked' : ''} /></label>
      <div class="form-grid-2">
        <div><label class="muted">智能配时权重 (1-100)</label><input id="dw-weight" type="number" class="input num" min="1" max="100" value="${cfg.weight}" /></div>
        <div><label class="muted">顺序优先级 (越小越先)</label><input id="dw-prio" type="number" class="input num" min="1" max="9999" value="${cfg.priority}" /></div>
      </div>

      <div class="row"><span class="muted">起始章节</span><button type="button" class="btn sm ghost" onclick="loadDwChapters('${esc(cfg.bookId)}',${cfg.chapterUid},true)">刷新目录</button></div>
      <select id="dw-chap"><option value="${cfg.chapterUid}">正在加载章节目录...</option></select>
      <button class="btn lg" style="margin-top:8px;" onclick="submitDwTask(${cfg.editId || 'null'},this)">${cfg.editId ? '保存修改' : (cfg.mode === 'immediate' ? '保存并立即开刷' : '保存计划')}</button>
    </div>
  </div>`;
  refreshDwEstimate('wph');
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
    const wph = Math.max(0.3, Math.min(50.0, Number(document.getElementById('dw-wph')?.value || 4.0)));
    const targetDays = Math.max(0, Math.round(Number(document.getElementById('dw-days')?.value || 0)));
    const runAt = document.getElementById('dw-runat').value || '';
    if (stype === 'once') {
      if (!runAt) throw new Error('请选择单次执行时间');
      if (Date.parse(runAt) <= Date.now()) throw new Error('单次执行时间必须晚于当前时间');
    }
    const [hh, mm] = (document.getElementById('dw-time').value || '08:30').split(':');
    const body = {
      target_minutes: Math.round(mins),
      schedule_type: stype === 'immediate' ? 'manual' : stype,
      cron_expr: `${Number(mm || 0)} ${Number(hh || 8)} * * *`,
      run_at: runAt,
      jitter_minutes: Math.round(jitter),
      current_chapter_uid: Number(document.getElementById('dw-chap').value || 0),
      words_per_hour: wph,
      target_finish_days: targetDays,
      progress_sync_mode: document.getElementById('dw-sync')?.value || 'cloud_latest',
      on_finish_action: document.getElementById('dw-finish')?.value || 'mark_stop',
      auto_mark_finish: true,
      in_smart_plan: Boolean(document.getElementById('dw-smart')?.checked),
      weight: Math.max(1, Math.min(100, Math.round(Number(document.getElementById('dw-weight')?.value || 10)))),
      priority: Math.max(1, Math.min(9999, Math.round(Number(document.getElementById('dw-prio')?.value || 100)))),
    };
    if (editId && stype === 'once' && !origEnabled && runAt !== origRunAt) body.enabled = true;
    if (editId) {
      await api(`/tasks/${editId}`, { method: 'PUT', body: JSON.stringify(body) });
      closeDrawer();
      showToast('计划已更新', 'ok');
      await loadDesktopTasks();
    } else {
      body.book_id = bookId;
      body.book_title = bookTitle;
      const res = await api('/tasks', { method: 'POST', body: JSON.stringify(body) });
      closeDrawer();
      if (stype === 'immediate' && res.task?.id) {
        await api(`/tasks/${res.task.id}/start`, { method: 'POST' });
        showToast('任务已启动', 'ok');
        await switchTab('dashboard');
      } else {
        showToast('计划已保存', 'ok');
        await switchTab('tasks');
      }
    }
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
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); closeModal(); closePauseMenuDesktop(); } });
document.addEventListener('click', () => closePauseMenuDesktop());

// Background sync fallback (30s when SSE live, 8s when disconnected)
setInterval(() => {
  if (!state.token || state.tab !== 'dashboard' || document.getElementById('main-view').classList.contains('hidden')) return;
  if (state.sseConnected && Date.now() - state.dashFetchedAt < 28000) return;
  loadDesktopDashboard().catch(() => {});
}, 8000);
// Surgical zero-flicker 1s live tick patching (never rebuilds innerHTML)
setInterval(() => {
  if (state.token && state.tab === 'dashboard' && state.dashboard?.running_tasks?.length) patchDesktopLiveTicks();
}, 1000);
applyTheme(getTheme());
if (state.token) showMain(); else showLogin();
