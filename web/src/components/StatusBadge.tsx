import { getStatusMeta } from '../lib/format';

export function StatusBadge({ status, fallback }: { status?: string; fallback?: string }) {
  const meta = getStatusMeta(status, fallback);
  const styleMap = {
    ok: { bg: 'var(--ok-soft)', color: 'var(--ok)' },
    run: { bg: 'var(--accent-soft)', color: 'var(--accent)' },
    warn: { bg: 'var(--warn-soft)', color: 'var(--warn)' },
    err: { bg: 'var(--danger-soft)', color: 'var(--danger)' },
    muted: { bg: 'var(--bg-subtle)', color: 'var(--ink-secondary)' },
  }[meta.tone];

  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
      style={{ backgroundColor: styleMap.bg, color: styleMap.color }}
    >
      {meta.label}
    </span>
  );
}
