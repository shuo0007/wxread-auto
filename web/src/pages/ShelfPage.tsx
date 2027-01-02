import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowsClockwise, CheckSquare, MagnifyingGlass, Play, SlidersHorizontal, Stop, X } from '@phosphor-icons/react';
import type { BookItem, TaskItem } from '../types/api';
import { api } from '../lib/api';
import { coverColor, fmtWords } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import { ListSkeleton } from '../components/Skeletons';

interface ShelfPageProps {
  books: BookItem[];
  runningTasks: TaskItem[];
  tasks: TaskItem[];
  loading: boolean;
  onQuickStart: (book: BookItem) => void;
  onStopTask: (taskId: number) => void;
  onConfigure: (book: BookItem) => void;
  onOpenDetail: (bookId: string) => void;
}

export default function ShelfPage({
  books,
  runningTasks,
  tasks,
  loading,
  onQuickStart,
  onStopTask,
  onConfigure,
  onOpenDetail,
}: ShelfPageProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const parentRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [archive, setArchive] = useState('全部');
  const [onlyUnfinished, setOnlyUnfinished] = useState(false);
  const [onlyPlanned, setOnlyPlanned] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'progress' | 'words' | 'title'>('recent');
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);

  const runningByBookId = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of runningTasks) map.set(t.book_id, t);
    return map;
  }, [runningTasks]);

  const taskByBookId = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of tasks) map.set(t.book_id, t);
    return map;
  }, [tasks]);

  const groups = useMemo(() => {
    const counts: Record<string, number> = { 全部: books.length };
    books.forEach((b) => {
      (b.archives || []).forEach((g) => {
        if (g) counts[g] = (counts[g] || 0) + 1;
      });
    });
    return Object.entries(counts);
  }, [books]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    let list = books.filter((b) => {
      if (archive !== '全部' && !(b.archives || []).includes(archive)) return false;
      if (onlyUnfinished && Boolean(b.is_finished)) return false;
      if (onlyPlanned && !taskByBookId.has(b.book_id)) return false;
      if (!q) return true;
      return b.title.toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q);
    });
    if (sortBy === 'progress') {
      list = list.slice().sort((a, b) => Number(b.progress_pct ?? b.progress ?? 0) - Number(a.progress_pct ?? a.progress ?? 0));
    } else if (sortBy === 'words') {
      list = list.slice().sort((a, b) => Number(b.total_words || 0) - Number(a.total_words || 0));
    } else if (sortBy === 'title') {
      list = list.slice().sort((a, b) => a.title.localeCompare(b.title, 'zh'));
    }
    return list;
  }, [books, deferredQuery, archive, onlyUnfinished, onlyPlanned, taskByBookId, sortBy]);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 82,
    overscan: 8,
  });

  const handleSync = async () => {
    setSyncing(true);
    try {
      const nextBooks = await api.syncShelf();
      qc.setQueryData(queryKeys.books, nextBooks);
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.show(`书架同步完成，共 ${nextBooks.length} 本`, 'ok');
    } catch (err) {
      toast.show((err as Error).message || '同步失败', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleQuickStartClick = async (b: BookItem) => {
    setStartingId(b.book_id);
    try {
      await onQuickStart(b);
    } finally {
      setStartingId(null);
    }
  };

  const toggleSelect = (bookId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  const handleBatchSubmit = async () => {
    if (selectedIds.size === 0) return;
    setBatchSubmitting(true);
    try {
      const r = await api.batchAddSmartPlan({
        book_ids: Array.from(selectedIds),
        target_minutes: 60,
        words_per_hour: 4.0,
        in_smart_plan: true,
      });
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      toast.show(`已批量加入自动排程池（新建 ${r.created} 本，更新 ${r.updated} 本）`, 'ok');
      setBatchMode(false);
      setSelectedIds(new Set());
    } catch (err) {
      toast.show((err as Error).message || '批量入池失败', 'error');
    } finally {
      setBatchSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-3.5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <MagnifyingGlass
            size={15}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
            style={{ color: 'var(--ink-tertiary)' }}
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索书名或作者..."
            className="ctrl-input pr-8 pl-8"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-1"
              style={{ color: 'var(--ink-tertiary)' }}
              aria-label="清空搜索"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="ctrl-input w-auto min-w-[110px]"
          aria-label="排序方式"
        >
          <option value="recent">最近同步</option>
          <option value="progress">阅读进度</option>
          <option value="words">全书字数</option>
          <option value="title">书名排序</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setBatchMode((v) => {
              if (v) setSelectedIds(new Set());
              return !v;
            });
          }}
          className={`ctrl-btn h-[36px] px-3 ${batchMode ? 'ctrl-btn-primary' : 'ctrl-btn-secondary'}`}
        >
          <CheckSquare size={14} />
          {batchMode ? '退出批量' : '批量入池'}
        </button>
        <button
          type="button"
          disabled={syncing}
          onClick={handleSync}
          className="ctrl-btn ctrl-btn-primary h-[36px] px-3.5"
        >
          <ArrowsClockwise size={14} className={syncing ? 'animate-spin' : ''} />
          {syncing ? '同步中' : '同步书架'}
        </button>
      </div>

      {/* Horizontal quick + WeRead archive filter chips */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => {
            setArchive('全部');
            setOnlyUnfinished(false);
            setOnlyPlanned(false);
          }}
          className="shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[12px] font-medium transition-colors"
          style={{
            backgroundColor: archive === '全部' && !onlyUnfinished && !onlyPlanned ? 'var(--ink-primary)' : 'var(--bg-surface)',
            color: archive === '全部' && !onlyUnfinished && !onlyPlanned ? 'var(--bg-canvas)' : 'var(--ink-secondary)',
            borderColor: archive === '全部' && !onlyUnfinished && !onlyPlanned ? 'var(--ink-primary)' : 'var(--border-hairline)',
          }}
        >
          全部 ({books.length})
        </button>
        <button
          type="button"
          onClick={() => setOnlyUnfinished((v) => !v)}
          className="shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[12px] font-medium transition-colors"
          style={{
            backgroundColor: onlyUnfinished ? 'var(--accent)' : 'var(--bg-surface)',
            color: onlyUnfinished ? '#fff' : 'var(--ink-secondary)',
            borderColor: onlyUnfinished ? 'var(--accent)' : 'var(--border-hairline)',
          }}
        >
          未读完
        </button>
        <button
          type="button"
          onClick={() => setOnlyPlanned((v) => !v)}
          className="shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[12px] font-medium transition-colors"
          style={{
            backgroundColor: onlyPlanned ? 'var(--accent)' : 'var(--bg-surface)',
            color: onlyPlanned ? '#fff' : 'var(--ink-secondary)',
            borderColor: onlyPlanned ? 'var(--accent)' : 'var(--border-hairline)',
          }}
        >
          已建计划
        </button>
        {groups
          .filter(([name]) => name !== '全部')
          .map(([name, count]) => {
            const active = archive === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => setArchive(active ? '全部' : name)}
                className="shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-surface)',
                  color: active ? 'var(--bg-canvas)' : 'var(--ink-secondary)',
                  borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                }}
              >
                {name} ({count})
              </button>
            );
          })}
      </div>

      {batchMode && (
        <div
          className="surface flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
          style={{ borderColor: 'var(--accent)' }}
        >
          <span className="font-mono-num text-[12.5px] font-semibold">已选 {selectedIds.size} 本书</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (selectedIds.size === filtered.length && filtered.length > 0) {
                  setSelectedIds(new Set());
                } else {
                  setSelectedIds(new Set(filtered.map((b) => b.book_id)));
                }
              }}
              className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[12px]"
            >
              {selectedIds.size === filtered.length && filtered.length > 0 ? '清空已选' : '全选当前'}
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0 || batchSubmitting}
              onClick={handleBatchSubmit}
              className="ctrl-btn ctrl-btn-primary h-7 px-3 text-[12px]"
            >
              {batchSubmitting ? '提交中...' : '加入自动排程池'}
            </button>
          </div>
        </div>
      )}

      {/* Virtualized book list */}
      {loading && books.length === 0 ? (
        <ListSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <div className="surface px-5 py-12 text-center">
          <p className="m-0 text-[13.5px]" style={{ color: 'var(--ink-secondary)' }}>
            {books.length ? '没有匹配当前筛选条件的书籍' : '书架暂无缓存书籍，请点击同步书架'}
          </p>
        </div>
      ) : (
        <div
          ref={parentRef}
          className="surface overflow-y-auto"
          style={{ maxHeight: 'calc(100dvh - 230px)', minHeight: 320 }}
        >
          <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const b = filtered[vRow.index];
              const isFin = Boolean(b.is_finished);
              const pr = isFin ? 100 : Math.max(0, Math.min(100, Number(b.progress_pct ?? b.progress ?? 0)));
              const busy = startingId === b.book_id;
              const runningTask = runningByBookId.get(b.book_id);
              const plannedTask = taskByBookId.get(b.book_id);
              const checked = selectedIds.has(b.book_id);
              return (
                <div
                  key={b.book_id}
                  onClick={() => (batchMode ? toggleSelect(b.book_id) : onOpenDetail(b.book_id))}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                    borderBottom: vRow.index === filtered.length - 1 ? 'none' : '1px solid var(--border-hairline)',
                  }}
                  className="flex cursor-pointer items-center gap-3 px-4 transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  {batchMode && (
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(b.book_id)}
                      onClick={(e) => e.stopPropagation()}
                      className="h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent)]"
                      aria-label={`选择 ${b.title}`}
                    />
                  )}
                  {/* Cover */}
                  <div
                    className="relative h-[56px] w-[40px] shrink-0 overflow-hidden rounded-md"
                    style={{ backgroundColor: coverColor(b.book_id) }}
                  >
                    <span className="absolute inset-0 flex items-center justify-center text-[14px] font-semibold text-white">
                      {(b.title || '书').slice(0, 1)}
                    </span>
                    {b.cover_url && (
                      <img
                        src={b.cover_url}
                        alt={b.title}
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                        className="relative z-[2] h-full w-full object-cover"
                      />
                    )}
                  </div>

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {runningTask && (
                        <span className="live-dot h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--ok)' }} />
                      )}
                      <span className="truncate text-[13.5px] font-semibold">{b.title}</span>
                      {plannedTask && !runningTask && (
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          已排
                        </span>
                      )}
                      {isFin && (
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: 'var(--ok-soft)', color: 'var(--ok)' }}
                        >
                          已读完
                        </span>
                      )}
                    </div>
                    <div className="font-mono-num mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      {b.author || '未知作者'} · {fmtWords(b.total_words)}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="gpu-progress-track max-w-[150px]">
                        <div
                          className="gpu-progress-fill"
                          style={{
                            transform: `scaleX(${(pr / 100).toFixed(3)})`,
                            backgroundColor: isFin ? 'var(--ok)' : 'var(--accent)',
                          }}
                        />
                      </div>
                      <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                        {pr.toFixed(0)}%
                      </span>
                    </div>
                  </div>

                  {/* Slim Actions */}
                  {!batchMode && (
                    <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {runningTask ? (
                        <button
                          type="button"
                          onClick={() => onStopTask(runningTask.id)}
                          className="ctrl-btn ctrl-btn-danger h-7 px-2.5 text-[12px]"
                        >
                          <Stop size={11} weight="fill" />
                          停止
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleQuickStartClick(b)}
                          className="ctrl-btn ctrl-btn-primary h-7 px-2.5 text-[12px]"
                        >
                          <Play size={11} weight="fill" />
                          {busy ? '...' : '开刷'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onConfigure(b)}
                        className="ctrl-btn ctrl-btn-secondary h-7 w-7 p-0 sm:w-auto sm:px-2.5 sm:text-[12px]"
                        aria-label="精细配置"
                      >
                        <SlidersHorizontal size={13} />
                        <span className="hidden sm:inline">配置</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
