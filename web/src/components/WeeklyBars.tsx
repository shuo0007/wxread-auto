import { memo } from 'react';
import type { DailyPoint } from '../types/api';
import { fmtSec } from '../lib/format';

export const WeeklyBars = memo(function WeeklyBars({ points }: { points: DailyPoint[] }) {
  if (!points.length) {
    return (
      <div className="py-6 text-center text-[13px]" style={{ color: 'var(--ink-tertiary)' }}>
        暂无近 7 日阅读统计
      </div>
    );
  }
  const maxSec = Math.max(60, ...points.map((p) => Number(p.seconds || 0)));

  return (
    <div className="flex h-[132px] items-end gap-2 pt-3">
      {points.map((pt, idx) => {
        const isLast = idx === points.length - 1;
        const ratio = Math.max(0.05, Math.min(1, Number(pt.seconds || 0) / maxSec));
        const mins = Math.round(Number(pt.seconds || 0) / 60);
        return (
          <div
            key={pt.date || pt.label}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
            title={`${pt.date}: ${fmtSec(pt.seconds)}`}
          >
            <span className="font-mono-num text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
              {mins > 0 ? `${mins}m` : '0'}
            </span>
            <div className="relative h-[78px] w-full max-w-[28px] overflow-hidden rounded-t-[5px] rounded-b-[2px]">
              <div
                className="h-full w-full rounded-t-[5px] rounded-b-[2px]"
                style={{
                  backgroundColor: isLast ? 'var(--accent)' : 'var(--border-strong)',
                  transform: `scaleY(${ratio.toFixed(3)})`,
                  transformOrigin: 'bottom center',
                  transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
            </div>
            <span
              className="font-mono-num text-[11px]"
              style={{ color: isLast ? 'var(--ink-primary)' : 'var(--ink-tertiary)', fontWeight: isLast ? 600 : 400 }}
            >
              {pt.label}
            </span>
          </div>
        );
      })}
    </div>
  );
});
