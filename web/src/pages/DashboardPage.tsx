import { memo, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Pause,
  Play,
  QrCode,
  Broadcast,
  Stop,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import type { BookItem, DashboardData, StatsOverview, TaskItem } from '../types/api';
import { api } from '../lib/api';
import { calcLiveTaskSec, fmtMinutes, fmtSec, fmtShortTime, fmtWords, isTaskActive } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import { DualRingGauge } from '../components/DualRingGauge';
import { StatusBadge } from '../components/StatusBadge';
import { WeeklyBars } from '../components/WeeklyBars';
import { DashboardSkeleton } from '../components/Skeletons';
import type { NavTab } from '../components/CommandPalette';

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
            <span>今日累计阅读</span>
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

      {/* Hairline compact metric strip */}
      <div className="hairline-t mt-4 grid grid-cols-3 gap-3 pt-3.5">
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
            进行中
          </div>
          <div className="font-mono-num mt-0.5 text-[15px] font-semibold">
            {dashboard.running_tasks.length} 本
          </div>
        </div>
        <div>
          <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
            书架藏书
          </div>
          <div className="font-mono-num mt-0.5 text-[15px] font-semibold">
            {dashboard.books_count} 本
          </div>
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

const LiveRunningRow = memo(function LiveRunningRow({
  task,
  dashboard,
  fetchedAt,
  onStop,
  onResume,
}: {
  task: TaskItem;
  dashboard: DashboardData;
  fetchedAt: number;
  onStop: (id: number) => void;
  onResume: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (task.status !== 'running') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [task.status]);

  const { live, settled, target } = calcLiveTaskSec(task, dashboard, fetchedAt, nowMs);
  const ratio = Math.max(0, Math.min(1, live / target));
  const pct = Math.round(ratio * 100);

  return (
    <div className="surface p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${task.status === 'running' ? 'live-dot' : ''}`}
            style={{
              backgroundColor:
                task.status === 'yielding'
                  ? 'var(--warn)'
                  : task.status === 'running'
                    ? 'var(--ok)'
                    : 'var(--accent)',
            }}
          />
          <strong className="truncate text-[14.5px] font-semibold">{task.book_title}</strong>
        </div>
        <StatusBadge status={task.status} fallback={task.status_label} />
      </div>

      {task.status === 'yielding' ? (
        <p className="mt-2 mb-3 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
          {task.last_error || '检测到你正在手机看书，云端挂机已自动暂停，稍后自动继续'}
        </p>
      ) : task.status === 'queued' ? (
        <p className="mt-2 mb-3 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
          排队等待中，上一本书完成后自动开始（目标 {task.target_minutes} 分钟）
        </p>
      ) : (
        <>
          <div className="font-mono-num mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
            <span>
              已读 {fmtSec(live)} / {task.target_minutes} 分钟（入账 {fmtSec(settled)}）
            </span>
            <span>
              第{task.current_chapter_idx || 1}章 · {Number(task.progress_pct || 0).toFixed(1)}%
            </span>
          </div>
          <div className="gpu-progress-track mt-2.5">
            <div
              className="gpu-progress-fill"
              style={{ transform: `scaleX(${ratio.toFixed(4)})` }}
            />
          </div>
        </>
      )}

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="font-mono-num text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
          {task.status === 'running' ? `完成 ${pct}% / ${Number(task.words_per_hour || 4).toFixed(1)} 万字/时` : `${Number(task.words_per_hour || 4).toFixed(1)} 万字/时`}
        </span>
        <div className="flex items-center gap-2">
          {task.status === 'yielding' && (
            <button type="button" onClick={onResume} className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[12px]">
              恢复挂机
            </button>
          )}
          <button
            type="button"
            onClick={() => onStop(task.id)}
            className="ctrl-btn ctrl-btn-danger h-7 px-2.5 text-[12px]"
          >
            <Stop size={13} weight="fill" />
            {task.status === 'queued' ? '取消排队' : '停止任务'}
          </button>
        </div>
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
  onOpenPause: () => void;
  onResume: () => void;
  onProbe: () => void;
  probing: boolean;
  onOpenQr: (reauth: boolean) => void;
}

export default function DashboardPage({
  dashboard,
  fetchedAt,
  stats,
  tasks,
  books,
  onSwitchTab,
  onStartTask,
  onStopTask,
  onQuickStartBook,
  onOpenPause,
  onResume,
  onProbe,
  probing,
  onOpenQr,
}: DashboardPageProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const [clearingLogs, setClearingLogs] = useState(false);

  const { idleTasks, fallbackBooks } = useMemo(() => {
    const runningIds = new Set((dashboard?.running_tasks || []).map((t) => String(t.book_id)));
    const idle = tasks.filter((t) => !isTaskActive(t.status) && !runningIds.has(String(t.book_id))).slice(0, 3);
    const fallback = idle.length ? [] : books.filter((b) => !runningIds.has(String(b.book_id))).slice(0, 3);
    return { idleTasks: idle, fallbackBooks: fallback };
  }, [dashboard?.running_tasks, tasks, books]);

  if (!dashboard) return <DashboardSkeleton />;

  const g = dashboard.guard;
  const isYielding = Boolean(g?.muted || g?.phone_active || g?.in_dnd);
  let guardText = '打开微信读书时自动暂停，退出后自动继续';
  if (g?.muted) {
    guardText =
      g.mute_source === 'android_app'
        ? '检测到你正在使用微信读书，挂机已自动暂停'
        : '你已手动暂停挂机，点击右侧可随时恢复';
  } else if (g?.phone_active) {
    const rm = Math.max(1, Math.ceil(Number(g.cooldown_remaining_seconds || 0) / 60));
    guardText = `检测到手机正在读《${g.last_phone_book || '其他书籍'}》，约 ${rm} 分钟后恢复`;
  } else if (g?.in_dnd) {
    guardText = `当前处于免打扰时段（${g.dnd_label || '晚间'}）`;
  }

  const nextSlice = (dashboard.smart_plan_today || []).find((x) => x.status === 'pending');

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

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5">
      {/* 1. Today Precision Metric Strip (Zero dark-hero inversion in light mode) */}
      <LiveMetricBlock dashboard={dashboard} fetchedAt={fetchedAt} stats={stats} />

      {/* 2. Alert banner if any task failed / auth expired */}
      {dashboard.alert_tasks?.length > 0 && (
        <section className="space-y-2">
          {dashboard.alert_tasks.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3"
              style={{
                backgroundColor: 'var(--danger-soft)',
                borderColor: 'rgba(220,38,38,0.24)',
              }}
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

      {/* 3. Active Reading OR 1-Tap Quick-Resume Primary Zone */}
      {dashboard.running_tasks.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-[13.5px] font-semibold tracking-tight">正在进行的阅读</h2>
            {nextSlice && (
              <button
                type="button"
                onClick={() => onSwitchTab('schedule')}
                className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12px]"
                style={{ color: 'var(--ink-secondary)' }}
              >
                下一时段 {fmtShortTime(nextSlice.planned_start_at).slice(11, 16)}
                <ArrowRight size={12} />
              </button>
            )}
          </div>
          {dashboard.running_tasks.map((t) => (
            <LiveRunningRow
              key={t.id}
              task={t}
              dashboard={dashboard}
              fetchedAt={fetchedAt}
              onStop={onStopTask}
              onResume={onResume}
            />
          ))}
        </section>
      )}

      {/* Quick-Resume Strip */}
      <section className="surface overflow-hidden">
        <div className="hairline-b flex items-center justify-between px-4 py-3">
          <h2 className="m-0 text-[13.5px] font-semibold tracking-tight">一键续刷</h2>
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
        {idleTasks.length > 0 ? (
          <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
            {idleTasks.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium">{t.book_title}</div>
                  <div className="font-mono-num mt-0.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    {t.target_minutes} 分钟 · {Number(t.words_per_hour || 4).toFixed(1)} 万字/时 ({Number(t.progress_pct || 0).toFixed(0)}%)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onStartTask(t.id)}
                  className="ctrl-btn ctrl-btn-primary h-8 px-3 text-[12px]"
                >
                  <Play size={12} weight="fill" />
                  继续刷
                </button>
              </div>
            ))}
          </div>
        ) : fallbackBooks.length > 0 ? (
          <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
            {fallbackBooks.map((b) => (
              <div key={b.book_id} className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium">{b.title}</div>
                  <div className="font-mono-num mt-0.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    {b.author || '书架书籍'} · {fmtWords(b.total_words)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickStartBook(b)}
                  className="ctrl-btn ctrl-btn-primary h-8 px-3 text-[12px]"
                >
                  <Play size={12} weight="fill" />
                  直接开刷
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-4 py-5 text-center text-[12.5px]" style={{ color: 'var(--ink-tertiary)' }}>
            全部计划正在运行，或前往书架同步并挑选书籍
          </div>
        )}
      </section>

      {/* 4. Single-line Phone Reading Auto-Detect Status Strip */}
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
        style={{
          backgroundColor: isYielding ? 'var(--warn-soft)' : 'var(--bg-surface)',
          borderColor: isYielding ? 'rgba(217,119,6,0.28)' : 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${isYielding ? 'live-dot' : ''}`}
            style={{ backgroundColor: isYielding ? 'var(--warn)' : 'var(--ok)' }}
          />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold">
              手机阅读自动检测 · {isYielding ? '手读暂停中' : '正常'}
            </div>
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
            className="ctrl-btn ctrl-btn-secondary h-8 px-2.5 text-[12px]"
          >
            <Broadcast size={14} />
            {probing ? '检测中' : '立即检测'}
          </button>
          <button
            type="button"
            onClick={g?.muted ? onResume : onOpenPause}
            className={`ctrl-btn h-8 px-3 text-[12px] ${g?.muted ? 'ctrl-btn-primary' : 'ctrl-btn-warn'}`}
          >
            {g?.muted ? <Play size={12} weight="fill" /> : <Pause size={12} weight="fill" />}
            {g?.muted ? '恢复挂机' : '暂停挂机'}
          </button>
        </div>
      </section>

      {/* Account bind prompt if not bound */}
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

      {/* 5. 1px Hairline-Separated 7-Day Trend + Compact Recent Logs */}
      <section className="hairline-t grid grid-cols-1 gap-6 pt-5 lg:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <h2 className="m-0 text-[13.5px] font-semibold tracking-tight">近 7 日阅读趋势</h2>
            <span className="text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
              {stats?.rank_text || (stats?.source === 'official' ? '官方接口统计' : '本地任务统计')}
            </span>
          </div>
          <WeeklyBars points={stats?.daily || []} />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="m-0 text-[13.5px] font-semibold tracking-tight">最近执行记录</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={clearingLogs}
                onClick={handleClearLogs}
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
                  className="flex items-center justify-between gap-3 py-2.5"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{l.book_title || l.book_id}</div>
                    <div className="font-mono-num text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                      {fmtShortTime(l.started_at)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono-num text-[12px] font-medium">{fmtSec(l.actual_seconds)}</span>
                    <StatusBadge status={l.status} fallback={l.status_label} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
