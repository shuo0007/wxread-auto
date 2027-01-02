import { memo, useState } from 'react';
import type { DailyPoint } from '../types/api';
import { fmtHoursBar, fmtSec } from '../lib/format';

export const WeeklyBars = memo(function WeeklyBars({
  points,
  dailyGoalMinutes = 60,
}: {
  points: DailyPoint[];
  dailyGoalMinutes?: number;
}) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (!points.length) {
    return (
      <div className="py-6 text-center text-[13px]" style={{ color: 'var(--ink-tertiary)' }}>
        暂无近 7 日阅读统计
      </div>
    );
  }
  const maxSec = Math.max(60, ...points.map((p) => Number(p.seconds || 0)));
  const goalSec = Math.max(300, Number(dailyGoalMinutes || 60) * 60);
  const selPoint = selectedIdx !== null && selectedIdx >= 0 && selectedIdx < points.length ? points[selectedIdx] : null;

  return (
    <div>
      <div className="flex h-[132px] items-end gap-2 pt-3">
        {points.map((pt, idx) => {
          const isLast = idx === points.length - 1;
          const isSel = selectedIdx === idx;
          const ratio = Math.max(0.05, Math.min(1, Number(pt.seconds || 0) / maxSec));
          const barBg = isSel ? 'var(--ok)' : isLast ? 'var(--accent)' : 'var(--border-strong)';
          return (
            <button
              key={pt.date || pt.label}
              type="button"
              onClick={() => setSelectedIdx(isSel ? null : idx)}
              className="flex h-full flex-1 cursor-pointer flex-col items-center justify-end gap-1.5 border-0 bg-transparent p-0"
              title={`${pt.date}: ${fmtSec(pt.seconds)}`}
            >
              <span
                className="font-mono-num text-[10.5px]"
                style={{ color: isSel ? 'var(--ok)' : 'var(--ink-tertiary)', fontWeight: isSel ? 700 : 400 }}
              >
                {fmtHoursBar(pt.seconds)}
              </span>
              <div className="relative h-[78px] w-full max-w-[28px] overflow-hidden rounded-t-[5px] rounded-b-[2px]">
                <div
                  className="h-full w-full rounded-t-[5px] rounded-b-[2px]"
                  style={{
                    backgroundColor: barBg,
                    transform: `scaleY(${ratio.toFixed(3)})`,
                    transformOrigin: 'bottom center',
                    transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease',
                  }}
                />
              </div>
              <span
                className="font-mono-num text-[11px]"
                style={{
                  color: isLast || isSel ? 'var(--ink-primary)' : 'var(--ink-tertiary)',
                  fontWeight: isLast || isSel ? 600 : 400,
                }}
              >
                {pt.label}
              </span>
            </button>
          );
        })}
      </div>
      {selPoint && (
        <div
          className="mt-2.5 flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-[11.5px]"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          <span className="font-mono-num font-semibold" style={{ color: 'var(--ink-primary)' }}>
            {selPoint.date || selPoint.label}
          </span>
          <span className="font-mono-num" style={{ color: 'var(--ink-secondary)' }}>
            {fmtSec(selPoint.seconds)} ({fmtHoursBar(selPoint.seconds)})
          </span>
          <span
            className="font-mono-num font-semibold"
            style={{ color: Number(selPoint.seconds || 0) >= goalSec ? 'var(--ok)' : 'var(--accent)' }}
          >
            目标达成 {Math.round((Number(selPoint.seconds || 0) / goalSec) * 100)}%
          </span>
        </div>
      )}
    </div>
  );
});
