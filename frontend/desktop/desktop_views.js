function updateDesktopChrome(data) {
  const pill = document.getElementById('wrpa-pill');
  if (pill) {
    pill.className = `status-pill ${data.wrpa_ok ? 'ok' : 'err'}`;
    pill.innerHTML = `<span class="dot"></span><span>${data.wrpa_ok ? '云端服务正常' : '服务重连中'}</span>`;
  }
  const goalBadge = document.getElementById('hdr-goal-badge');
  if (goalBadge) goalBadge.textContent = `今日目标 ${data.daily_goal_minutes || 60} 分钟`;
  const pwdWarn = document.getElementById('pwd-warn-banner');
  if (pwdWarn) pwdWarn.classList.toggle('hidden', !data.is_default_password);
  const mobileLink = document.getElementById('link-mobile-ui');
  if (mobileLink && data.ports?.mobile) {
    const port = Number(window.location.port || 0);
    mobileLink.href = port === data.ports.desktop ? `${window.location.protocol}//${window.location.hostname}:${data.ports.mobile}/` : '/mobile';
  }
  const sbAcct = document.getElementById('sb-acct-card');
  const acct = data.account;
  if (sbAcct) {
    sbAcct.innerHTML = acct
      ? `<div class="avatar-sm">${acct.avatar ? `<img src="${esc(acct.avatar)}" style="width:100%;height:100%;object-fit:cover;" onerror="this.remove()" />` : esc((acct.name || '读')[0])}</div><div style="min-width:0;"><div style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(acct.name)}</div><div class="muted" style="font-size:11px;">已绑定账号</div></div>`
      : `<div class="avatar-sm">未</div><div><div style="font-weight:700;font-size:13px;">未绑定账号</div><div class="muted" style="font-size:11px;">点击右上角扫码</div></div>`;
  }
  updateGuardMuteButton(data.guard || state.guard);
}

function updateSseBadge(live) {
  const el = document.getElementById('sse-pill');
  if (!el) return;
  el.className = `sse-pill ${live ? 'live' : ''}`;
  el.innerHTML = `<span class="dot"></span><span>${live ? '实时同步' : '自动刷新'}</span>`;
}

function updateGuardMuteButton(guard) {
  if (guard) state.guard = guard;
  const g = guard || state.guard || {};
  const btn = document.getElementById('btn-guard-mute');
  const lbl = document.getElementById('guard-mute-label');
  if (!btn || !lbl) return;
  const isYielding = Boolean(g.muted || g.phone_active);
  btn.classList.toggle('active', isYielding);
  if (g.muted) {
    lbl.textContent = g.mute_source === 'android_app' ? '手读暂停中' : '已暂停 · 点击恢复';
  } else if (g.phone_active) {
    const m = Math.max(1, Math.ceil(Number(g.cooldown_remaining_seconds || 0) / 60));
    lbl.textContent = `手读暂停 ${m}m`;
  } else {
    lbl.textContent = '暂停挂机';
  }
}

async function loadDesktopDashboard() {
  const [dash, stats, tasksRes, booksRes] = await Promise.all([
    api('/dashboard'),
    api('/stats/overview').catch(() => null),
    api('/tasks').catch(() => ({ tasks: state.tasks || [] })),
    state.books.length ? Promise.resolve({ books: state.books }) : api('/shelf/books').catch(() => ({ books: [] })),
  ]);
  state.dashboard = dash;
  state.guard = dash.guard || state.guard;
  state.stats = stats;
  state.tasks = tasksRes.tasks || state.tasks || [];
  if (booksRes?.books?.length) state.books = booksRes.books;
  state.dashFetchedAt = Date.now();
  renderDesktopDashboard();
}

function patchDesktopLiveTicks() {
  const d = state.dashboard;
  if (!d || state.tab !== 'dashboard') return;
  const running = d.running_tasks || [];
  let pendingTotal = 0;
  running.forEach((t) => {
    if (t.status === 'queued' || t.status === 'yielding') return;
    const p = calcLiveTaskSec(t, d);
    pendingTotal += Math.max(0, p.live - p.settled);
    const pct = Math.min(100, Math.round((p.live / p.target) * 100));
    const secEl = document.querySelector(`[data-live-task-sec="${t.id}"]`);
    const pctEl = document.querySelector(`[data-live-task-pct="${t.id}"]`);
    const barEl = document.querySelector(`[data-live-task-bar="${t.id}"]`);
    if (secEl) secEl.textContent = fmtSec(p.live);
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (barEl) barEl.style.width = `${pct}%`;
  });
  const todaySec = Number(d.today_seconds || 0) + pendingTotal;
  const goalSec = Math.max(300, Number(d.daily_goal_minutes || 60) * 60);
  const goalPct = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const todayEl = document.querySelector('[data-live-today]');
  const goalPctEl = document.querySelector('[data-live-goal-pct]');
  const outerRing = document.querySelector('[data-live-outer-ring]');
  if (todayEl) todayEl.textContent = fmtSec(todaySec);
  if (goalPctEl) goalPctEl.textContent = `${goalPct}%`;
  if (outerRing) outerRing.setAttribute('stroke-dashoffset', (226.2 * (1 - goalPct / 100)).toFixed(1));
}

