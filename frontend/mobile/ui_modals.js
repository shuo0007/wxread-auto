function closeModal() {
  if (state.qrAbort) { state.qrAbort.abort(); state.qrAbort = null; }
  const m = document.getElementById('modal-root');
  m.classList.add('hidden');
  m.innerHTML = '';
}

function openPauseSheetMobile() {
  closeModal();
  const m = document.getElementById('modal-root');
  m.classList.remove('hidden');
  m.innerHTML = `<div class="sheet" onclick="event.stopPropagation()">
    <div class="row" style="margin-bottom:8px;"><strong>选择暂停挂机时长</strong><button class="btn sm sec" onclick="closeModal()">关闭</button></div>
    <div class="muted" style="margin-bottom:12px;">暂停期间云端不会上报阅读时长，已排程进度完整保留</div>
    <div class="col" style="gap:8px;">
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="pauseAutoMobile(30)"><span class="pause-item-title">暂停 30 分钟</span><span class="pause-item-desc">短时手机阅读，到点自动恢复</span></button>
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="pauseAutoMobile(60)"><span class="pause-item-title">暂停 1 小时</span><span class="pause-item-desc">适合通勤或午休看书</span></button>
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="pauseAutoMobile(120)"><span class="pause-item-title">暂停 2 小时</span><span class="pause-item-desc">晚间沉浸手读，互不打扰</span></button>
      <button type="button" class="pause-item" style="border:1px solid var(--border);" onclick="pauseAutoMobile(0)"><span class="pause-item-title">一直暂停直到我恢复</span><span class="pause-item-desc">需你手动点「恢复挂机」</span></button>
    </div>
  </div>`;
}

function openTaskSheetById(bookId, runNow) {
  const b = state.books.find((x) => String(x.book_id) === String(bookId)) || { book_id: bookId, title: bookId };
  const totalWords = Number(b.total_words || 0);
  const pct = Number(b.progress_pct || b.progress || 0);
  openTaskFormSheet({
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
    readWords: totalWords > 0 ? Math.round(totalWords * Math.min(100, pct) / 100) : 0,
    wordsPerHour: 4.0,
    targetFinishDays: 0,
    progressSyncMode: 'cloud_latest',
    onFinishAction: 'mark_stop',
    inSmartPlan: false,
    weight: 10,
  });
}

function openEditTaskSheet(taskId) {
  const t = state.tasks.find((x) => Number(x.id) === Number(taskId));
  if (!t) return;
  const parts = String(t.cron_expr || '0 8 * * *').split(/\s+/);
  const hhmm = `${String(parts[1] || '8').padStart(2, '0')}:${String(parts[0] || '0').padStart(2, '0')}`;
  const totalWords = Number(t.total_words || 0);
  const remWords = Number(t.remaining_words || 0);
  openTaskFormSheet({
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
    inSmartPlan: Boolean(t.in_smart_plan),
    weight: Number(t.weight || 10),
  });
}

function refreshTkEstimate(driver = 'wph') {
  const tgt = state.taskFormTarget || {};
  const wphInp = document.getElementById('tk-wph');
  const wphRange = document.getElementById('tk-wph-range');
  const daysInp = document.getElementById('tk-days');
  const minInp = document.getElementById('tk-min');
  const sumEl = document.getElementById('tk-speed-summary');
  if (!wphInp || !sumEl) return;
  const dailyMin = Math.max(15, Number(minInp?.value || 45));
  const wph = Number(wphInp.value || 4.0);
  const days = Number(daysInp?.value || 0);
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
  const info = tgt.totalWords > 0
    ? `${fmtWords(tgt.totalWords)} · 预计 ${est.remainingHours}h / ${est.remainingDays}天（${est.etaDate}）`
    : '点「测字」后自动推算全书读完天数';
  sumEl.innerHTML = `<div class="row"><span class="risk-badge ${est.risk.level}">${esc(est.risk.label)} ${est.wordsPerHour} 万字/时</span><span class="muted num" style="font-size:11px;">${esc(info)}</span></div>`;
}

