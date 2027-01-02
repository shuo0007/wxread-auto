import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  ArrowsClockwise,
  BookOpen,
  CalendarBlank,
  ChartBar,
  ClockCounterClockwise,
  Gear,
  MagnifyingGlass,
  Moon,
  Pause,
  Play,
  QrCode,
  Sun,
} from '@phosphor-icons/react';
import type { BookItem } from '../types/api';

export type NavTab = 'dashboard' | 'shelf' | 'schedule' | 'logs' | 'settings';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  books: BookItem[];
  theme: 'light' | 'dark';
  isMuted: boolean;
  onSwitchTab: (tab: NavTab) => void;
  onQuickStartBook: (book: BookItem) => void;
  onToggleTheme: () => void;
  onSyncShelf: () => void;
  onOpenQr: () => void;
  onOpenPause: () => void;
  onResume: () => void;
}

/**
 * Desktop-only (>=1024px fine-pointer) Command Palette.
 * Never mounted or hinted on mobile touch screens.
 */
export default function CommandPalette({
  open,
  onClose,
  books,
  theme,
  isMuted,
  onSwitchTab,
  onQuickStartBook,
  onToggleTheme,
  onSyncShelf,
  onOpenQr,
  onOpenPause,
  onResume,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const matchedBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return books.slice(0, 5);
    return books
      .filter((b) => b.title.toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q))
      .slice(0, 8);
  }, [books, query]);

  const actions = [
    {
      id: 'pause',
      label: isMuted ? '恢复云端自动挂机' : '暂停挂机（选择时长）',
      icon: isMuted ? Play : Pause,
      run: () => (isMuted ? onResume() : onOpenPause()),
    },
    { id: 'sync', label: '同步微信读书书架', icon: ArrowsClockwise, run: onSyncShelf },
    { id: 'qr', label: '微信扫码登录 / 续期', icon: QrCode, run: onOpenQr },
    {
      id: 'theme',
      label: theme === 'dark' ? '切换至浅色模式' : '切换至深色模式',
      icon: theme === 'dark' ? Sun : Moon,
      run: onToggleTheme,
    },
    { id: 'tab-dash', label: '前往总览看板', icon: ChartBar, run: () => onSwitchTab('dashboard') },
    { id: 'tab-shelf', label: '前往我的书架', icon: BookOpen, run: () => onSwitchTab('shelf') },
    { id: 'tab-sched', label: '前往自动排程', icon: CalendarBlank, run: () => onSwitchTab('schedule') },
    { id: 'tab-logs', label: '前往执行记录', icon: ClockCounterClockwise, run: () => onSwitchTab('logs') },
    { id: 'tab-set', label: '前往账号与设置', icon: Gear, run: () => onSwitchTab('settings') },
  ];

  const q = query.trim().toLowerCase();
  const filteredActions = q ? actions.filter((a) => a.label.toLowerCase().includes(q)) : actions;

  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 flex items-start justify-center bg-black/45 px-4 pt-[14vh] backdrop-blur-[2px]"
          style={{ zIndex: 'var(--z-sheet)' }}
        >
          <m.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] overflow-hidden rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="hairline-b flex items-center gap-2.5 px-4 py-3">
              <MagnifyingGlass size={17} style={{ color: 'var(--ink-tertiary)' }} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索书名一键开刷，或输入操作..."
                className="w-full border-0 bg-transparent text-[14px] outline-none"
                style={{ color: 'var(--ink-primary)' }}
              />
            </div>

            <div className="max-h-[380px] overflow-y-auto p-2">
              {matchedBooks.length > 0 && (
                <div className="mb-2">
                  <div className="px-2.5 py-1 text-[11px] font-medium" style={{ color: 'var(--ink-tertiary)' }}>
                    书架快速开刷
                  </div>
                  {matchedBooks.map((b) => (
                    <button
                      key={b.book_id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onQuickStartBook(b);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-[var(--bg-subtle)]"
                      style={{ color: 'var(--ink-primary)' }}
                    >
                      <span className="truncate font-medium">{b.title}</span>
                      <span className="shrink-0 text-[11.5px]" style={{ color: 'var(--accent)' }}>
                        直接开刷
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {filteredActions.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-medium" style={{ color: 'var(--ink-tertiary)' }}>
                    快捷操作
                  </div>
                  {filteredActions.map((act) => {
                    const Icon = act.icon;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          act.run();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-[var(--bg-subtle)]"
                        style={{ color: 'var(--ink-primary)' }}
                      >
                        <Icon size={15} style={{ color: 'var(--ink-secondary)' }} />
                        <span>{act.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {matchedBooks.length === 0 && filteredActions.length === 0 && (
                <div className="py-8 text-center text-[13px]" style={{ color: 'var(--ink-tertiary)' }}>
                  没有匹配的书籍或操作
                </div>
              )}
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