function renderDesktopDashboard() {
  const d = state.dashboard;
  if (!d) return;
  updateDesktopChrome(d);
  const running = d.running_tasks || [];
  let pendingTotal = 0;
  const runHtml = running.map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    if (t.status === 'queued') {
      return `<div class="card" style="margin-bottom:12px;"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="margin:6px 0 10px;">排队等待中（上一本书完成后自动开刷） · 目标 ${t.target_minutes} 分钟</div><div style="text-align:right;"><button class="btn sm danger" onclick="stopTaskDesktop(${t.id},this)">取消排队</button></div></div>`;
    }
    if (t.status === 'yielding') {
      return `<div class="card" style="margin-bottom:12px;border-color:rgba(217,119,6,0.4);"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge warn">${esc(st.label)}</span></div><div class="muted" style="margin:6px 0 8px;">${esc(t.last_error || '检测到你正在手机看书或处于免打扰时段，挂机已自动暂停，稍后自动继续')}</div><div class="muted num" style="margin-bottom:8px;">已入账 ${fmtSec(t.elapsed_seconds)} · 进度 ${Number(t.progress_pct || 0).toFixed(1)}% · 速度 ${Number(t.words_per_hour || 4).toFixed(1)} 万字/小时</div><div class="row" style="justify-content:flex-end;gap:8px;"><button class="btn sm sec" onclick="resumeGuardDesktop(this)">恢复挂机</button><button class="btn sm danger" onclick="stopTaskDesktop(${t.id},this)">停止任务</button></div></div>`;
    }
    const p = calcLiveTaskSec(t, d);
    pendingTotal += Math.max(0, p.live - p.settled);
    const pct = Math.min(100, Math.round((p.live / p.target) * 100));
    return `<div class="card" style="margin-bottom:12px;"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)} <span class="num" data-live-task-pct="${t.id}">${pct}%</span></span></div><div class="muted num" style="margin:6px 0 10px;">已读 <span data-live-task-sec="${t.id}">${fmtSec(p.live)}</span>（已入账 ${fmtSec(p.settled)}） / 目标 ${t.target_minutes} 分钟 · 第${t.current_chapter_idx || 1}章 · 进度 ${Number(t.progress_pct || 0).toFixed(1)}% · ${Number(t.words_per_hour || 4).toFixed(1)} 万字/小时</div><div class="progress-track"><div class="progress-fill" data-live-task-bar="${t.id}" style="width:${pct}%"></div></div><div style="margin-top:10px;text-align:right;"><button class="btn sm danger" onclick="stopTaskDesktop(${t.id},this)">停止阅读</button></div></div>`;
  }).join('') || '<div class="card muted" style="text-align:center;padding:26px;">当前暂无进行中的阅读，可点击下方「一键续刷」或前往「我的书架」挑选书籍</div>';

  const runningIds = new Set(running.map((t) => String(t.book_id)));
  const idleTasks = (state.tasks || []).filter((t) => !['running', 'queued', 'stopping', 'yielding'].includes(t.status) && !runningIds.has(String(t.book_id))).slice(0, 3);
  const fallbackBooks = idleTasks.length ? [] : (state.books || []).filter((b) => !runningIds.has(String(b.book_id))).slice(0, 3);
  let quickResumeBody = '';
  if (idleTasks.length) {
    quickResumeBody = `<div class="quick-resume-grid">${idleTasks.map((t) => `
      <div class="quick-resume-card">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(t.book_title)}</div>
          <div class="muted num" style="font-size:11px;">${t.target_minutes}分钟 · ${Number(t.words_per_hour || 4).toFixed(1)}万字/时 · ${Number(t.progress_pct || 0).toFixed(0)}%</div>
        </div>
        <button class="btn sm" onclick="startTaskDesktop(${t.id},this)">继续刷</button>
      </div>`).join('')}</div>`;
  } else if (fallbackBooks.length) {
    quickResumeBody = `<div class="quick-resume-grid">${fallbackBooks.map((b) => `
      <div class="quick-resume-card">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(b.title)}</div>
          <div class="muted num" style="font-size:11px;">${esc(b.author || '书架书籍')} · ${Number(b.progress_pct || b.progress || 0).toFixed(0)}%</div>
        </div>
        <button class="btn sm" onclick="quickStartBookDesktop('${esc(b.book_id)}',this)">直接开刷</button>
      </div>`).join('')}</div>`;
  } else {
    quickResumeBody = '<div class="muted">全部计划已在运行，或前往「我的书架」同步并挑选书籍</div>';
  }
  const quickResumeHtml = `<div class="card"><div class="row" style="margin-bottom:10px;"><strong>一键续刷</strong><button class="btn sm ghost" onclick="switchTab('shelf')">去书架选书</button></div>${quickResumeBody}</div>`;

  const todaySec = Number(d.today_seconds || 0) + pendingTotal;
  const autoSec = Number(d.auto_today_seconds || 0) + pendingTotal;
  const manualSec = Number(d.manual_today_seconds || 0);
  const goalSec = Math.max(300, Number(d.daily_goal_minutes || 60) * 60);
  const goalPct = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const autoSharePct = todaySec > 0 ? Math.min(100, Math.round((autoSec / todaySec) * 100)) : 0;
  const outerOffset = (226.2 * (1 - goalPct / 100)).toFixed(1);
  const innerOffset = (163.4 * (1 - autoSharePct / 100)).toFixed(1);

  const g = d.guard || {};
  const isGuardYielding = Boolean(g.muted || g.phone_active || g.in_dnd);
  let guardMsg = '打开微信读书时自动暂停，退出后自动继续';
  if (g.muted) {
    guardMsg = g.mute_source === 'android_app'
      ? '检测到你正在使用微信读书，挂机已自动暂停'
      : '已手动暂停挂机，剩余阅读时长完整保留，可随时恢复';
  } else if (g.phone_active) {
    const rm = Math.max(1, Math.ceil(Number(g.cooldown_remaining_seconds || 0) / 60));
    guardMsg = `检测到手机正在阅读《${g.last_phone_book || '其他书籍'}》，约 ${rm} 分钟后自动恢复`;
  } else if (g.in_dnd) {
    guardMsg = `当前处于免打扰时段（${g.dnd_label || '免打扰'}），暂不自动启动挂机`;
  }
  const guardBanner = `
    <div class="guard-banner ${isGuardYielding ? 'yielding' : 'idle'}">
      <div class="row" style="gap:10px;justify-content:flex-start;">
        <span class="guard-dot"></span>
        <div>
          <div style="font-weight:700;font-size:13px;">手机阅读自动检测 · ${isGuardYielding ? '手读暂停中' : '正常'}</div>
          <div class="muted" style="font-size:12px;">${esc(guardMsg)}</div>
        </div>
      </div>
      <div class="row" style="gap:8px;">
        <button class="btn sm sec" onclick="probeGuardDesktop(this)">立即检测</button>
        ${g.muted ? '<button class="btn sm" onclick="resumeGuardDesktop(this)">恢复挂机</button>' : '<button class="btn sm warn" onclick="openPauseModalDesktop()">暂停挂机</button>'}
        <button class="btn sm ghost" onclick="switchTab('smart')">自动排程与免打扰</button>
      </div>
    </div>`;

  const s = state.stats || { daily: [], total_read_time: 0, read_days: 0, rank_text: '' };
  const maxBar = Math.max(60, ...(s.daily || []).map((x) => Number(x.seconds || 0)));
  const barsHtml = (s.daily || []).map((x) => {
    const h = Math.max(4, Math.round((Number(x.seconds || 0) / maxBar) * 106));
    return `<div class="chart-col" title="${esc(x.date)}: ${fmtSec(x.seconds)}"><div class="muted num" style="font-size:11px;">${x.seconds ? Math.round(x.seconds / 60) + 'm' : '0'}</div><div class="chart-bar" style="height:${h}px;"></div><div class="muted" style="font-size:11px;">${esc(x.label)}</div></div>`;
  }).join('') || '<div class="muted">暂无7日统计数据</div>';

  const alertsHtml = (d.alert_tasks || []).map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    return `<div class="card" style="margin-bottom:12px;border-color:rgba(220,38,38,0.35);"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="color:var(--danger);margin:6px 0 8px;">${esc(t.last_error)}</div><div style="text-align:right;"><button class="btn sm" onclick="startTaskDesktop(${t.id},this)">重新启动</button></div></div>`;
  }).join('');

  const slices = d.smart_plan_today || [];
  const nextSlice = slices.find((x) => x.status === 'pending');
  const sliceMiniHtml = slices.length
    ? `<div class="card"><div class="row" style="margin-bottom:6px;"><strong>今日自动排程（${slices.length} 个时段）</strong><button class="btn sm ghost" onclick="switchTab('smart')">查看 24h 时间轴</button></div><div class="muted num">${nextSlice ? `下一段：${fmtShortTime(nextSlice.planned_start_at).slice(11, 16)} 《${esc(nextSlice.book_title)}》 ${nextSlice.planned_minutes} 分钟` : '今日阅读时段已全部完成或跳过'}</div></div>`
    : '';

  const logsHtml = (d.recent_logs || []).slice(0, 6).map((l) => {
    const st = getStatusMeta(l.status, l.status_label);
    return `<div class="row" style="padding:9px 0;border-bottom:1px solid var(--border);"><div><div style="font-weight:600;font-size:13px;">${esc(l.book_title || l.book_id)}</div><div class="muted num" style="font-size:12px;">${fmtShortTime(l.started_at)}</div></div><div class="row" style="gap:10px;"><span class="num" style="font-weight:600;font-size:13px;">${fmtSec(l.actual_seconds)}</span><span class="badge ${st.cls}">${esc(st.label)}</span></div></div>`;
  }).join('') || '<div class="muted" style="padding:12px 0;">暂无执行记录</div>';

  document.getElementById('tab-dashboard').innerHTML = `
    ${guardBanner}
    <div class="kpi-grid">
      <div class="kpi-card hero">
        <div class="row">
          <div>
            <div class="muted">今日累计阅读 ${d.official_seconds != null ? '· 官方校准' : ''}</div>
            <div class="kpi-val num" data-live-today>${fmtSec(todaySec)}</div>
            <div class="muted num">云端挂机 ${fmtSec(autoSec)} · 手机手读 ${fmtSec(manualSec)}</div>
          </div>
          <div class="dual-ring-wrap">
            <svg class="dual-ring-svg" viewBox="0 0 88 88">
              <circle class="dual-ring-track" cx="44" cy="44" r="36" stroke-width="6"/>
              <circle class="dual-ring-outer" data-live-outer-ring cx="44" cy="44" r="36" stroke-width="6" stroke-dasharray="226.2" stroke-dashoffset="${outerOffset}"/>
              <circle class="dual-ring-track" cx="44" cy="44" r="26" stroke-width="5"/>
              <circle class="dual-ring-inner" cx="44" cy="44" r="26" stroke-width="5" stroke-dasharray="163.4" stroke-dashoffset="${innerOffset}"/>
            </svg>
            <div class="dual-ring-center">
              <span class="dual-ring-pct num" data-live-goal-pct>${goalPct}%</span>
              <span class="dual-ring-sub">目标</span>
            </div>
          </div>
        </div>
      </div>
      <div class="kpi-card"><div class="muted">进行中阅读</div><div class="kpi-val num">${running.length} 本</div><div class="muted">全部计划共 ${d.tasks_count || 0} 个</div></div>
      <div class="kpi-card"><div class="muted">书架藏书量</div><div class="kpi-val num">${d.books_count || 0} 本</div><div class="muted">支持字数测算与进度对齐</div></div>
      <div class="kpi-card"><div class="muted">本周累计阅读</div><div class="kpi-val num">${fmtMinutes(s.total_read_time)}</div><div class="muted">${esc(s.rank_text || `活跃 ${s.read_days || 0} 天`)}</div></div>
    </div>
    <div class="split-grid">
      <div class="col" style="gap:14px;">${alertsHtml}${quickResumeHtml}${sliceMiniHtml}<div><h3 style="margin:0 0 10px;font-size:15px;">正在进行的阅读</h3>${runHtml}</div></div>
      <div class="col" style="gap:14px;">
        <div class="card"><div class="row" style="margin-bottom:4px;"><strong>近 7 日阅读趋势</strong><span class="muted">${s.source === 'official' ? '官方接口统计' : '本地任务统计'}</span></div><div class="chart-bars">${barsHtml}</div></div>
        <div class="card"><div class="row" style="margin-bottom:6px;"><strong>最近执行记录</strong><div class="row" style="gap:6px;"><button class="btn sm ghost" style="color:var(--danger);" onclick="clearLogsDesktop(this)">清除记录</button><button class="btn sm ghost" onclick="switchTab('logs')">查看全部</button></div></div>${logsHtml}</div>
      </div>
    </div>`;
}