function openTaskFormSheet(cfg) {
  state.taskFormTarget = { bookId: cfg.bookId, bookTitle: cfg.bookTitle, origRunAt: cfg.runAt || '', origEnabled: cfg.enabled !== false, totalWords: cfg.totalWords || 0, readWords: cfg.readWords || 0 };
  const m = document.getElementById('modal-root');
  m.classList.remove('hidden');
  const mins = [15, 30, 45, 60, 90, 120].map((v) => `<button type="button" class="pill ${cfg.minutes === v ? 'active' : ''}" onclick="pickTkVal('tk-min',${v},this);refreshTkEstimate('wph')">${v}分</button>`).join('');
  const jits = [0, 3, 5, 10, 15].map((v) => `<button type="button" class="pill ${cfg.jitter === v ? 'active' : ''}" onclick="pickTkVal('tk-jitter',${v},this)">±${v}分</button>`).join('');
  const firstVal = cfg.editId ? 'manual' : 'immediate';
  const firstLbl = cfg.editId ? '手动触发' : '立即开刷';
  const runAtVal = cfg.runAt || (cfg.mode === 'once' ? defaultOnceRunAt() : '');
  m.innerHTML = `<div class="sheet" onclick="event.stopPropagation()">
    <div class="row" style="margin-bottom:12px;"><div><strong style="font-size:16px;">${esc(cfg.bookTitle)}</strong><div class="muted">${cfg.editId ? '编辑计划 · 控速引擎' : '创建阅读任务 · 控速引擎'}</div></div><button class="btn sm sec" onclick="closeModal()">关闭</button></div>
    <div class="col" style="gap:10px;">
      <div class="speed-box">
        <div class="row"><strong style="font-size:12px;">字数与阅读速度双向推算</strong><button type="button" class="btn sm sec" onclick="analyzeBookMobile('${esc(cfg.bookId)}',this)">测字数</button></div>
        <div class="form-grid-2">
          <div><label class="muted">速度(万字/时)</label><input id="tk-wph" type="number" step="0.1" min="0.3" max="50" class="input num" value="${cfg.wordsPerHour}" oninput="refreshTkEstimate('wph')" /></div>
          <div><label class="muted">目标读完(天)</label><input id="tk-days" type="number" min="0" max="3650" class="input num" value="${cfg.targetFinishDays || ''}" placeholder="如 30" oninput="refreshTkEstimate('days')" /></div>
        </div>
        <input id="tk-wph-range" type="range" class="speed-range" min="0.3" max="50" step="0.1" value="${cfg.wordsPerHour}" oninput="document.getElementById('tk-wph').value=this.value;refreshTkEstimate('range')" />
        <div id="tk-speed-summary"></div>
      </div>
      <div class="muted">单次阅读时长（分钟）</div>
      <div class="pill-grid">${mins}</div>
      <input id="tk-min" type="number" class="input num" value="${cfg.minutes}" min="1" max="600" oninput="refreshTkEstimate('wph')" />
      <div class="muted">执行方式</div>
      <input id="tk-type" type="hidden" value="${cfg.mode}" />
      <div class="seg"><button type="button" class="${cfg.mode === firstVal ? 'active' : ''}" onclick="setTkMode('${firstVal}',this)">${firstLbl}</button><button type="button" class="${cfg.mode === 'daily' ? 'active' : ''}" onclick="setTkMode('daily',this)">每天定时</button><button type="button" class="${cfg.mode === 'once' ? 'active' : ''}" onclick="setTkMode('once',this)">单次定时</button></div>
      <div id="tk-daily-box" class="${cfg.mode === 'daily' ? '' : 'hidden'}"><label class="muted">每日开刷时间</label><input id="tk-time" type="time" class="input" value="${esc(cfg.time)}" /></div>
      <div id="tk-once-box" class="${cfg.mode === 'once' ? '' : 'hidden'}"><label class="muted">指定日期时间</label><input id="tk-runat" type="datetime-local" class="input" value="${esc(runAtVal)}" /></div>
      <div class="muted">随机浮动延迟（分钟）</div>
      <div class="pill-grid">${jits}</div>
      <input id="tk-jitter" type="number" class="input num" value="${cfg.jitter}" min="0" max="60" />
      <div class="form-grid-2">
        <div><label class="muted">进度同步</label><select id="tk-sync"><option value="cloud_latest" ${cfg.progressSyncMode==='cloud_latest'?'selected':''}>防回退取较新</option><option value="force_cloud" ${cfg.progressSyncMode==='force_cloud'?'selected':''}>强制随云端</option><option value="local_only" ${cfg.progressSyncMode==='local_only'?'selected':''}>仅按本地</option></select></div>
        <div><label class="muted">读完动作</label><select id="tk-finish"><option value="mark_stop" ${cfg.onFinishAction==='mark_stop'?'selected':''}>标读完停刷</option><option value="next_queue" ${cfg.onFinishAction==='next_queue'?'selected':''}>切下一本书</option><option value="loop_restart" ${cfg.onFinishAction==='loop_restart'?'selected':''}>循环重读</option></select></div>
      </div>
      <label class="switch-row"><span style="font-size:13px;font-weight:600;">纳入多书「自动排程」计划池</span><input id="tk-smart" type="checkbox" class="switch-input" ${cfg.inSmartPlan ? 'checked' : ''} /></label>
      <div class="row"><span class="muted">起始章节</span><button type="button" class="btn sm ghost" onclick="loadChaptersAsync('${esc(cfg.bookId)}',${cfg.chapterUid},true)">刷新目录</button></div>
      <select id="tk-chap"><option value="${cfg.chapterUid}">正在加载章节目录...</option></select>
      <button class="btn lg" onclick="submitTaskForm(${cfg.editId || 'null'},this)">${cfg.editId ? '保存修改' : (cfg.mode === 'immediate' ? '保存并立即开刷' : '保存计划')}</button>
    </div>
  </div>`;
  refreshTkEstimate('wph');
  loadChaptersAsync(cfg.bookId, cfg.chapterUid, false);
}

