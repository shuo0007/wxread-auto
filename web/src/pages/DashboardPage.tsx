import { memo, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Broadcast,
  CheckCircle,
  Play,
  QrCode,
  Shuffle,
  Stop,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import type { BookItem, DashboardData, ProgressBookItem, StatsOverview, TaskItem } from '../types/api';
import { api } from '../lib/api';
import {
  calcLiveTaskSec,
  coverColor,
  fmtDurationHours,
  fmtMinutes,
  fmtSec,
  fmtSecHours,
  fmtShortTime,
  fmtWords,
  isTaskActive,
} from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import { DualRingGauge } from '../components/DualRingGauge';
import { StatusBadge } from '../components/StatusBadge';
import { WeeklyBars } from '../components/WeeklyBars';
import { DashboardSkeleton } from '../components/Skeletons';
import type { NavTab } from '../components/CommandPalette';

const RANDOM_HOUR_PRESETS = [2, 4, 6, 8] as const;

const LiveMetricBlock = memo(function LiveMetricBlock({
  dashboard,
  fetchedAt,
  stats,
}: {
  dashboard: DashboardData;
  fetchedAt: number;
  stats?: StatsOverview;
}) {
  const hasRunning = dashboard.running_tasks.some((t) => t.status === 'running');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!hasRunning) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasRunning]);

  let pending = 0;
  for (const t of dashboard.running_tasks) {
    if (t.status === 'running') {
      const p = calcLiveTaskSec(t, dashboard, fetchedAt, nowMs);
      pending += Math.max(0, p.live - p.settled);
    }
  }

  const todaySec = Number(dashboard.today_seconds || 0) + pending;
  const autoSec = Number(dashboard.auto_today_seconds || 0) + pending;
  const manualSec = Number(dashboard.manual_today_seconds || 0);
  const goalSec = Math.max(300, Number(dashboard.daily_goal_minutes || 60) * 60);
  const goalPct = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const autoShare = todaySec > 0 ? Math.min(100, Math.round((autoSec / todaySec) * 100)) : 0;

  return (
    <section className="surface p-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
            <span>今日累计阅读 · 目标 {fmtDurationHours(dashboard.daily_goal_minutes)}</span>
            {dashboard.official_seconds != null && (
              <span
                className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                官方校准
              </span>
            )}
          </div>
          <div
            className="font-mono-num mt-1.5 text-[30px] leading-none font-semibold tracking-tight sm:text-[34px]"
            style={{ color: 'var(--ink-primary)' }}
          >
            {fmtSec(todaySec)}
          </div>
          <div className="font-mono-num mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
            <span>云端挂机 {fmtSec(autoSec)}</span>
            <span>手机手读 {fmtSec(manualSec)}</span>
          </div>
        </div>
        <DualRingGauge outerPct={goalPct} innerPct={autoShare} />
      </div>

      <div className="hairline-t mt-4 grid grid-cols-3 gap-3 pt-3.5">
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
            进行中
          </div>
          <div className="font-mono-num mt-0.5 text-[15px] font-semibold">{dashboard.running_tasks.length} 本</div>
        </div>
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
            书架藏书
          </div>
          <div className="font-mono-num mt-0.5 text-[15px] font-semibold">{dashboard.books_count} 本</div>
        </div>
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
            本周累计
          </div>
          <div className="font-mono-num mt-0.5 text-[15px] font-semibold">
            {stats ? fmtMinutes(stats.total_read_time) : '-'}
          </div>
        </div>
      </div>
    </section>
  );
});

