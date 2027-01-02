import { memo } from 'react';

interface DualRingGaugeProps {
  outerPct: number; // 0..100 (today total vs goal)
  innerPct: number; // 0..100 (cloud auto share)
  size?: number;
}

export const DualRingGauge = memo(function DualRingGauge({
  outerPct,
  innerPct,
  size = 84,
}: DualRingGaugeProps) {
  const clampedOuter = Math.max(0, Math.min(100, Math.round(outerPct)));
  const clampedInner = Math.max(0, Math.min(100, Math.round(innerPct)));
  const outerCirc = 2 * Math.PI * 36;
  const innerCirc = 2 * Math.PI * 27;
  const outerOffset = outerCirc * (1 - clampedOuter / 100);
  const innerOffset = innerCirc * (1 - clampedInner / 100);

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      aria-label={`今日阅读目标完成 ${clampedOuter}%`}
    >
      <svg className="-rotate-90" width={size} height={size} viewBox="0 0 88 88">
        <circle
          cx="44"
          cy="44"
          r="36"
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth="5.5"
        />
        <circle
          cx="44"
          cy="44"
          r="36"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={outerCirc.toFixed(1)}
          strokeDashoffset={outerOffset.toFixed(1)}
          style={{ transition: 'stroke-dashoffset 480ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
        <circle
          cx="44"
          cy="44"
          r="27"
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth="4.5"
        />
        <circle
          cx="44"
          cy="44"
          r="27"
          fill="none"
          stroke="var(--teal)"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={innerCirc.toFixed(1)}
          strokeDashoffset={innerOffset.toFixed(1)}
          style={{ transition: 'stroke-dashoffset 560ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-tight">
        <span className="font-mono-num text-[15px] font-semibold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
          {clampedOuter}%
        </span>
        <span className="text-[10px]" style={{ color: 'var(--ink-tertiary)' }}>
          目标
        </span>
      </div>
    </div>
  );
});