function pickTkVal(id, val, btn) { document.getElementById(id).value = val; btn.parentElement.querySelectorAll('.pill').forEach((p) => p.classList.remove('active')); btn.classList.add('active'); }
function setTkMode(mode, btn) { document.getElementById('tk-type').value = mode; btn.parentElement.querySelectorAll('button').forEach((b) => b.classList.remove('active')); btn.classList.add('active'); document.getElementById('tk-daily-box').classList.toggle('hidden', mode !== 'daily'); document.getElementById('tk-once-box').classList.toggle('hidden', mode !== 'once'); if (mode === 'once') { const el = document.getElementById('tk-runat'); if (el && !el.value) el.value = defaultOnceRunAt(); } }

async function loadChaptersAsync(bookId, selUid, force) {
  try {
    const chs = await fetchBookChaptersCached(bookId, force);
    const sel = document.getElementById('tk-chap');
    if (!sel) return;
    sel.innerHTML = `<option value="0">自动匹配当前云端进度</option>` + chs.map((c) => `<option value="${c.chapterUid}" ${Number(c.chapterUid) === Number(selUid) ? 'selected' : ''}>第${c.chapterIdx}章 ${esc(c.title)}</option>`).join('');
  } catch (_) {
    const sel = document.getElementById('tk-chap');
    if (sel) sel.innerHTML = `<option value="${selUid || 0}">自动匹配当前云端进度</option>`;
  }
}

async function submitTaskForm(editId, btn) {
  const { bookId, bookTitle, origRunAt, origEnabled } = state.taskFormTarget || {};
  await withBtnBusy(btn, '保存中...', async () => {
    const stype = document.getElementById('tk-type').value;
    const mins = Number(document.getElementById('tk-min').value);
    if (!Number.isFinite(mins) || mins < 1 || mins > 600) throw new Error('阅读时长需在 1 ~ 600 分钟之间');
    const jitter = Number(document.getElementById('tk-jitter').value || 0);
    if (!Number.isFinite(jitter) || jitter < 0 || jitter > 60) throw new Error('随机浮动延迟需在 0 ~ 60 分钟之间');
    const wph = Math.max(0.3, Math.min(50.0, Number(document.getElementById('tk-wph')?.value || 4.0)));
    const targetDays = Math.max(0, Math.round(Number(document.getElementById('tk-days')?.value || 0)));
    const runAt = document.getElementById('tk-runat').value || '';
    if (stype === 'once') {
      if (!runAt) throw new Error('请选择单次执行时间');
      if (Date.parse(runAt) <= Date.now()) throw new Error('单次执行时间必须晚于当前时间');
    }
    const [hh, mm] = (document.getElementById('tk-time').value || '08:30').split(':');
    const body = {
      target_minutes: Math.round(mins),
      schedule_type: stype === 'immediate' ? 'manual' : stype,
      cron_expr: `${Number(mm || 0)} ${Number(hh || 8)} * * *`,
      run_at: runAt,
      jitter_minutes: Math.round(jitter),
      current_chapter_uid: Number(document.getElementById('tk-chap').value || 0),
      words_per_hour: wph,
      target_finish_days: targetDays,
      progress_sync_mode: document.getElementById('tk-sync')?.value || 'cloud_latest',
      on_finish_action: document.getElementById('tk-finish')?.value || 'mark_stop',
      auto_mark_finish: true,
      in_smart_plan: Boolean(document.getElementById('tk-smart')?.checked),
    };
    if (editId && stype === 'once' && !origEnabled && runAt !== origRunAt) body.enabled = true;
    if (editId) {
      await api(`/tasks/${editId}`, { method: 'PUT', body: JSON.stringify(body) });
      closeModal();
      showToast('计划修改已保存', 'ok');
      await loadTasks();
    } else {
      body.book_id = bookId;
      body.book_title = bookTitle;
      const res = await api('/tasks', { method: 'POST', body: JSON.stringify(body) });
      closeModal();
      if (stype === 'immediate' && res.task?.id) {
        await api(`/tasks/${res.task.id}/start`, { method: 'POST' });
        showToast('阅读任务已开始', 'ok');
        await switchTab('dashboard');
      } else {
        showToast('定时计划已保存', 'ok');
        await switchTab('tasks');
      }
    }
  });
}

