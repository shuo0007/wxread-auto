import { useEffect } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ClockCountdown, X } from '@phosphor-icons/react';

const PAUSE_OPTIONS = [
  { minutes: 30, title: '暂停 30 分钟', desc: '短时手机阅读，到点自动恢复' },
  { minutes: 60, title: '暂停 1 小时', desc: '适合通勤或午休看书' },
  { minutes: 120, title: '暂停 2 小时', desc: '晚间沉浸手读，互不打扰' },
  { minutes: 0, title: '一直暂停直到我恢复', desc: '需你手动点击「恢复挂机」' },
];

interface PauseDurationSheetProps {
  open: boolean;
  onClose: () => void;
  onSelect: (minutes: number) => void;
}

export function PauseDurationSheet({ open, onClose, onSelect }: PauseDurationSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          style={{ zIndex: 'var(--z-sheet)' }}
        >
          <m.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] rounded-t-2xl border p-5 pb-7 sm:rounded-xl sm:pb-5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="mb-1 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClockCountdown size={18} style={{ color: 'var(--accent)' }} />
                <h3 className="m-0 text-[15px] font-semibold tracking-tight">选择暂停挂机时长</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="ctrl-btn ctrl-btn-ghost h-8 w-8 p-0"
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <p className="mt-0 mb-4 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
              暂停期间云端不会上报阅读时长，已排程进度完整保留。
            </p>
            <div className="flex flex-col gap-1.5">
              {PAUSE_OPTIONS.map((opt) => (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelect(opt.minutes);
                  }}
                  className="flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-3.5 py-2.5 text-left transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--bg-subtle)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--bg-surface)';
                  }}
                >
                  <span className="text-[13px] font-medium">{opt.title}</span>
                  <span className="text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    {opt.desc}
                  </span>
                </button>
              ))}
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
