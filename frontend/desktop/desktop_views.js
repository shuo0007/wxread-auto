function updateDesktopChrome(data) {
  const pill = document.getElementById('wrpa-pill');
  if (pill) {
    pill.className = `status-pill ${data.wrpa_ok ? 'ok' : 'err'}`;
    pill.innerHTML = `<span class="dot"></span><span>${data.wrpa_ok ? '签名引擎在线' : '引擎离线'}</span>`;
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
}

async function loadDesktopDashboard() {
  const [dash, stats] = await Promise.all([api('/dashboard'), api('/stats/overview').catch(() => null)]);
  state.dashboard = dash;
  state.stats = stats;
  state.dashFetchedAt = Date.now();
  renderDesktopDashboard();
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
      return `<div class="card" style="margin-bottom:12px;"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="margin:6px 0 10px;">排队等待中（上一本书完成后自动开刷） · 目标 ${t.target_minutes} 分钟</div><div style="margin-top:10px;text-align:right;"><button class="btn sm danger" onclick="stopTaskDesktop(${t.id},this)">取消排队</button></div></div>`;
    }
    const p = calcLiveTaskSec(t, d);
    pendingTotal += Math.max(0, p.live - p.settled);
    const pct = Math.min(100, Math.round((p.live / p.target) * 100));
    return `<div class="card" style="margin-bottom:12px;"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)} ${pct}%</span></div><div class="muted" style="margin:6px 0 10px;">已刷 ${fmtSec(p.live)}（已入账 ${fmtSec(p.settled)}） / 目标 ${t.target_minutes} 分钟 · 第${t.current_chapter_idx || 1}章</div><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><div style="margin-top:10px;text-align:right;"><button class="btn sm danger" onclick="stopTaskDesktop(${t.id},this)">停止阅读</button></div></div>`;
  }).join('') || '<div class="card muted" style="text-align:center;padding:28px;">当前暂无运行中的阅读任务，可前往「书架管理」选择书籍开启</div>';

  const todaySec = Number(d.today_seconds || 0) + pendingTotal;
  const goalSec = Math.max(300, Number(d.daily_goal_minutes || 60) * 60);
  const goalPct = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const s = state.stats || { daily: [], total_read_time: 0, read_days: 0, rank_text: '' };
  const maxBar = Math.max(60, ...(s.daily || []).map((x) => Number(x.seconds || 0)));
  const barsHtml = (s.daily || []).map((x) => {
    const h = Math.max(4, Math.round((Number(x.seconds || 0) / maxBar) * 106));
    return `<div class="chart-col" title="${esc(x.date)}: ${fmtSec(x.seconds)}"><div class="muted" style="font-size:11px;">${x.seconds ? Math.round(x.seconds / 60) + 'm' : '0'}</div><div class="chart-bar" style="height:${h}px;"></div><div class="muted" style="font-size:11px;">${esc(x.label)}</div></div>`;
  }).join('') || '<div class="muted">暂无7日统计数据</div>';

  const alertsHtml = (d.alert_tasks || []).map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    return `<div class="card" style="margin-bottom:12px;border-color:rgba(220,38,38,0.3);background:#fff9f9;"><div class="row"><strong>${esc(t.book_title)}</strong><span class="badge ${st.cls}">${esc(st.label)}</span></div><div class="muted" style="color:var(--danger);margin:6px 0 8px;">${esc(t.last_error)}</div><div style="text-align:right;"><button class="btn sm" onclick="startTaskDesktop(${t.id},this)">重新启动</button></div></div>`;
  }).join('');

  const logsHtml = (d.recent_logs || []).slice(0, 6).map((l) => {
    const st = getStatusMeta(l.status, l.status_label);
    return `<div class="row" style="padding:9px 0;border-bottom:1px solid var(--border);"><div><div style="font-weight:600;font-size:13px;">${esc(l.book_title || l.book_id)}</div><div class="muted" style="font-size:12px;">${fmtShortTime(l.started_at)}</div></div><div class="row" style="gap:10px;"><span style="font-weight:600;font-size:13px;">${fmtSec(l.actual_seconds)}</span><span class="badge ${st.cls}">${esc(st.label)}</span></div></div>`;
  }).join('') || '<div class="muted" style="padding:12px 0;">暂无执行记录</div>';

  document.getElementById('tab-dashboard').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card hero"><div class="muted">今日累计阅读 ${d.official_seconds != null ? '· 官方校准' : ''}</div><div class="kpi-val">${fmtSec(todaySec)}</div><div class="muted">完成每日目标 ${goalPct}%</div></div>
      <div class="kpi-card"><div class="muted">运行中任务</div><div class="kpi-val">${running.length} 个</div><div class="muted">全部计划共 ${d.tasks_count || 0} 个</div></div>
      <div class="kpi-card"><div class="muted">书架藏书量</div><div class="kpi-val">${d.books_count || 0} 本</div><div class="muted">支持分组与章节续读</div></div>
      <div class="kpi-card"><div class="muted">本周累计阅读</div><div class="kpi-val">${fmtMinutes(s.total_read_time)}</div><div class="muted">${esc(s.rank_text || `活跃 ${s.read_days || 0} 天`)}</div></div>
    </div>
    <div class="split-grid">
      <div class="col" style="gap:14px;">${alertsHtml}<div><h3 style="margin:0 0 10px;font-size:15px;">实时阅读监控</h3>${runHtml}</div></div>
      <div class="col" style="gap:14px;">
        <div class="card"><div class="row" style="margin-bottom:4px;"><strong>近 7 日阅读时长趋势</strong><span class="muted">${s.source === 'official' ? '官方接口统计' : '本地任务统计'}</span></div><div class="chart-bars">${barsHtml}</div></div>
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
  if (state.shelfSort === 'title') items = items.slice().sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'));

  const chips = groups.map((g, i) => `<button class="chip ${state.shelfArchive === g ? 'active' : ''}" onclick="setDesktopArchive(${i})">${esc(g)} (${counts[g]})</button>`).join('');
  const toolbar = `<div class="card"><div class="row" style="flex-wrap:wrap;gap:12px;"><div class="chips">${chips}</div><div class="row" style="gap:8px;"><select style="width:130px;" onchange="state.shelfSort=this.value;renderDesktopShelf()"><option value="recent" ${state.shelfSort==='recent'?'selected':''}>最近同步</option><option value="progress" ${state.shelfSort==='progress'?'selected':''}>阅读进度</option><option value="title" ${state.shelfSort==='title'?'selected':''}>书名排序</option></select><button class="btn sm sec" onclick="state.shelfView=state.shelfView==='grid'?'table':'grid';renderDesktopShelf()">${state.shelfView==='grid'?'列表视图':'网格视图'}</button></div></div></div>`;

  let body = '';
  if (!items.length) {
    body = `<div class="card muted" style="text-align:center;padding:42px;">${state.books.length ? '没有匹配筛选条件的书籍' : '书架暂无缓存书籍，请点击右上角「同步书架」'}</div>`;
  } else if (state.shelfView === 'grid') {
    body = `<div class="shelf-grid">${items.map((b) => {
      const pr = Math.min(100, Math.max(0, Number(b.progress || 0)));
      return `<div class="book-card" onclick="openDesktopTaskDrawer('${esc(b.book_id)}',true)"><div class="cover-lg"><div class="cover-fallback" style="background:${coverGrad(b.book_id)};">${esc((b.title || '书')[0])}</div><img src="${esc(b.cover_url)}" loading="lazy" onerror="this.style.display='none'" /></div><div style="font-weight:700;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(b.title)}</div><div class="muted" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(b.author || '未知作者')} · 已读${pr}%</div><div class="progress-track"><div class="progress-fill" style="width:${pr}%"></div></div><div class="row" style="gap:6px;margin-top:2px;"><button class="btn sm" style="flex:1;" onclick="event.stopPropagation();openDesktopTaskDrawer('${esc(b.book_id)}',true)">立即刷</button><button class="btn sm sec" style="flex:1;" onclick="event.stopPropagation();openDesktopTaskDrawer('${esc(b.book_id)}',false)">设定时</button></div></div>`;
    }).join('')}</div>`;
  } else {
    body = `<div class="card" style="padding:0;overflow:hidden;"><table class="data-table"><thead><tr><th>书籍</th><th>作者</th><th>格式</th><th>阅读进度</th><th>分组</th><th style="text-align:right;">操作</th></tr></thead><tbody>${items.map((b) => `<tr><td><strong>${esc(b.title)}</strong></td><td class="muted">${esc(b.author || '—')}</td><td class="muted">${esc((b.format_str || '').toUpperCase() || '—')}</td><td>${b.progress || 0}%</td><td class="muted">${esc((b.archives || []).join(' / ') || '未分组')}</td><td style="text-align:right;"><button class="btn sm" onclick="openDesktopTaskDrawer('${esc(b.book_id)}',true)">立即刷</button> <button class="btn sm sec" onclick="openDesktopTaskDrawer('${esc(b.book_id)}',false)">设定时</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  document.getElementById('tab-shelf').innerHTML = toolbar + body;
}

function setDesktopArchive(idx) { state.shelfArchive = (state.desktopGroups || ['全部'])[idx] || '全部'; renderDesktopShelf(); }

async function loadDesktopTasks() {
  const data = await api('/tasks');
  state.tasks = data.tasks || [];
  const head = `<div class="card row" style="margin-bottom:14px;"><div><strong>全部阅读计划（${state.tasks.length} 个）</strong><div class="muted">与手机端计划完全实时同步</div></div><div class="row" style="gap:8px;"><button class="btn sm sec" onclick="batchTasksDesktop(true,this)">全部启用</button><button class="btn sm sec" onclick="batchTasksDesktop(false,this)">全部停用</button><button class="btn sm" onclick="switchTab('shelf')">+ 选书新建</button></div></div>`;
  const rows = state.tasks.map((t) => {
    const st = getStatusMeta(t.status, t.status_label);
    const isActive = ['running', 'queued', 'stopping'].includes(t.status);
    return `<tr><td><strong>${esc(t.book_title)}</strong>${t.last_error ? `<div class="muted" style="color:var(--danger);font-size:11px;">${esc(t.last_error)}</div>` : ''}</td><td>${t.target_minutes} 分钟</td><td>${fmtCronLabel(t)}<div class="muted" style="font-size:11px;">浮动 ±${t.jitter_minutes} 分钟</div></td><td class="muted">${t.enabled ? fmtCountdown(t.next_run_at) : '已停用'}</td><td><span class="badge ${st.cls}">${esc(st.label)}</span></td><td><button class="btn sm sec" onclick="toggleTaskDesktop(${t.id},${t.enabled ? 0 : 1},this)">${t.enabled ? '已启用' : '已停用'}</button></td><td style="text-align:right;white-space:nowrap;"><button class="btn sm" onclick="${isActive ? `stopTaskDesktop(${t.id},this)` : `startTaskDesktop(${t.id},this)`}">${isActive ? '停止' : '立即刷'}</button> <button class="btn sm sec" onclick="openEditTaskDrawer(${t.id})">编辑</button> <button class="btn sm danger" onclick="deleteTaskDesktop(${t.id},this)">删除</button></td></tr>`;
  }).join('');
  const tbl = state.tasks.length
    ? `<div class="card" style="padding:0;overflow:hidden;"><table class="data-table"><thead><tr><th>书籍名称</th><th>目标时长</th><th>调度方式</th><th>下次运行</th><th>当前状态</th><th>启用状态</th><th style="text-align:right;">操作</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : `<div class="card muted" style="text-align:center;padding:38px;">暂无阅读计划，前往「书架管理」选择书籍创建</div>`;
  document.getElementById('tab-tasks').innerHTML = head + tbl;
}

async function loadDesktopLogs() {
  const q = state.logStatusFilter && state.logStatusFilter !== 'all' ? `&status=${encodeURIComponent(state.logStatusFilter)}` : '';
  const data = await api(`/logs?limit=100${q}`);
  state.logs = data.logs || [];
  const tabs = [['all', '全部'], ['running', '刷读中'], ['completed', '已完成'], ['failed', '执行失败'], ['stopped', '已停止'], ['interrupted', '已中断']].map(([k, lbl]) => `<button class="chip ${state.logStatusFilter === k ? 'active' : ''}" onclick="state.logStatusFilter='${k}';loadDesktopLogs()">${lbl}</button>`).join('');
  const rows = state.logs.map((l) => {
    const st = getStatusMeta(l.status, l.status_label);
    return `<tr><td><strong>${esc(l.book_title || l.book_id)}</strong></td><td class="muted">${fmtShortTime(l.started_at)}</td><td class="muted">${fmtShortTime(l.ended_at)}</td><td>${fmtSec(l.actual_seconds)}</td><td>${l.rounds || 0} 轮</td><td><span class="badge ${st.cls}">${esc(st.label)}</span></td><td class="muted">${esc(l.error_msg || '—')}</td></tr>`;
  }).join('');
  document.getElementById('tab-logs').innerHTML = `
    <div class="card row" style="margin-bottom:14px;"><div class="chips">${tabs}</div><div class="row" style="gap:8px;"><button class="btn sm sec" onclick="withBtnBusy(this,'导出中...',downloadLogsCsv)">导出 CSV</button><button class="btn sm danger" onclick="clearLogsDesktop(this)">清除历史记录</button></div></div>
    <div class="card" style="padding:0;overflow:hidden;">${state.logs.length ? `<table class="data-table"><thead><tr><th>书籍</th><th>开始时间</th><th>结束时间</th><th>有效时长</th><th>心跳轮次</th><th>状态</th><th>备注</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="muted" style="text-align:center;padding:38px;">暂无符合条件的执行记录</div>'}</div>`;
}

async function loadDesktopSettings() {
  const [cfg, dash] = await Promise.all([api('/settings'), api('/dashboard')]);
  state.settings = cfg;
  const acct = dash.account;
  const port = Number(window.location.port || 0);
  const mobileUrl = cfg.ports?.mobile && port === cfg.ports.desktop ? `${window.location.protocol}//${window.location.hostname}:${cfg.ports.mobile}/` : `${window.location.origin}/mobile`;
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
          <input id="set-goal" type="number" class="input" min="5" max="1440" value="${Number(cfg.daily_goal_minutes || 60)}" />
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
          <strong>双端互通访问入口</strong>
          <div class="muted">手机端与电脑端共享同一后台服务与数据库，任一端操作均实时同步：</div>
          <div class="muted">手机端地址：<a href="${esc(mobileUrl)}" target="_blank">${esc(mobileUrl)}</a></div>
          <div class="muted">电脑端地址：${esc(window.location.origin)}/</div>
        </div>
      </div>
    </div>`;
}
