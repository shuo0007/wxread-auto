import { memo, useMemo, useState } from 'react';
import { X } from '@phosphor-icons/react';
import type { SmartSlice, TimeSlot } from '../types/api';
import { fmtDurationHours } from '../lib/format';

export function hhmmToMin(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':');
  return Math.max(0, Math.min(1440, Number(h || 0) * 60 + Number(m || 0)));
}

export function fmtMinOfDay(min: number): string {
  const c = Math.max(0, Math.min(1440, Math.round(min)));
  if (c === 1440) return '24:00';
  return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`;
}

export function expandRange(s: number, e: number): Array<[number, number]> {
  if (s < e) return [[s, e]];
  if (s > e) return [[0, e], [s, 1440]];
  return [];
}

export function sliceRange(sl: SmartSlice): [number, number] | null {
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
  return [Math.max(0, Math.min(1439, sm)), Math.max(sm + 1, Math.min(1440, em))];
}

interface BlockDetail {
  key: string;
  kind: 'slice' | 'dnd' | 'allowed';
  start: number;
  end: number;
  title: string;
  subtitle: string;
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
  const [selected, setSelected] = useState<BlockDetail | null>(null);

  const now = new Date();
  const cnNowMin = ((now.getUTCHours() + 8) % 24) * 60 + now.getUTCMinutes();
  const nowStr = fmtMinOfDay(cnNowMin);
  const toPct = (m: number) => `${((Math.max(0, Math.min(1440, m)) / 1440) * 100).toFixed(2)}%`;

  const { winBlocks, dndBlocks, sliceBlocks, nowSummary } = useMemo(() => {
    const wBlocks = (slots || [])
      .filter((x) => x && x.enabled !== false)
      .flatMap((x, i) =>
        expandRange(hhmmToMin(x.start), hhmmToMin(x.end)).map(([a, b], j) => ({
          key: `w-${i}-${j}`,
          kind: 'allowed' as const,
          start: a,
          end: b,
          left: toPct(a),
          width: toPct(b - a),
          title: x.label || '允许挂机时段',
          subtitle: '空闲时自动安排云端阅读',
        })),
      );

    const dBlocks = (dndSlots || [])
      .filter((x) => x && x.enabled !== false)
      .flatMap((x, i) =>
        expandRange(hhmmToMin(x.start), hhmmToMin(x.end)).map(([a, b], j) => ({
          key: `d-${i}-${j}`,
          kind: 'dnd' as const,
          start: a,
          end: b,
          left: toPct(a),
          width: toPct(b - a),
          title: x.label || '免打扰时段',
          subtitle: '此时段暂停自动挂机，留给手机阅读',
        })),
      );

    const sBlocks = (slices || [])
      .map((sl, idx) => {
        const range = sliceRange(sl);
        if (!range) return null;
        const [sm, em] = range;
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
          kind: 'slice' as const,
          start: sm,
          end: em,
          left: toPct(sm),
          width: `${Math.max(1.5, ((Math.max(0, em - sm) / 1440) * 100)).toFixed(2)}%`,
          bg,
          opacity: sl.status === 'skipped' ? 0.4 : 1,
          label: sl.book_title,
          title: `刷《${sl.book_title}》`,
          subtitle: `${fmtDurationHours(sl.planned_minutes)} · ${sl.status_label || '待执行'}`,
          status: sl.status,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    let summary = `现在 ${nowStr} · 非挂机窗口，系统静默待命`;
    const activeSlice = sBlocks.find((b) => cnNowMin >= b.start && cnNowMin <= b.end && b.status !== 'skipped');
    const activeDnd = dBlocks.find((b) => cnNowMin >= b.start && cnNowMin <= b.end);
    const activeWin = wBlocks.find((b) => cnNowMin >= b.start && cnNowMin <= b.end);
    if (activeSlice) {
      summary = `现在 ${nowStr} · ${activeSlice.title}（${fmtMinOfDay(activeSlice.start)} - ${fmtMinOfDay(activeSlice.end)}）`;
    } else if (activeDnd) {
      summary = `现在 ${nowStr} · 处于${activeDnd.title}（${fmtMinOfDay(activeDnd.start)} - ${fmtMinOfDay(activeDnd.end)}），自动挂机休眠`;
    } else if (activeWin) {
      summary = `现在 ${nowStr} · 处于${activeWin.title}（${fmtMinOfDay(activeWin.start)} - ${fmtMinOfDay(activeWin.end)}），空闲可自动刷读`;
    }

    return { winBlocks: wBlocks, dndBlocks: dBlocks, sliceBlocks: sBlocks, nowSummary: summary };
  }, [slots, dndSlots, slices, cnNowMin, nowStr]);

  return (
    <div className="space-y-2.5 pt-1">
      {/* Plain-Chinese current-time status strip */}
      <div
        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium"
        style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)' }}
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--danger)' }} />
        <span className="font-mono-num truncate">{nowSummary}</span>
      </div>

      {/* Interactive 24h strip */}
      <div
        className="relative h-9 overflow-hidden rounded-lg border"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
      >
        {winBlocks.map((b) => (
          <button
            key={b.key}
            type="button"
            title={`${fmtMinOfDay(b.start)} - ${fmtMinOfDay(b.end)} ${b.title}`}
            onClick={() => setSelected(b)}
            className="absolute top-0 bottom-0 cursor-pointer border-0 p-0"
            style={{
              left: b.left,
              width: b.width,
              backgroundColor: 'var(--accent-soft)',
              borderLeft: '1px dashed var(--accent-border)',
              borderRight: '1px dashed var(--accent-border)',
              outline: selected?.key === b.key ? '1.5px solid var(--ink-primary)' : 'none',
            }}
          />
        ))}
        {dndBlocks.map((b) => (
          <button
            key={b.key}
            type="button"
            title={`${fmtMinOfDay(b.start)} - ${fmtMinOfDay(b.end)} ${b.title}`}
            onClick={() => setSelected(b)}
            className="dnd-bg absolute top-0 bottom-0 z-[2] cursor-pointer border-0 p-0"
            style={{
              left: b.left,
              width: b.width,
              borderLeft: '1px solid rgba(220,38,38,0.32)',
              borderRight: '1px solid rgba(220,38,38,0.32)',
              outline: selected?.key === b.key ? '1.5px solid var(--ink-primary)' : 'none',
            }}
          />
        ))}
        {sliceBlocks.map((b) => (
          <button
            key={b.key}
            type="button"
            title={`${fmtMinOfDay(b.start)} - ${fmtMinOfDay(b.end)} ${b.title}`}
            onClick={() => setSelected(b)}
            className="absolute top-1.5 bottom-1.5 z-[3] flex cursor-pointer items-center overflow-hidden rounded-[5px] border-0 px-1.5 text-[10px] font-medium whitespace-nowrap text-white"
            style={{
              left: b.left,
              width: b.width,
              backgroundColor: b.bg,
              opacity: b.opacity,
              outline: selected?.key === b.key ? '1.5px solid var(--ink-primary)' : 'none',
            }}
          >
            <span className="truncate">{b.label}</span>
          </button>
        ))}
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-[5] w-[2px]"
          style={{ left: toPct(cnNowMin), backgroundColor: 'var(--danger)' }}
          title={`当前时刻 ${nowStr}`}
        />
      </div>

      {/* 24h axis */}
      <div className="font-mono-num flex justify-between text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </div>

      {/* Click-to-inspect detail pill */}
      {selected && (
        <div
          className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[12px]"
          style={{
            backgroundColor: selected.kind === 'dnd' ? 'rgba(220,38,38,0.08)' : 'var(--accent-soft)',
            borderColor: selected.kind === 'dnd' ? 'rgba(220,38,38,0.28)' : 'var(--accent-border)',
          }}
        >
          <div className="min-w-0">
            <div className="font-mono-num truncate font-semibold">
              {fmtMinOfDay(selected.start)} - {fmtMinOfDay(selected.end)} · {selected.title}
            </div>
            <div className="text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
              {selected.subtitle}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="ctrl-btn ctrl-btn-ghost h-6 w-6 shrink-0 p-0"
            aria-label="关闭明细"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Clear Chinese Legend */}
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: 'var(--accent-soft)', border: '1px dashed var(--accent)' }} />
          允许挂机
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="dnd-bg inline-block h-2.5 w-2.5 rounded-[3px]" style={{ border: '1px solid var(--danger)' }} />
          免打扰
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: 'var(--accent)' }} />
          已排书籍
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: 'var(--ok)' }} />
          已完成
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-[2px]" style={{ backgroundColor: 'var(--danger)' }} />
          现在
        </span>
      </div>
    </div>
  );
});
