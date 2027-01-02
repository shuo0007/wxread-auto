import { memo } from 'react';
import type { SmartSlice, TimeSlot } from '../types/api';

function hhmmToMin(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':');
  return Math.max(0, Math.min(1439, Number(h || 0) * 60 + Number(m || 0)));
}

function expandRange(s: number, e: number): Array<[number, number]> {
  if (s < e) return [[s, e]];
  if (s > e) return [[0, e], [s, 1440]];
  return [];
}

export const GanttTimeline24h = memo(function GanttTimeline24h({
  slots,
  dndSlots,
  slices,
}: {
  slots: TimeSlot[];
  dndSlots: TimeSlot[];
  slices: SmartSlice[];
}) {
  const now = new Date();
  const cnNowMin = ((now.getUTCHours() + 8) % 24) * 60 + now.getUTCMinutes();
  const toPct = (m: number) => `${((Math.max(0, Math.min(1440, m)) / 1440) * 100).toFixed(2)}%`;

  const winBlocks = (slots || [])
    .filter((x) => x && x.enabled !== false)
    .flatMap((x, i) =>
      expandRange(hhmmToMin(x.start), hhmmToMin(x.end)).map(([a, b], j) => ({
        key: `w-${i}-${j}`,
        left: toPct(a),
        width: toPct(b - a),
        title: `允许时段 ${x.label || ''} ${x.start}-${x.end}`,
      })),
    );

  const dndBlocks = (dndSlots || [])
    .filter((x) => x && x.enabled !== false)
    .flatMap((x, i) =>
      expandRange(hhmmToMin(x.start), hhmmToMin(x.end)).map(([a, b], j) => ({
        key: `d-${i}-${j}`,
        left: toPct(a),
        width: toPct(b - a),
        title: `免打扰 ${x.label || ''} ${x.start}-${x.end}`,
      })),
    );

  const sliceBlocks = (slices || [])
    .map((sl, idx) => {
      let sm = Number(sl.start_minute);
      let em = Number(sl.end_minute);
      if (!Number.isFinite(sm) && sl.planned_start_at) {
        const dt = new Date(sl.planned_start_at);
        if (!Number.isNaN(dt.getTime())) {
          sm = ((dt.getUTCHours() + 8) % 24) * 60 + dt.getUTCMinutes();
          em = Math.min(1440, sm + Number(sl.planned_minutes || 25));
        }
      }
      if (!Number.isFinite(sm)) return null;
      if (!Number.isFinite(em)) em = Math.min(1440, sm + Number(sl.planned_minutes || 25));
      const bg =
        sl.status === 'completed'
          ? 'var(--ok)'
          : sl.status === 'running'
            ? 'var(--teal)'
            : sl.status === 'skipped'
              ? 'var(--ink-tertiary)'
              : 'var(--accent)';
      return {
        key: `s-${sl.id || idx}`,
        left: toPct(sm),
        width: `${Math.max(1.4, ((Math.max(0, em - sm) / 1440) * 100)).toFixed(2)}%`,
        bg,
        opacity: sl.status === 'skipped' ? 0.4 : 1,
        label: sl.book_title,
        title: `${sl.book_title} (${sl.planned_minutes} 分钟)`,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <div className="pt-2">
      <div
        className="relative h-10 overflow-hidden rounded-lg border"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
      >
        {winBlocks.map((b) => (
          <div
            key={b.key}
            title={b.title}
            className="absolute top-0 bottom-0"
            style={{
              left: b.left,
              width: b.width,
              backgroundColor: 'var(--accent-soft)',
              borderLeft: '1px dashed var(--accent-border)',
              borderRight: '1px dashed var(--accent-border)',
            }}
          />
        ))}
        {dndBlocks.map((b) => (
          <div
            key={b.key}
            title={b.title}
            className="dnd-bg absolute top-0 bottom-0"
            style={{
              left: b.left,
              width: b.width,
              borderLeft: '1px solid rgba(220,38,38,0.32)',
              borderRight: '1px solid rgba(220,38,38,0.32)',
            }}
          />
        ))}
        {sliceBlocks.map((b) => (
          <div
            key={b.key}
            title={b.title}
            className="absolute top-1.5 bottom-1.5 z-[3] flex items-center overflow-hidden rounded-[5px] px-1.5 text-[10px] font-medium whitespace-nowrap text-white"
            style={{ left: b.left, width: b.width, backgroundColor: b.bg, opacity: b.opacity }}
          >
            <span className="truncate">{b.label}</span>
          </div>
        ))}
        <div
          className="absolute top-0 bottom-0 z-[5] w-[2px]"
          style={{ left: toPct(cnNowMin), backgroundColor: 'var(--danger)' }}
          title="当前时刻"
        />
      </div>
      <div className="font-mono-num mt-1.5 flex justify-between text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: 'var(--accent-soft)', border: '1px dashed var(--accent)' }} />
          允许挂机时段
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="dnd-bg inline-block h-2.5 w-2.5 rounded-[3px]" style={{ border: '1px solid var(--danger)' }} />
          免打扰时段
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: 'var(--accent)' }} />
          已排阅读时段
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-[2px]" style={{ backgroundColor: 'var(--danger)' }} />
          当前时刻
        </span>
      </div>
    </div>
  );
});
