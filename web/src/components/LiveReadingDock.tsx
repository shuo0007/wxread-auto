import { memo, useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Pause, Play, Stop } from '@phosphor-icons/react';
import type { DashboardData, TaskItem } from '../types/api';
import { calcLiveTaskSec, fmtDurationHours, fmtSec } from '../lib/format';

interface LiveElapsedProps {
  task: TaskItem;
  dashboard: DashboardData;
  fetchedAt: number;
}

/**
 * Isolated 1-second timer leaf: only this tiny component ticks every second,
 * keeping parent tabs, virtual lists, and charts at zero re-renders.
 */
export const LiveTaskReadout = memo(function LiveTaskReadout({
  task,
  dashboard,
  fetchedAt,
}: LiveElapsedProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (task.status !== 'running') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [task.status]);

  const { live, target } = calcLiveTaskSec(task, dashboard, fetchedAt, nowMs);
  const ratio = Math.max(0, Math.min(1, live / target));

  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium" style={{ color: 'var(--ink-primary)' }}>
          {task.book_title}
        </span>
        <span className="font-mono-num shrink-0 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
          {task.status === 'yielding' ? '手读暂停中' : `${fmtSec(live)} / ${fmtDurationHours(task.target_minutes)}`}
        </span>
      </div>
      <div className="gpu-progress-track mt-1.5">
        <div
          className="gpu-progress-fill"
          style={{
            transform: `scaleX(${ratio.toFixed(4)})`,
            backgroundColor: task.status === 'yielding' ? 'var(--warn)' : 'var(--accent)',
          }}
        />
      </div>
    </div>
  );
});

interface LiveReadingDockProps {
  dashboard?: DashboardData;
  fetchedAt: number;
  onStop: (taskId: number) => void;
  onOpenPause: () => void;
  onResume: () => void;
  onJumpDashboard: () => void;
}

export function LiveReadingDock({
  dashboard,
  fetchedAt,
  onStop,
  onOpenPause,
  onResume,
  onJumpDashboard,
}: LiveReadingDockProps) {
  const activeTask = dashboard?.running_tasks?.[0];
  const isMuted = Boolean(dashboard?.guard?.muted);

  return (
    <AnimatePresence>
      {activeTask && dashboard && (
        <m.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="fixed right-3 bottom-[72px] left-3 lg:right-6 lg:bottom-4 lg:left-[252px]"
          style={{ zIndex: 'var(--z-dock)' }}
        >
          <div
            className="mx-auto flex max-w-[960px] items-center gap-3 rounded-xl border px-3.5 py-2.5 backdrop-blur-md"
            style={{
              backgroundColor: 'var(--dock-bg)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${activeTask.status === 'running' ? 'live-dot' : ''}`}
              style={{
                backgroundColor:
                  activeTask.status === 'yielding'
                    ? 'var(--warn)'
                    : activeTask.status === 'running'
                      ? 'var(--ok)'
                      : 'var(--accent)',
              }}
            />
            <button
              type="button"
              onClick={onJumpDashboard}
              className="flex min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left"
            >
              <LiveTaskReadout task={activeTask} dashboard={dashboard} fetchedAt={fetchedAt} />
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={isMuted ? onResume : onOpenPause}
                className="ctrl-btn ctrl-btn-subtle h-8 px-2.5 text-[12px]"
                aria-label={isMuted ? '恢复挂机' : '暂停挂机'}
              >
                {isMuted ? <Play size={14} weight="fill" /> : <Pause size={14} weight="fill" />}
                <span className="hidden sm:inline">{isMuted ? '恢复' : '暂停'}</span>
              </button>
              <button
                type="button"
                onClick={() => onStop(activeTask.id)}
                className="ctrl-btn ctrl-btn-danger h-8 px-2.5 text-[12px]"
                aria-label="停止任务"
              >
                <Stop size={14} weight="fill" />
                <span className="hidden sm:inline">停止</span>
              </button>
            </div>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