const ProgressBookRow = memo(function ProgressBookRow({
  item,
  liveTask,
  dashboard,
  fetchedAt,
  onStart,
  onStop,
  onOpenDetail,
  onToggleFinish,
}: {
  item: ProgressBookItem;
  liveTask?: TaskItem;
  dashboard: DashboardData;
  fetchedAt: number;
  onStart: (taskId: number) => void;
  onStop: (taskId: number) => void;
  onOpenDetail: (bookId: string) => void;
  onToggleFinish: (item: ProgressBookItem) => void;
}) {
  const isRunning = item.status === 'running';
  const [nowMs, setNowMs] = useState(() => Date.now());
  const holdTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isRunning]);

  const live = liveTask ? calcLiveTaskSec(liveTask, dashboard, fetchedAt, nowMs).live : item.elapsed_seconds;
  const pct = item.is_finished ? 100 : Math.max(0, Math.min(100, Number(item.progress_pct || 0)));
  const active = isTaskActive(item.status);

  const subLine = isRunning
    ? `已读 ${fmtSec(live)} / ${fmtDurationHours(item.target_minutes)} · ${pct.toFixed(1)}%`
    : item.status === 'yielding'
      ? item.last_error || '手机在读暂停中，冷却后自动继续'
      : item.is_finished
        ? `已读完 · ${fmtWords(item.total_words)}`
        : `${pct.toFixed(1)}%${item.current_chapter_idx > 0 ? ` · 第${item.current_chapter_idx}章` : ''}${item.eta_hours > 0 ? ` · 约剩 ${item.eta_hours.toFixed(1)}h` : ` · ${fmtDurationHours(item.target_minutes)}`}`;

  const startHold = () => {
    longPressed.current = false;
    holdTimer.current = window.setTimeout(() => {
      longPressed.current = true;
      onToggleFinish(item);
    }, 550);
  };

  const clearHold = () => {
    if (holdTimer.current !== null) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  return (
    <div
      onPointerDown={startHold}
      onPointerUp={clearHold}
      onPointerLeave={clearHold}
      onPointerCancel={clearHold}
      onContextMenu={(e) => {
        e.preventDefault();
        onToggleFinish(item);
      }}
      onClick={() => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        onOpenDetail(item.book_id);
      }}
      className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-subtle)]"
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      <div
        className="relative h-[50px] w-[36px] shrink-0 overflow-hidden rounded-md"
        style={{ backgroundColor: coverColor(item.book_id) }}
      >
        <span className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold text-white">
          {(item.book_title || '书').slice(0, 1)}
        </span>
        {item.cover_url && (
          <img
            src={item.cover_url}
            alt={item.book_title}
            loading="lazy"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="relative z-[2] h-full w-full object-cover"
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {isRunning && <span className="live-dot h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--ok)' }} />}
          <span className="truncate text-[13.5px] font-semibold">{item.book_title}</span>
          {item.is_finished ? (
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{ backgroundColor: 'var(--ok-soft)', color: 'var(--ok)' }}
            >
              已读完
            </span>
          ) : active ? (
            <StatusBadge status={item.status} fallback={item.status_label} />
          ) : null}
        </div>
        <div className="gpu-progress-track mt-1.5">
          <div
            className="gpu-progress-fill"
            style={{
              transform: `scaleX(${(pct / 100).toFixed(4)})`,
              backgroundColor: item.is_finished ? 'var(--ok)' : item.status === 'yielding' ? 'var(--warn)' : 'var(--accent)',
            }}
          />
        </div>
        <div className="font-mono-num mt-1 truncate text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
          {subLine}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <button
          type="button"
          title={item.is_finished ? '取消已读完' : '设为已读完（同步微信读书）'}
          onClick={() => onToggleFinish(item)}
          className="ctrl-btn ctrl-btn-ghost h-7 w-7 p-0"
          style={{ color: item.is_finished ? 'var(--ok)' : 'var(--ink-tertiary)' }}
          aria-label={item.is_finished ? '取消已读完' : '设为已读完'}
        >
          <CheckCircle size={15} weight={item.is_finished ? 'fill' : 'regular'} />
        </button>
        {active ? (
          <button
            type="button"
            onClick={() => onStop(item.task_id)}
            className="ctrl-btn ctrl-btn-danger h-7 px-2.5 text-[11.5px]"
          >
            <Stop size={11} weight="fill" />
            停止
          </button>
        ) : !item.is_finished ? (
          <button
            type="button"
            onClick={() => onStart(item.task_id)}
            className="ctrl-btn ctrl-btn-primary h-7 px-2.5 text-[11.5px]"
          >
            <Play size={11} weight="fill" />
            续刷
          </button>
        ) : null}
      </div>
    </div>
  );
});

