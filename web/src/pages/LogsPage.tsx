import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { DownloadSimple, Trash } from '@phosphor-icons/react';
import { api, downloadProtectedFile } from '../lib/api';
import { fmtSecHours, fmtShortTime, fmtWords } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import { StatusBadge } from '../components/StatusBadge';
import { ListSkeleton } from '../components/Skeletons';

const FILTERS = [
  ['all', '全部'],
  ['running', '刷读中'],
  ['completed', '已完成'],
  ['failed', '执行失败'],
  ['stopped', '已停止'],
  ['interrupted', '已中断'],
] as const;

export default function LogsPage({ onOpenBookDetail }: { onOpenBookDetail?: (bookId: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const parentRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<string>('all');
  const [busy, setBusy] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const { data: logs = [], isLoading } = useQuery({
    queryKey: queryKeys.logs(status),
    queryFn: ({ signal }) => api.logs(status, signal),
  });

  const rowVirtualizer = useVirtualizer({
    count: logs.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 62,
    overscan: 8,
  });

  const handleExport = async () => {
    setBusy(true);
    try {
      await downloadProtectedFile('/logs/export', 'weread-run-logs.csv');
      toast.show('CSV 已开始下载', 'ok');
    } catch (err) {
      toast.show((err as Error).message || '导出失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    try {
      const r = await api.clearLogs();
      toast.show(`已清除 ${r.cleared || 0} 条执行记录`, 'ok');
      qc.invalidateQueries({ queryKey: ['logs'] });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '清除失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {FILTERS.map(([k, lbl]) => {
            const active = status === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setStatus(k)}
                className="shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-surface)',
                  color: active ? 'var(--bg-canvas)' : 'var(--ink-secondary)',
                  borderColor: active ? 'var(--ink-primary)' : 'var(--border-hairline)',
                }}
              >
                {lbl}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" disabled={busy} onClick={handleExport} className="ctrl-btn ctrl-btn-secondary h-8 px-3 text-[12px]">
            <DownloadSimple size={14} />
            导出 CSV
          </button>
          <button
            type="button"
            disabled={busy || logs.length === 0}
            onClick={() => setConfirmClearOpen(true)}
            className="ctrl-btn ctrl-btn-danger h-8 px-3 text-[12px]"
          >
            <Trash size={14} />
            清除记录
          </button>
        </div>
      </div>

      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : logs.length === 0 ? (
        <div className="surface px-5 py-12 text-center text-[13px]" style={{ color: 'var(--ink-tertiary)' }}>
          暂无符合条件的执行记录
        </div>
      ) : (
        <div
          ref={parentRef}
          className="surface overflow-y-auto"
          style={{ maxHeight: 'calc(100dvh - 210px)', minHeight: 280 }}
        >
          <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const l = logs[vRow.index];
              return (
                  <div
                    key={l.id}
                    onClick={() => l.book_id && onOpenBookDetail?.(l.book_id)}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                      borderBottom: vRow.index === logs.length - 1 ? 'none' : '1px solid var(--border-hairline)',
                    }}
                    className="flex cursor-pointer items-center justify-between gap-3 px-4 hover:bg-[var(--bg-subtle)]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-medium">{l.book_title || l.book_id}</div>
                      <div className="font-mono-num truncate text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        {fmtShortTime(l.started_at)}
                        {l.trigger_source_label ? ` · ${l.trigger_source_label}` : ''}
                        {l.words_advanced ? ` · +${fmtWords(l.words_advanced)}` : ''}
                        {l.error_msg ? ` · ${l.error_msg}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="font-mono-num text-[12.5px] font-medium">{fmtSecHours(l.actual_seconds)}</span>
                      <StatusBadge status={l.status} fallback={l.status_label} />
                    </div>
                  </div>
              );
            })}
          </div>
        </div>
      )}

      {confirmClearOpen && (
        <div
          className="fixed inset-0 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          style={{ zIndex: 'var(--z-modal)' }}
          onClick={() => setConfirmClearOpen(false)}
        >
          <div
            className="surface w-full max-w-[360px] p-5"
            style={{ boxShadow: 'var(--shadow-popover)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="m-0 text-[15px] font-semibold">清除全部执行记录</h3>
            <p className="mt-2 mb-4 text-[13px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              确定清空本地保存的全部执行记录吗？微信读书云端已同步的阅读时长不受影响。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="ctrl-btn ctrl-btn-secondary h-8 px-3 text-[12.5px]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setConfirmClearOpen(false);
                  await handleClear();
                }}
                className="ctrl-btn ctrl-btn-danger h-8 px-3 text-[12.5px]"
              >
                确认清除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
