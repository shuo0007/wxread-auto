import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Play, SlidersHorizontal, X } from '@phosphor-icons/react';
import type { BookItem, TaskItem } from '../types/api';
import { api } from '../lib/api';
import { coverColor, fmtHoursBar, fmtSecHours, fmtShortTime, fmtWords, isTaskActive } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import { StatusBadge } from './StatusBadge';

interface BookDetailDrawerProps {
  bookId: string | null;
  onClose: () => void;
  onQuickStart: (book: BookItem) => void;
  onConfigure: (book: BookItem, existingTask?: TaskItem) => void;
}

function fmtTimeRange(startIso?: string, endIso?: string): string {
  const s = fmtShortTime(startIso);
  if (endIso) {
    const e = fmtShortTime(endIso);
    if (e.length >= 16) return `${s} - ${e.slice(11, 16)}`;
  }
  return s;
}

export function BookDetailDrawer({ bookId, onClose, onQuickStart, onConfigure }: BookDetailDrawerProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const [marking, setMarking] = useState(false);

  const detailQ = useQuery({
    queryKey: ['book-detail', bookId],
    queryFn: () => api.bookDetail(bookId!, 100),
    enabled: Boolean(bookId),
  });

  useEffect(() => {
    if (!bookId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bookId, onClose]);

  const handleToggleFinish = async (finished: boolean) => {
    if (!bookId) return;
    setMarking(true);
    try {
      const r = await api.markBookFinish(bookId, finished, true);
      toast.show(
        finished
          ? r.official_synced
            ? '已设为已读完并同步微信读书'
            : '已本地设为已读完并停刷该书计划'
          : '已取消已读完状态',
        'ok',
      );
      qc.invalidateQueries({ queryKey: ['book-detail', bookId] });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.books });
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
    } catch (err) {
      toast.show((err as Error).message || '操作失败', 'error');
    } finally {
      setMarking(false);
    }
  };

  const detail = detailQ.data;
  const book = detail?.book;
  const sum = detail?.summary;
  const mainTask = detail?.tasks?.[0];
  const isFin = Boolean(book?.is_finished);
  const pct = isFin ? 100 : Math.max(0, Math.min(100, Number(book?.progress_pct ?? book?.progress ?? 0)));

  return (
    <AnimatePresence>
      {bookId && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 flex items-end justify-end bg-black/45 backdrop-blur-[2px] lg:items-stretch"
          style={{ zIndex: 'var(--z-sheet)' }}
        >
          <m.aside
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t lg:max-h-full lg:w-[480px] lg:rounded-none lg:border-t-0 lg:border-l"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3.5">
              <h2 className="m-0 truncate text-[15px] font-semibold tracking-tight">
                {book?.title || '书籍详情与刷读记录'}
              </h2>
              <button type="button" onClick={onClose} className="ctrl-btn ctrl-btn-ghost h-8 w-8 p-0" aria-label="关闭">
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {detailQ.isLoading ? (
                <div className="py-12 text-center text-[13px]" style={{ color: 'var(--ink-tertiary)' }}>
                  正在加载书籍详情与刷读记录...
                </div>
              ) : detailQ.isError || !book || !sum ? (
                <div className="py-12 text-center text-[13px]" style={{ color: 'var(--danger)' }}>
                  加载失败，请稍后重试
                </div>
              ) : (
                <>
                  {/* Book Overview */}
                  <div className="flex items-start gap-3.5">
                    <div
                      className="relative h-[74px] w-[52px] shrink-0 overflow-hidden rounded-md"
                      style={{ backgroundColor: coverColor(book.book_id) }}
                    >
                      <span className="absolute inset-0 flex items-center justify-center text-[16px] font-semibold text-white">
                        {(book.title || '书').slice(0, 1)}
                      </span>
                      {book.cover_url && (
                        <img
                          src={book.cover_url}
                          alt={book.title}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="relative z-[2] h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[15px] font-semibold">{book.title}</span>
                        {isFin && (
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                            style={{ backgroundColor: 'var(--ok-soft)', color: 'var(--ok)' }}
                          >
                            已读完
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num mt-0.5 truncate text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                        {book.author || '未知作者'} · {fmtWords(book.total_words)}
                        {book.chapter_count ? ` · 共${book.chapter_count}章` : ''}
                      </div>
                      <div className="mt-2.5 flex items-center gap-2">
                        <div className="gpu-progress-track flex-1">
                          <div
                            className="gpu-progress-fill"
                            style={{
                              transform: `scaleX(${(pct / 100).toFixed(3)})`,
                              backgroundColor: isFin ? 'var(--ok)' : 'var(--accent)',
                            }}
                          />
                        </div>
                        <span className="font-mono-num text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                          {pct.toFixed(1)}%
                          {book.current_chapter_idx ? ` · 第${book.current_chapter_idx}章` : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 4-Cell Hours Summary */}
                  <div className="surface-subtle grid grid-cols-4 gap-2 p-3">
                    <div>
                      <div className="text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        累计刷读
                      </div>
                      <div className="font-mono-num mt-0.5 text-[14px] font-semibold">
                        {fmtHoursBar(sum.total_seconds)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        云端时长
                      </div>
                      <div className="font-mono-num mt-0.5 text-[14px] font-semibold">
                        {fmtHoursBar(sum.cloud_reading_seconds)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        刷读次数
                      </div>
                      <div className="font-mono-num mt-0.5 text-[14px] font-semibold">{sum.total_sessions} 次</div>
                    </div>
                    <div>
                      <div className="text-[10.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        预计还需
                      </div>
                      <div className="font-mono-num mt-0.5 text-[14px] font-semibold">
                        {isFin ? '已读完' : sum.remaining_hours > 0 ? `${sum.remaining_hours.toFixed(1)}h` : '-'}
                      </div>
                    </div>
                  </div>

                  {/* Compact Action Bar */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={Boolean(mainTask && isTaskActive(mainTask.status))}
                      onClick={() => onQuickStart(book)}
                      className="ctrl-btn ctrl-btn-primary h-8 text-[12px]"
                    >
                      <Play size={12} weight="fill" />
                      {mainTask && isTaskActive(mainTask.status) ? '刷读中' : '直接开刷'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onConfigure(book, mainTask);
                      }}
                      className="ctrl-btn ctrl-btn-secondary h-8 text-[12px]"
                    >
                      <SlidersHorizontal size={13} />
                      配置速度
                    </button>
                    <button
                      type="button"
                      disabled={marking}
                      onClick={() => handleToggleFinish(!isFin)}
                      className="ctrl-btn ctrl-btn-secondary h-8 text-[12px]"
                      style={{ color: isFin ? 'var(--ink-secondary)' : 'var(--ok)' }}
                    >
                      <CheckCircle size={13} />
                      {isFin ? '取消已读完' : '设为已读完'}
                    </button>
                  </div>

                  {/* Detailed Per-Book Reading History */}
                  <div className="hairline-t pt-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[13px] font-semibold">详细刷读记录 ({detail.logs.length})</span>
                      {sum.total_words_advanced > 0 && (
                        <span className="font-mono-num text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                          累计推进 {fmtWords(sum.total_words_advanced)}
                        </span>
                      )}
                    </div>

                    {detail.logs.length === 0 ? (
                      <div className="py-8 text-center text-[12.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        本书暂无刷读记录，点击上方按钮开始记录
                      </div>
                    ) : (
                      <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                        {detail.logs.map((l) => {
                          const hasChap = Boolean(l.start_chapter_idx && l.end_chapter_idx);
                          const hasProg = Boolean(l.start_progress_pct || l.end_progress_pct);
                          return (
                            <div key={l.id} className="space-y-1.5 py-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono-num text-[12.5px] font-medium">
                                  {fmtTimeRange(l.started_at, l.ended_at)}
                                </span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono-num text-[12.5px] font-semibold">
                                    {fmtSecHours(l.actual_seconds)}
                                  </span>
                                  <StatusBadge status={l.status} fallback={l.status_label} />
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-1.5 text-[11px]">
                                <span
                                  className="rounded px-1.5 py-0.5"
                                  style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
                                >
                                  {l.trigger_source_label || '手动开刷'}
                                </span>
                                {l.rounds > 0 && (
                                  <span
                                    className="font-mono-num rounded px-1.5 py-0.5"
                                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
                                  >
                                    {l.rounds} 轮心跳
                                  </span>
                                )}
                                {(l.words_per_hour || 0) > 0 && (
                                  <span
                                    className="font-mono-num rounded px-1.5 py-0.5"
                                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
                                  >
                                    {Number(l.words_per_hour).toFixed(1)} 万字/时
                                  </span>
                                )}
                                {(l.words_advanced || 0) > 0 && (
                                  <span
                                    className="font-mono-num rounded px-1.5 py-0.5"
                                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                                  >
                                    +{fmtWords(l.words_advanced)}
                                  </span>
                                )}
                                {hasChap && (
                                  <span
                                    className="font-mono-num rounded px-1.5 py-0.5"
                                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
                                  >
                                    第{l.start_chapter_idx}章 {'->'} 第{l.end_chapter_idx}章
                                  </span>
                                )}
                                {hasProg && (
                                  <span
                                    className="font-mono-num rounded px-1.5 py-0.5"
                                    style={{ backgroundColor: 'var(--ok-soft)', color: 'var(--ok)' }}
                                  >
                                    {Number(l.start_progress_pct || 0).toFixed(1)}% {'->'}{' '}
                                    {Number(l.end_progress_pct || 0).toFixed(1)}%
                                  </span>
                                )}
                              </div>
                              {l.end_chapter_title && (
                                <div className="truncate text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                                  读至：{l.end_chapter_title}
                                </div>
                              )}
                              {l.error_msg && (
                                <div className="text-[11.5px]" style={{ color: 'var(--danger)' }}>
                                  {l.error_msg}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </m.aside>
        </m.div>
      )}
    </AnimatePresence>
  );
}