interface DashboardPageProps {
  dashboard?: DashboardData;
  fetchedAt: number;
  stats?: StatsOverview;
  tasks: TaskItem[];
  books: BookItem[];
  onSwitchTab: (tab: NavTab) => void;
  onStartTask: (id: number) => void;
  onStopTask: (id: number) => void;
  onQuickStartBook: (book: BookItem) => void;
  onOpenBookDetail: (bookId: string) => void;
  onResume: () => void;
  onProbe: () => void;
  probing: boolean;
  onOpenQr: (reauth: boolean) => void;
}

export default function DashboardPage({
  dashboard,
  fetchedAt,
  stats,
  books,
  onSwitchTab,
  onStartTask,
  onStopTask,
  onQuickStartBook,
  onOpenBookDetail,
  onResume,
  onProbe,
  probing,
  onOpenQr,
}: DashboardPageProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const [clearingLogs, setClearingLogs] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [progressExpanded, setProgressExpanded] = useState(false);
  const [updatingRandom, setUpdatingRandom] = useState(false);
  const [customHoursOpen, setCustomHoursOpen] = useState(false);
  const [customHoursVal, setCustomHoursVal] = useState('4');

  if (!dashboard) return <DashboardSkeleton />;

  const g = dashboard.guard;
  const ir = dashboard.idle_random || {
    enabled: false,
    daily_hours: 2,
    daily_budget_minutes: 120,
    allocated_minutes: 0,
    pool_books_count: 0,
    next_slice: null,
  };

  const runningById = new Map<number, TaskItem>();
  for (const t of dashboard.running_tasks || []) runningById.set(t.id, t);

  const progressItems = dashboard.progress_books || [];
  const visibleProgress = progressExpanded || progressItems.length <= 4 ? progressItems : progressItems.slice(0, 4);
  const hiddenProgressCount = progressItems.length - visibleProgress.length;
  const fallbackBooks = progressItems.length === 0 ? books.slice(0, 4) : [];

  // Accurate guard title & subtitle (distinguishes DND vs phone-reading vs manual pause)
  let guardTitle = '手机阅读自动检测 · 守护正常';
  let guardText = '打开微信读书时自动暂停，退出冷却后自动续刷';
  let guardWarn = false;
  if (g?.muted) {
    guardWarn = true;
    guardTitle = g.mute_source === 'android_app' ? '手机阅读检测 · 看书中已暂停' : '挂机已手动暂停';
    guardText = g.mute_source === 'android_app' ? '检测到微信读书在前台，退出冷却后自动续刷' : '可点击右侧或顶栏随时恢复自动挂机';
  } else if (g?.phone_active) {
    guardWarn = true;
    const rm = Math.max(1, Math.ceil(Number(g.cooldown_remaining_seconds || 0) / 60));
    guardTitle = '手机阅读检测 · 冷却等待中';
    guardText = `刚检测到手机阅读《${g.last_phone_book || '微信读书'}》，约 ${rm} 分钟后自动续刷`;
  } else if (g?.in_dnd) {
    guardWarn = true;
    guardTitle = '免打扰时段 · 暂停自动触发';
    guardText = `当前处于免打扰窗口（${g.dnd_label || '晚间'}），手动开刷不受影响`;
  }

  const handleIdleRandom = async (body: { enabled?: boolean; daily_hours?: number; reshuffle?: boolean }) => {
    setUpdatingRandom(true);
    try {
      const r = await api.updateIdleRandom(body);
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      toast.show(
        body.reshuffle
          ? '已重新随机打散今日空闲刷读时段'
          : r.enabled
            ? `空闲随机模式已开启（每日 ${r.daily_hours}h）`
            : '空闲随机模式已关闭',
        'ok',
      );
      setCustomHoursOpen(false);
    } catch (err) {
      toast.show((err as Error).message || '设置失败', 'error');
    } finally {
      setUpdatingRandom(false);
    }
  };

  const handleToggleFinish = async (item: ProgressBookItem) => {
    const nextFin = !item.is_finished;
    try {
      const r = await api.markBookFinish(item.book_id, nextFin, true);
      toast.show(
        nextFin
          ? r.official_synced
            ? `《${item.book_title}》已设为已读完并同步微信读书`
            : `《${item.book_title}》已设为已读完并停刷计划`
          : `已取消《${item.book_title}》的已读完状态`,
        'ok',
      );
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.books });
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
    } catch (err) {
      toast.show((err as Error).message || '操作失败', 'error');
    }
  };

  const handleClearLogs = async () => {
    setClearingLogs(true);
    try {
      const r = await api.clearLogs();
      toast.show(`已清除 ${r.cleared || 0} 条记录`, 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: ['logs'] });
    } catch (err) {
      toast.show((err as Error).message || '清除失败', 'error');
    } finally {
      setClearingLogs(false);
    }
  };

  const allocH = (Number(ir.allocated_minutes || 0) / 60).toFixed(1);
  const nextSliceTime = ir.next_slice?.planned_start_at ? fmtShortTime(ir.next_slice.planned_start_at).slice(11, 16) : '';

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-4">
      {/* 1. Today Metric Strip */}
      <LiveMetricBlock dashboard={dashboard} fetchedAt={fetchedAt} stats={stats} />

      {/* Alert banner if any task failed */}
      {dashboard.alert_tasks?.length > 0 && (
        <section className="space-y-2">
          {dashboard.alert_tasks.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3"
              style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'rgba(220,38,38,0.24)' }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <WarningCircle size={18} weight="fill" style={{ color: 'var(--danger)', flexShrink: 0 }} />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold">{t.book_title}</div>
                  <div className="truncate text-[12px]" style={{ color: 'var(--danger)' }}>
                    {t.last_error}
                  </div>
                </div>
              </div>
              <button type="button" onClick={() => onStartTask(t.id)} className="ctrl-btn ctrl-btn-primary h-7 px-2.5 text-[12px]">
                重试
              </button>
            </div>
          ))}
        </section>
      )}

      {/* 2. Compact Idle-Random Mode Control Strip */}
      <section className="surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: ir.enabled ? 'var(--accent)' : 'var(--border-strong)' }}
            />
            <span className="text-[13.5px] font-semibold">空闲随机模式</span>
            <span className="text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
              {ir.enabled ? `每日 ${ir.daily_hours}h · ${ir.pool_books_count} 本书池` : '趁空闲随机挑书刷读'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {ir.enabled && (
              <button
                type="button"
                disabled={updatingRandom}
                onClick={() => handleIdleRandom({ enabled: true, reshuffle: true })}
                className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[11.5px]"
              >
                <Shuffle size={13} />
                换一批
              </button>
            )}
            <button
              type="button"
              disabled={updatingRandom}
              onClick={() => handleIdleRandom({ enabled: !ir.enabled })}
              className={`ctrl-btn h-7 px-3 text-[12px] ${ir.enabled ? 'ctrl-btn-primary' : 'ctrl-btn-subtle'}`}
            >
              {ir.enabled ? '已开启' : '一键开启'}
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {RANDOM_HOUR_PRESETS.map((h) => {
              const sel = ir.enabled && Math.abs(ir.daily_hours - h) < 0.08;
              return (
                <button
                  key={h}
                  type="button"
                  disabled={updatingRandom}
                  onClick={() => handleIdleRandom({ enabled: true, daily_hours: h })}
                  className={`ctrl-btn font-mono-num h-7 px-2.5 text-[12px] ${sel ? 'ctrl-btn-primary' : 'ctrl-btn-subtle'}`}
                >
                  {h}h
                </button>
              );
            })}
            {customHoursOpen ? (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="16"
                  value={customHoursVal}
                  onChange={(e) => setCustomHoursVal(e.target.value)}
                  className="ctrl-input font-mono-num h-7 w-[64px] px-2 text-center text-[12px]"
                />
                <button
                  type="button"
                  disabled={updatingRandom}
                  onClick={() => {
                    const v = Number(customHoursVal);
                    if (Number.isFinite(v) && v >= 0.5 && v <= 16) handleIdleRandom({ enabled: true, daily_hours: v });
                  }}
                  className="ctrl-btn ctrl-btn-primary h-7 px-2 text-[11.5px]"
                >
                  确定
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCustomHoursVal(String(ir.daily_hours || 4));
                  setCustomHoursOpen(true);
                }}
                className="ctrl-btn ctrl-btn-subtle h-7 px-2.5 text-[12px]"
              >
                自定义
              </button>
            )}
          </div>
          <span className="font-mono-num text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
            {ir.enabled
              ? nextSliceTime && ir.next_slice
                ? `今日已排 ${allocH}h · 下段 ${nextSliceTime}《${ir.next_slice.book_title}》`
                : `今日已排 ${allocH}h / ${ir.daily_hours}h`
              : '免打扰与手机看书自动避让，片段间强制随机休息'}
          </span>
        </div>
      </section>

      {/* 3. Home Reading Progress List (Tap for Detail & Logs, Long-Press / Right-Click / Button to Mark Finished) */}
      <section className="surface overflow-hidden">
        <div className="hairline-b flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="m-0 text-[13.5px] font-semibold tracking-tight">刷书进度</h2>
            <span className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
              点击看记录 · 长按标已读完
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSwitchTab('shelf')}
            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12px] font-medium"
            style={{ color: 'var(--accent)' }}
          >
            去书架选书
            <ArrowRight size={12} />
          </button>
        </div>

        {progressItems.length > 0 ? (
          <>
            <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {visibleProgress.map((item) => (
                <ProgressBookRow
                  key={item.book_id}
                  item={item}
                  liveTask={runningById.get(item.task_id)}
                  dashboard={dashboard}
                  fetchedAt={fetchedAt}
                  onStart={onStartTask}
                  onStop={onStopTask}
                  onOpenDetail={onOpenBookDetail}
                  onToggleFinish={handleToggleFinish}
                />
              ))}
            </div>
            {progressItems.length > 4 && (
              <button
                type="button"
                onClick={() => setProgressExpanded((v) => !v)}
                className="hairline-t w-full cursor-pointer border-0 bg-transparent py-2.5 text-center text-[12px] font-medium transition-colors hover:bg-[var(--bg-subtle)]"
                style={{ color: 'var(--accent)' }}
              >
                {progressExpanded ? '收起部分书籍' : `展开其余 ${hiddenProgressCount} 本`}
              </button>
            )}
          </>
        ) : fallbackBooks.length > 0 ? (
          <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
            {fallbackBooks.map((b) => (
              <div
                key={b.book_id}
                onClick={() => onOpenBookDetail(b.book_id)}
                className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--bg-subtle)]"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium">{b.title}</div>
                  <div className="font-mono-num mt-0.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    {b.author || '书架书籍'} · {fmtWords(b.total_words)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickStartBook(b);
                  }}
                  className="ctrl-btn ctrl-btn-primary h-7 px-2.5 text-[12px]"
                >
                  <Play size={11} weight="fill" />
                  开刷
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-4 py-5 text-center text-[12.5px]" style={{ color: 'var(--ink-tertiary)' }}>
            暂无刷书计划，前往书架挑选书籍即可自动展示进度
          </div>
        )}
      </section>

      {/* 4. Deduplicated Guard Status Strip */}
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
        style={{
          backgroundColor: guardWarn ? 'var(--warn-soft)' : 'var(--bg-surface)',
          borderColor: guardWarn ? 'rgba(217,119,6,0.28)' : 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${guardWarn ? 'live-dot' : ''}`}
            style={{ backgroundColor: guardWarn ? 'var(--warn)' : 'var(--ok)' }}
          />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold">{guardTitle}</div>
            <div className="truncate text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
              {guardText}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={probing}
            onClick={onProbe}
            className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[11.5px]"
          >
            <Broadcast size={13} />
            {probing ? '检测中' : '立即检测'}
          </button>
          {g?.muted && (
            <button type="button" onClick={onResume} className="ctrl-btn ctrl-btn-primary h-7 px-2.5 text-[11.5px]">
              <Play size={11} weight="fill" />
              恢复挂机
            </button>
          )}
        </div>
      </section>

      {/* Account bind prompt */}
      {!dashboard.account && (
        <section className="surface flex items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <div className="text-[13.5px] font-semibold">尚未绑定微信读书账号</div>
            <div className="text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
              扫码登录后自动同步书架并保持登录态有效
            </div>
          </div>
          <button type="button" onClick={() => onOpenQr(false)} className="ctrl-btn ctrl-btn-primary h-8 px-3 text-[12px]">
            <QrCode size={14} />
            立即扫码
          </button>
        </section>
      )}

      {/* 5. 7-Day Hours Trend + Recent Logs */}
      <section className="hairline-t grid grid-cols-1 gap-6 pt-5 lg:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <h2 className="m-0 text-[13.5px] font-semibold tracking-tight">近 7 日阅读趋势（小时）</h2>
            <span className="text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
              {stats?.rank_text || (stats?.source === 'official' ? '官方接口统计' : '本地任务统计')}
            </span>
          </div>
          <WeeklyBars points={stats?.daily || []} dailyGoalMinutes={dashboard.daily_goal_minutes} />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="m-0 text-[13.5px] font-semibold tracking-tight">最近执行记录</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={clearingLogs}
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12px]"
                style={{ color: 'var(--danger)' }}
              >
                <Trash size={12} />
                清除
              </button>
              <button
                type="button"
                onClick={() => onSwitchTab('logs')}
                className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12px]"
                style={{ color: 'var(--ink-secondary)' }}
              >
                全部
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {dashboard.recent_logs.length === 0 ? (
            <div className="py-6 text-center text-[12.5px]" style={{ color: 'var(--ink-tertiary)' }}>
              暂无执行记录
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {dashboard.recent_logs.slice(0, 6).map((l) => (
                <div
                  key={l.id}
                  onClick={() => l.book_id && onOpenBookDetail(l.book_id)}
                  className="flex cursor-pointer items-center justify-between gap-3 py-2.5 hover:bg-[var(--bg-subtle)]"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{l.book_title || l.book_id}</div>
                    <div className="font-mono-num text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                      {fmtShortTime(l.started_at)}
                      {l.trigger_source_label ? ` · ${l.trigger_source_label}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono-num text-[12px] font-medium">{fmtSecHours(l.actual_seconds)}</span>
                    <StatusBadge status={l.status} fallback={l.status_label} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {confirmClearOpen && (
        <div
          className="fixed inset-0 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          style={{ zIndex: 'var(--z-modal)' }}
          onClick={() => setConfirmClearOpen(false)}
        >
          <div
            className="surface w-full max-w-[360px] p-5"
            style={{ boxShadow: 'var(--shadow-popover)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="m-0 text-[15px] font-semibold">清除全部执行记录</h3>
            <p className="mt-2 mb-4 text-[13px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              确定清空本地保存的执行记录吗？微信读书云端已同步的阅读时长不受影响。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="ctrl-btn ctrl-btn-secondary h-8 px-3 text-[12.5px]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={clearingLogs}
                onClick={async () => {
                  setConfirmClearOpen(false);
                  await handleClearLogs();
                }}
                className="ctrl-btn ctrl-btn-danger h-8 px-3 text-[12.5px]"
              >
                确认清除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