async function loadDesktopShelf() {
  const data = await api('/shelf/books');
  state.books = data.books || [];
  renderDesktopShelf();
}

function renderDesktopShelf() {
  const counts = { 全部: state.books.length };
  state.books.forEach((b) => (b.archives || []).forEach((g) => { if (g) counts[g] = (counts[g] || 0) + 1; }));
  const groups = Object.keys(counts);
  state.desktopGroups = groups;
  if (!groups.includes(state.shelfArchive)) state.shelfArchive = '全部';
  const q = state.shelfQuery.trim().toLowerCase();
  let items = state.books.filter((b) => (!q || (b.title || '').toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q)) && (state.shelfArchive === '全部' || (b.archives || []).includes(state.shelfArchive)));
  if (state.shelfSort === 'progress') items = items.slice().sort((a, b) => (b.progress || 0) - (a.progress || 0));
  if (state.shelfSort === 'words') items = items.slice().sort((a, b) => (b.total_words || 0) - (a.total_words || 0));
  if (state.shelfSort === 'title') items = items.slice().sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'));

  const chips = groups.map((g, i) => `<button class="chip ${state.shelfArchive === g ? 'active' : ''}" onclick="setDesktopArchive(${i})">${esc(g)} (${counts[g]})</button>`).join('');
  const toolbar = `<div class="card"><div class="row" style="flex-wrap:wrap;gap:12px;"><div class="chips">${chips}</div><div class="row" style="gap:8px;"><select style="width:136px;" onchange="state.shelfSort=this.value;renderDesktopShelf()"><option value="recent" ${state.shelfSort==='recent'?'selected':''}>最近同步</option><option value="progress" ${state.shelfSort==='progress'?'selected':''}>阅读进度</option><option value="words" ${state.shelfSort==='words'?'selected':''}>全书字数</option><option value="title" ${state.shelfSort==='title'?'selected':''}>书名排序</option></select><button class="btn sm sec" onclick="state.shelfView=state.shelfView==='grid'?'table':'grid';renderDesktopShelf()">${state.shelfView==='grid'?'列表视图':'网格视图'}</button></div></div></div>`;

  let body = '';
  if (!items.length) {
    body = `<div class="card muted" style="text-align:center;padding:42px;">${state.books.length ? '没有匹配筛选条件的书籍' : '书架暂无缓存书籍，请点击右上角「同步书架」'}</div>`;
  } else if (state.shelfView === 'grid') {
    body = `<div class="shelf-grid">${items.map((b) => {
      const pr = Math.min(100, Math.max(0, Number(b.progress_pct || b.progress || 0)));
      const wordsTxt = b.total_words ? fmtWords(b.total_words) : '未测字数';
      return `<div class="book-card" onclick="openDesktopTaskDrawer('${esc(b.book_id)}',true)"><div class="cover-lg"><div class="cover-fallback" style="background:${coverGrad(b.book_id)};">${esc((b.title || '书')[0])}</div><img src="${esc(b.cover_url)}" loading="lazy" onerror="this.style.display='none'" /></div><div style="font-weight:700;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(b.title)}</div><div class="muted num" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(b.author || '未知作者')} · ${wordsTxt} · ${pr.toFixed(0)}%</div><div class="progress-track"><div class="progress-fill" style="width:${pr}%"></div></div><div class="row" style="gap:6px;margin-top:2px;"><button class="btn sm" style="flex:1;" onclick="event.stopPropagation();quickStartBookDesktop('${esc(b.book_id)}',this)">直接开刷</button><button class="btn sm sec" onclick="event.stopPropagation();openDesktopTaskDrawer('${esc(b.book_id)}',true)">精细配置</button></div></div>`;
    }).join('')}</div>`;
  } else {
    body = `<div class="card" style="padding:0;overflow:hidden;margin-top:14px;"><table class="data-table"><thead><tr><th>书籍</th><th>作者</th><th>全书字数</th><th>阅读进度</th><th>分组</th><th style="text-align:right;">操作</th></tr></thead><tbody>${items.map((b) => `<tr><td><strong>${esc(b.title)}</strong></td><td class="muted">${esc(b.author || '—')}</td><td class="num">${fmtWords(b.total_words)}</td><td class="num">${Number(b.progress_pct || b.progress || 0).toFixed(1)}%</td><td class="muted">${esc((b.archives || []).join(' / ') || '未分组')}</td><td style="text-align:right;white-space:nowrap;"><button class="btn sm" onclick="quickStartBookDesktop('${esc(b.book_id)}',this)">直接开刷</button> <button class="btn sm sec" onclick="openDesktopTaskDrawer('${esc(b.book_id)}',true)">精细配置</button> <button class="btn sm ghost" onclick="analyzeBookDesktop('${esc(b.book_id)}',this)">测字数</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  document.getElementById('tab-shelf').innerHTML = toolbar + body;
}

function setDesktopArchive(idx) { state.shelfArchive = (state.desktopGroups || ['全部'])[idx] || '全部'; renderDesktopShelf(); }

async function loadDesktopSmartPlan() {
  const data = await api('/smart-plan');
  state.smartPlan = data;
  state.guard = data.guard || state.guard;
  updateGuardMuteButton(state.guard);
  renderDesktopSmartPlan();
}

function renderDesktopSmartPlan() {
  const sp = state.smartPlan;
  if (!sp) return;
  const g = sp.guard || state.guard || {};
  const preview = sp.preview || {};
  const presets = sp.presets || {};
  const slices = (sp.today_slices && sp.today_slices.length) ? sp.today_slices : (preview.slices || []);
  const etas = preview.book_etas || [];

  const presetCards = ['idle_mix', 'sleep_only', 'always_yield'].map((k) => {
    const p = presets[k] || { name: k, desc: '' };
    return `<button type="button" class="preset-card ${sp.smart_preset === k ? 'active' : ''}" onclick="applySmartPresetDesktop('${k}',this)"><div class="preset-title">${esc(p.name)}</div><div class="preset-desc">${esc(p.desc)}</div></button>`;
  }).join('');

  const strategySeg = [['deadline', '按截止天数冲刺'], ['weighted', '按书籍权重比例'], ['sequential', '按优先级逐本刷完']].map(([k, lbl]) =>
    `<button type="button" class="${sp.smart_strategy === k ? 'active' : ''}" onclick="setSmartStrategyDesktop('${k}')">${lbl}</button>`
  ).join('');

  const dndSlots = g.guard_dnd_slots || [];
  const dndRows = dndSlots.map((sl, i) => `
    <div class="slot-row" data-dnd-idx="${i}">
      <input class="input" data-dnd-field="label" value="${esc(sl.label || '')}" placeholder="标签" />
      <input class="input num" type="time" data-dnd-field="start" value="${esc(sl.start || '19:00')}" />
      <input class="input num" type="time" data-dnd-field="end" value="${esc(sl.end || '23:59')}" />
      <input type="checkbox" class="switch-input" data-dnd-field="enabled" ${sl.enabled !== false ? 'checked' : ''} />
      <button type="button" class="btn sm danger" onclick="removeDndSlotDesktop(${i})">删</button>
    </div>`).join('') || '<div class="muted">暂无固定免打扰时段（全天依赖手机实时检测）</div>';

  const sliceRows = slices.map((sl) => {
    const st = getStatusMeta(sl.status || 'pending', sl.status_label);
    const startStr = sl.planned_start_at ? fmtShortTime(sl.planned_start_at).slice(11, 16) : '—';
    const canSkip = sl.id && sl.status === 'pending';
    return `<tr><td class="num"><strong>${startStr}</strong></td><td>${esc(sl.book_title)}</td><td class="muted">${esc(sl.slot_label || '阅读时段')}</td><td class="num">${sl.planned_minutes} 分钟</td><td class="num">${fmtWords(sl.planned_words)}</td><td><span class="badge ${st.cls}">${esc(st.label)}</span></td><td style="text-align:right;">${canSkip ? `<button class="btn sm sec" onclick="skipSliceDesktop(${sl.id},this)">跳过</button>` : '<span class="muted">—</span>'}</td></tr>`;
  }).join('');

  const etaRows = etas.map((b) => `
    <tr>
      <td><strong>${esc(b.book_title)}</strong></td>
      <td class="num">${fmtWords(b.total_words)}</td>
      <td class="num">${Number(b.progress_pct || 0).toFixed(1)}%</td>
      <td class="num">${Number(b.words_per_hour || 4).toFixed(1)} 万字/时</td>
      <td class="num">${b.today_allocated_minutes || 0} 分钟</td>
      <td class="num">${fmtEta(b.remaining_hours, b.remaining_days, b.eta_date)}</td>
    </tr>`).join('');

  document.getElementById('tab-smart').innerHTML = `
    <div class="col" style="gap:16px;">
      <div class="card">
        <div class="row" style="margin-bottom:12px;flex-wrap:wrap;">
          <div>
            <strong style="font-size:16px;">多书自动排程与免打扰中心</strong>
            <div class="muted">自动将你的空闲时间拆分为 20~45 分钟自然阅读时段分配给计划池中的书籍，不与手机手读重叠</div>
          </div>
          <div class="row" style="gap:10px;">
            <label class="row" style="gap:6px;cursor:pointer;font-weight:600;font-size:13px;"><input id="sp-enabled" type="checkbox" class="switch-input" ${sp.smart_plan_enabled ? 'checked' : ''} /> 启用每日自动排程</label>
            <button class="btn sm sec" onclick="rebuildSmartPlanDesktop(this)">立即重算排程</button>
            <button class="btn sm" onclick="saveSmartPlanDesktop(this)">保存配置并生效</button>
          </div>
        </div>
        <div class="preset-grid" style="margin-bottom:14px;">${presetCards}</div>
        <div class="card" style="background:var(--surface-soft);box-shadow:none;">
          <div class="row" style="margin-bottom:4px;">
            <strong>24 小时阅读与免打扰时间轴</strong>
            <span class="muted num">今日目标 ${preview.budget_minutes || sp.smart_daily_budget_minutes} 分 · 已读 ${preview.already_today_minutes || 0} 分 · 已安排 ${preview.allocated_minutes || 0} 分</span>
          </div>
          ${preview.capacity_warning ? `<div class="muted" style="color:var(--warn);margin-bottom:6px;">${esc(preview.capacity_warning)}</div>` : ''}
          ${renderGantt24hHtml(sp.smart_slots, dndSlots, slices)}
        </div>
      </div>

      <div class="split-grid">
        <div class="card col" style="gap:12px;">
          <strong>分配策略与每日配额</strong>
          <input id="sp-strategy" type="hidden" value="${esc(sp.smart_strategy || 'deadline')}" />
          <div class="seg">${strategySeg}</div>
          <div class="form-grid-2">
            <div><label class="muted">每日总阅读目标（分钟）</label><input id="sp-budget" type="number" class="input num" min="15" max="1080" value="${Number(sp.smart_daily_budget_minutes || 120)}" /></div>
            <div><label class="muted">每日安全上限（0=不限）</label><input id="sp-hardcap" type="number" class="input num" min="0" max="1440" value="${Number(sp.smart_daily_hard_cap_minutes || 360)}" /></div>
            <div><label class="muted">单段最短时长（分钟）</label><input id="sp-smin" type="number" class="input num" min="10" max="120" value="${Number(sp.smart_slice_min_minutes || 20)}" /></div>
            <div><label class="muted">单段最长时长（分钟）</label><input id="sp-smax" type="number" class="input num" min="15" max="180" value="${Number(sp.smart_slice_max_minutes || 45)}" /></div>
          </div>
          <label class="switch-row" style="cursor:pointer;">
            <div><div style="font-weight:600;font-size:13px;">手机手读时长计入今日总目标</div><div class="muted" style="font-size:12px;">开启后，你在手机上看书的时间会自动抵扣今日待刷时长，节奏更自然</div></div>
            <input id="sp-count-manual" type="checkbox" class="switch-input" ${sp.count_manual_reading_toward_goal !== false ? 'checked' : ''} />
          </label>
        </div>

        <div class="card col" style="gap:11px;">
          <div class="row">
            <strong>手机阅读自动检测 & 免打扰时段</strong>
            <button class="btn sm sec" onclick="probeGuardDesktop(this)">立即检测</button>
          </div>
          <div class="form-grid-2">
            <label class="switch-row" style="cursor:pointer;"><span style="font-size:13px;font-weight:600;">自动检测手机阅读并暂停</span><input id="gd-enabled" type="checkbox" class="switch-input" ${g.guard_enabled !== false ? 'checked' : ''} /></label>
            <label class="switch-row" style="cursor:pointer;"><span style="font-size:13px;font-weight:600;">看完后自动恢复挂机</span><input id="gd-autoresume" type="checkbox" class="switch-input" ${g.guard_auto_resume !== false ? 'checked' : ''} /></label>
          </div>
          <div><label class="muted">手机停止阅读后的静默等待（分钟，推荐 10）</label><input id="gd-cooldown" type="number" class="input num" min="2" max="60" value="${Number(g.guard_cooldown_minutes || 10)}" /></div>
          <div class="row"><span class="muted">免打扰时段（该时段内不自动启动挂机）</span><button type="button" class="btn sm ghost" onclick="addDndSlotDesktop()">+ 添加时段</button></div>
          <div id="gd-dnd-list" class="col" style="gap:8px;">${dndRows}</div>
          <div style="text-align:right;"><button class="btn sm" onclick="saveGuardDesktop(this)">保存检测配置</button></div>
        </div>
      </div>

      <div class="card" style="padding:0;overflow:hidden;">
        <div class="row" style="padding:14px 16px;border-bottom:1px solid var(--border);"><strong>今日阅读时段清单</strong><span class="muted">在「阅读计划」编辑勾选「纳入自动排程」即可加入</span></div>
        ${slices.length ? `<table class="data-table"><thead><tr><th>计划开始</th><th>书籍</th><th>所属窗口</th><th>时长</th><th>预计推进字数</th><th>状态</th><th style="text-align:right;">操作</th></tr></thead><tbody>${sliceRows}</tbody></table>` : '<div class="muted" style="text-align:center;padding:28px;">当前暂无今日阅读时段（请先将书籍计划勾选「纳入自动排程」并点击「保存配置并生效」）</div>'}
      </div>

      <div class="card" style="padding:0;overflow:hidden;">
        <div class="row" style="padding:14px 16px;border-bottom:1px solid var(--border);"><strong>自动排程池内书籍预计读完时间 (ETA)</strong><button class="btn sm ghost" onclick="switchTab('tasks')">去管理阅读计划</button></div>
        ${etas.length ? `<table class="data-table"><thead><tr><th>书籍</th><th>全书字数</th><th>当前进度</th><th>设定速度</th><th>今日分配</th><th>预计读完</th></tr></thead><tbody>${etaRows}</tbody></table>` : '<div class="muted" style="text-align:center;padding:24px;">尚未有书籍加入自动排程池</div>'}
      </div>
    </div>`;
}

async function loadDesktopTasks() {
  const data = await api('/tasks');
  state.tasks = data.tasks || [];
  const head = `<div class="card row" style="margin-bottom:14px;"><div><strong>全部阅读计划（${state.tasks.length} 个）</strong><div class="muted">支持按万字/小时控速、目标天数反推与加入自动排程池</div></div><div class="row" style="gap:8px;"><button class="btn sm sec" onclick="batchTasksDesktop(true,this)">全部启用</button><button class="btn sm sec" onclick="batchTasksDesktop(false,this)">全部停用</button><button class="btn sm" onclick="switchTab('shelf')">+ 选书新建</button></div></div>`;
  const rows = state.tasks.map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    const isActive = ['running', 'queued', 'stopping', 'yielding'].includes(t.status);
    const smartBadge = t.in_smart_plan ? `<span class="badge run" style="margin-left:6px;">自动排程</span>` : '';
    return `<tr><td><strong>${esc(t.book_title)}</strong>${smartBadge}<div class="muted num" style="font-size:11px;">进度 ${Number(t.progress_pct || 0).toFixed(1)}% · ${fmtWords(t.total_words)} · ${fmtEta(t.eta_hours, t.eta_days, t.eta_date)}</div>${t.last_error ? `<div class="muted" style="color:var(--danger);font-size:11px;">${esc(t.last_error)}</div>` : ''}</td><td class="num">${t.target_minutes} 分钟<div class="muted" style="font-size:11px;">${Number(t.words_per_hour || 4).toFixed(1)} 万字/时</div></td><td>${fmtCronLabel(t)}<div class="muted" style="font-size:11px;">浮动 ±${t.jitter_minutes} 分钟</div></td><td class="muted">${t.enabled ? fmtCountdown(t.next_run_at) : '已停用'}</td><td><span class="badge ${st.cls}">${esc(st.label)}</span></td><td><button class="btn sm sec" onclick="toggleTaskDesktop(${t.id},${t.enabled ? 0 : 1},this)">${t.enabled ? '已启用' : '已停用'}</button></td><td style="text-align:right;white-space:nowrap;"><button class="btn sm" onclick="${isActive ? `stopTaskDesktop(${t.id},this)` : `startTaskDesktop(${t.id},this)`}">${isActive ? '停止' : '立即刷'}</button> <button class="btn sm sec" onclick="openEditTaskDrawer(${t.id})">编辑</button> <button class="btn sm danger" onclick="deleteTaskDesktop(${t.id},this)">删除</button></td></tr>`;
  }).join('');
  const tbl = state.tasks.length
    ? `<div class="card" style="padding:0;overflow:hidden;"><table class="data-table"><thead><tr><th>书籍与进度 ETA</th><th>时长 / 速度</th><th>调度方式</th><th>下次运行</th><th>当前状态</th><th>启用状态</th><th style="text-align:right;">操作</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : `<div class="card muted" style="text-align:center;padding:38px;">暂无阅读计划，前往「我的书架」选择书籍创建</div>`;
  document.getElementById('tab-tasks').innerHTML = head + tbl;
}

async function loadDesktopLogs() {
  const q = state.logStatusFilter && state.logStatusFilter !== 'all' ? `&status=${encodeURIComponent(state.logStatusFilter)}` : '';
  const data = await api(`/logs?limit=100${q}`);
  state.logs = data.logs || [];
  const tabs = [['all', '全部'], ['running', '刷读中'], ['completed', '已完成'], ['failed', '执行失败'], ['stopped', '已停止'], ['interrupted', '已中断']].map(([k, lbl]) => `<button class="chip ${state.logStatusFilter === k ? 'active' : ''}" onclick="state.logStatusFilter='${k}';loadDesktopLogs()">${lbl}</button>`).join('');
  const rows = state.logs.map((l) => {
    const st = getStatusMeta(l.status, l.status_label);
    return `<tr><td><strong>${esc(l.book_title || l.book_id)}</strong></td><td class="muted num">${fmtShortTime(l.started_at)}</td><td class="muted num">${fmtShortTime(l.ended_at)}</td><td class="num">${fmtSec(l.actual_seconds)}</td><td class="num">${l.rounds || 0} 轮</td><td><span class="badge ${st.cls}">${esc(st.label)}</span></td><td class="muted">${esc(l.error_msg || '—')}</td></tr>`;
  }).join('');
  document.getElementById('tab-logs').innerHTML = `
    <div class="card row" style="margin-bottom:14px;"><div class="chips">${tabs}</div><div class="row" style="gap:8px;"><button class="btn sm sec" onclick="withBtnBusy(this,'导出中...',downloadLogsCsv)">导出 CSV</button><button class="btn sm danger" onclick="clearLogsDesktop(this)">清除历史记录</button></div></div>
    <div class="card" style="padding:0;overflow:hidden;">${state.logs.length ? `<table class="data-table"><thead><tr><th>书籍</th><th>开始时间</th><th>结束时间</th><th>有效时长</th><th>心跳轮次</th><th>状态</th><th>备注</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="muted" style="text-align:center;padding:38px;">暂无符合条件的执行记录</div>'}</div>`;
}

async function loadDesktopSettings() {
  const [cfg, dash, tel] = await Promise.all([api('/settings'), api('/dashboard'), api('/system/telemetry').catch(() => null)]);
  state.settings = cfg;
  state.telemetry = tel;
  const acct = dash.account;
  const port = Number(window.location.port || 0);
  const mobileUrl = cfg.ports?.mobile && port === cfg.ports.desktop ? `${window.location.protocol}//${window.location.hostname}:${cfg.ports.mobile}/` : `${window.location.origin}/mobile`;

  const t = tel || {};
  const telemHtml = `
    <details class="diag-details">
      <summary>运行诊断（高级）</summary>
      <div class="diag-body col" style="gap:12px;">
        <div class="row"><span class="muted">云端引擎性能与数据库快照</span><button class="btn sm sec" onclick="withBtnBusy(this,'备份中...',downloadDbBackup)">一键导出数据备份</button></div>
        <div class="telem-grid num">
          <div class="telem-item"><div class="muted" style="font-size:11px;">签名耗时 P95</div><div class="telem-val">${Number(t.wrpa?.p95_ms || 0).toFixed(1)} ms</div></div>
          <div class="telem-item"><div class="muted" style="font-size:11px;">微信读书 RTT P95</div><div class="telem-val">${Number(t.weread_rtt?.p95_ms || 0).toFixed(0)} ms</div></div>
          <div class="telem-item"><div class="muted" style="font-size:11px;">存储延迟 P95</div><div class="telem-val">${Number(t.db?.p95_ms || 0).toFixed(2)} ms</div></div>
          <div class="telem-item"><div class="muted" style="font-size:11px;">章节缓存命中</div><div class="telem-val">${Number(t.chapter_cache?.hit_rate_pct || 0).toFixed(1)}%</div></div>
          <div class="telem-item"><div class="muted" style="font-size:11px;">实时订阅连接</div><div class="telem-val">${t.sse_subscribers || 0} 个</div></div>
          <div class="telem-item"><div class="muted" style="font-size:11px;">服务运行时长</div><div class="telem-val">${fmtSec(t.uptime_sec || 0)}</div></div>
        </div>
      </div>
    </details>`;

  document.getElementById('tab-settings').innerHTML = `
    <div class="split-grid">
      <div class="col" style="gap:16px;">
        <div class="card col">
          <strong>当前微信读书账号</strong>
          ${acct ? `<div class="row" style="margin-top:4px;"><div class="row" style="gap:12px;"><div class="avatar-sm" style="width:48px;height:48px;">${acct.avatar ? `<img src="${esc(acct.avatar)}" style="width:100%;height:100%;object-fit:cover;" onerror="this.remove()" />` : esc((acct.name || '读')[0])}</div><div><div style="font-weight:700;font-size:15px;">${esc(acct.name)}</div><div class="muted">后台已启用每 6 小时自动续期</div></div></div><div class="row" style="gap:8px;"><button class="btn sm sec" onclick="openDesktopQrModal(true)">扫码重登</button><button class="btn sm danger" onclick="logoutAccountDesktop(this)">解绑</button></div></div>` : `<div class="row"><span class="muted">尚未绑定账号</span><button class="btn sm" onclick="openDesktopQrModal(false)">扫码登录</button></div>`}
        </div>
        <div class="card col">
          <strong>官方 Skill API Key（自动获取）</strong>
          <div class="row" style="gap:8px;"><input id="set-apikey" class="input" value="${esc(cfg.weread_api_key || '')}" placeholder="wrk-... 用于同步官方精确阅读总时长" /><button class="btn sm sec" style="white-space:nowrap;" onclick="autoApiKeyDesktop(this)">自动获取</button></div>
          <strong>每日阅读目标（分钟）</strong>
          <input id="set-goal" type="number" class="input num" min="5" max="1440" value="${Number(cfg.daily_goal_minutes || 60)}" />
          <strong>消息推送通道</strong>
          <select id="set-ch"><option value="">关闭通知</option><option value="bark" ${cfg.push_channel==='bark'?'selected':''}>Bark</option><option value="pushplus" ${cfg.push_channel==='pushplus'?'selected':''}>PushPlus</option><option value="serverchan" ${cfg.push_channel==='serverchan'?'selected':''}>Server酱</option><option value="telegram" ${cfg.push_channel==='telegram'?'selected':''}>Telegram (bot_token|chat_id)</option><option value="webhook" ${cfg.push_channel==='webhook'?'selected':''}>自定义 Webhook</option></select>
          <input id="set-target" class="input" value="${esc(cfg.push_target || '')}" placeholder="推送 Token / Webhook URL / token|chat_id" />
          <div class="row" style="gap:8px;margin-top:4px;"><button class="btn" style="flex:1;" onclick="saveSettingsDesktop(this)">保存设置</button><button class="btn sec" onclick="testPushDesktop(this)">发送测试</button></div>
        </div>
      </div>
      <div class="col" style="gap:16px;">
        <div class="card col">
          <strong>控制台安全密码</strong>
          <div class="muted">修改工作台管理密码（留空则保持不变）</div>
          <input id="set-pwd" type="password" class="input" placeholder="输入新管理密码" />
          <div class="row" style="gap:8px;"><button class="btn" onclick="saveSettingsDesktop(this)">更新密码</button><button class="btn danger" onclick="logoutPanelDesktop()">退出后台登录</button></div>
        </div>
        <div class="card col">
          <strong>多端互通访问入口</strong>
          <div class="muted">桌面端、手机网页端与 Android 客户端实时共享全部进度和排程：</div>
          <div class="muted">手机网页端：<a href="${esc(mobileUrl)}" target="_blank">${esc(mobileUrl)}</a></div>
          <div class="muted">电脑桌面端：${esc(window.location.origin)}/desktop</div>
        </div>
        ${telemHtml}
      </div>
    </div>`;
}