async function openQrModal(reauth) {
  closeModal();
  const m = document.getElementById('modal-root');
  m.classList.remove('hidden');
  m.innerHTML = `<div class="sheet" style="text-align:center;" onclick="event.stopPropagation()"><div class="row" style="margin-bottom:10px;"><div style="text-align:left;"><strong>微信扫码登录 / 续期</strong><div id="qr-stage" class="muted">正在建立加密会话并生成二维码...</div></div><div class="row" style="gap:6px;"><button id="btn-qr-refresh" class="btn sm sec" onclick="openQrModal(${Boolean(reauth)})">刷新</button><button class="btn sm sec" onclick="closeModal()">关闭</button></div></div><div id="qr-body" style="padding:12px 0;"><div class="muted" style="padding:40px 0;">二维码生成中...</div></div></div>`;
  try {
    const data = await api(`/weauth/qr?reauth=${reauth ? 'true' : 'false'}`);
    if (document.getElementById('modal-root').classList.contains('hidden')) return;
    document.getElementById('qr-stage').textContent = '已就绪 · 请使用微信扫一扫登录';
    document.getElementById('qr-body').innerHTML = `<img src="${data.qr_image}" style="width:210px;height:210px;background:#fff;padding:12px;border-radius:16px;border:1px solid var(--border);box-shadow:0 6px 20px rgba(0,0,0,0.06);" /><div id="qr-status-pill" style="margin-top:12px;"><span class="badge run">等待微信扫码确认...</span></div><div id="otp-box" class="hidden col" style="margin-top:14px;gap:8px;text-align:left;"><input id="qr-otp" class="input" placeholder="请输入 6 位异地登录验证码" /><button class="btn lg" onclick="submitQrOtp('${esc(data.uid)}',this)">提交验证码</button></div>`;
    const ctrl = new AbortController(); state.qrAbort = ctrl;
    while (!ctrl.signal.aborted) {
      try {
        const p = await api(`/weauth/poll?uid=${encodeURIComponent(data.uid)}`, { signal: ctrl.signal });
        if (ctrl.signal.aborted) break;
        if (p.status === 'success') { closeModal(); showToast(`欢迎回来，${p.name || '微信读书用户'}`, 'ok'); await loadDashboard(); if (!state.books.length) api('/shelf/sync', { method: 'POST' }).then((r) => { state.books = r.books || []; }).catch(() => {}); break; }
        if (p.status === 'waiting' && p.scanned) document.getElementById('qr-status-pill').innerHTML = '<span class="badge ok">已扫描，请在手机点击「确认登录」...</span>';
        if (p.status === 'need_otp') { document.getElementById('otp-box')?.classList.remove('hidden'); document.getElementById('qr-status-pill').innerHTML = '<span class="badge warn">需要异地登录 6 位验证码</span>'; break; }
        if (p.status === 'expired') { document.getElementById('qr-status-pill').innerHTML = '<span class="badge err">二维码已过期，请点击右上角「刷新」</span>'; break; }
      } catch (e) { if (ctrl.signal.aborted) break; }
      await new Promise((r) => setTimeout(r, 80));
    }
  } catch (err) {
    const body = document.getElementById('qr-body');
    if (body) body.innerHTML = `<div style="color:var(--danger);padding:20px 0;">${esc(err.message)}</div><button class="btn sm" onclick="openQrModal(${Boolean(reauth)})">重试</button>`;
  }
}

async function submitQrOtp(uid, btn) { await withBtnBusy(btn, '验证中...', async () => { const otp = document.getElementById('qr-otp').value.trim(); if (!otp) throw new Error('请输入 6 位验证码'); const res = await api('/weauth/verify-code', { method: 'POST', body: JSON.stringify({ uid, otp }) }); if (res.status === 'success') { closeModal(); showToast('验证成功，已登录', 'ok'); await loadDashboard(); } else showToast(`验证失败: ${res.status}`, 'error'); }); }
