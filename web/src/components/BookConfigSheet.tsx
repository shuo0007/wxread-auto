import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowsClockwise, Calculator, X } from '@phosphor-icons/react';
import type { BookItem, ChapterItem, TaskItem } from '../types/api';
import { api } from '../lib/api';
import { defaultOnceRunAt, estimatePlanLocal, fmtWords } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';

export interface BookConfigTarget {
  book?: BookItem;
  task?: TaskItem;
  runImmediately?: boolean;
}

interface BookConfigSheetProps {
  target: BookConfigTarget | null;
  onClose: () => void;
  onSaved?: (startedImmediately: boolean) => void;
}

export function BookConfigSheet({ target, onClose, onSaved }: BookConfigSheetProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const editTask = target?.task;
  const book = target?.book;
  const bookId = String(editTask?.book_id ?? book?.book_id ?? '');
  const bookTitle = editTask?.book_title ?? book?.title ?? bookId;

  const [totalWords, setTotalWords] = useState(0);
  const [readWords, setReadWords] = useState(0);
  const [wph, setWph] = useState(4.0);
  const [daysInput, setDaysInput] = useState('');
  const [minutes, setMinutes] = useState(45);
  const [mode, setMode] = useState<'immediate' | 'manual' | 'daily' | 'once'>('immediate');
  const [dailyTime, setDailyTime] = useState('08:30');
  const [runAt, setRunAt] = useState('');
  const [jitter, setJitter] = useState(5);
  const [syncMode, setSyncMode] = useState('cloud_latest');
  const [onFinish, setOnFinish] = useState('mark_stop');
  const [inSmartPlan, setInSmartPlan] = useState(false);
  const [weight, setWeight] = useState(10);
  const [priority, setPriority] = useState(100);
  const [chapterUid, setChapterUid] = useState(0);
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [loadingChaps, setLoadingChaps] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    const t = target.task;
    const b = target.book;
    const tw = Number(t?.total_words ?? b?.total_words ?? 0);
    const pct = Number(t?.progress_pct ?? b?.progress_pct ?? b?.progress ?? 0);
    const rw = t ? Math.max(0, tw - Number(t.remaining_words || 0)) : tw > 0 ? Math.round((tw * Math.min(100, pct)) / 100) : 0;
    setTotalWords(tw);
    setReadWords(rw);
    setWph(Number(t?.words_per_hour || 4.0));
    setDaysInput(t?.target_finish_days ? String(t.target_finish_days) : '');
    setMinutes(Number(t?.target_minutes || 45));
    if (t) {
      setMode((t.schedule_type as 'manual' | 'daily' | 'once') || 'daily');
      const parts = String(t.cron_expr || '0 8 * * *').split(/\s+/);
      setDailyTime(`${String(parts[1] || '8').padStart(2, '0')}:${String(parts[0] || '0').padStart(2, '0')}`);
      setRunAt(t.run_at || '');
      setJitter(Number(t.jitter_minutes ?? 5));
      setSyncMode(t.progress_sync_mode || 'cloud_latest');
      setOnFinish(t.on_finish_action || 'mark_stop');
      setInSmartPlan(Boolean(t.in_smart_plan));
      setWeight(Number(t.weight || 10));
      setPriority(Number(t.priority || 100));
      setChapterUid(Number(t.current_chapter_uid || 0));
    } else {
      setMode(target.runImmediately === false ? 'daily' : 'immediate');
      setDailyTime('08:30');
      setRunAt('');
      setJitter(5);
      setSyncMode('cloud_latest');
      setOnFinish('mark_stop');
      setInSmartPlan(false);
      setWeight(10);
      setPriority(100);
      setChapterUid(0);
    }
  }, [target]);

  useEffect(() => {
    if (!target || !bookId) return;
    let alive = true;
    setLoadingChaps(true);
    api
      .chapters(bookId, false)
      .then((chs) => {
        if (alive) setChapters(chs);
      })
      .catch(() => {
        if (alive) setChapters([]);
      })
      .finally(() => {
        if (alive) setLoadingChaps(false);
      });
    return () => {
      alive = false;
    };
  }, [target, bookId]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  const handleAnalyze = async () => {
    if (!bookId) return;
    setAnalyzing(true);
    try {
      const r = await api.analyzeBook(bookId);
      setTotalWords(r.total_words);
      setReadWords(r.read_words);
      toast.show(`已测字数：${fmtWords(r.total_words)}（已读 ${r.progress_pct.toFixed(1)}%）`, 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.books });
    } catch (err) {
      toast.show((err as Error).message || '字数分析失败', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleRefreshChapters = async () => {
    if (!bookId) return;
    setLoadingChaps(true);
    try {
      const chs = await api.chapters(bookId, true);
      setChapters(chs);
      toast.show(`目录已刷新，共 ${chs.length} 章`, 'ok');
    } catch (err) {
      toast.show((err as Error).message || '刷新目录失败', 'error');
    } finally {
      setLoadingChaps(false);
    }
  };

  const est = estimatePlanLocal({
    totalWords,
    readWords,
    wph,
    dailyMin: Math.max(15, minutes),
  });

  const handleDaysChange = (val: string) => {
    setDaysInput(val);
    const d = Math.max(0, Math.round(Number(val || 0)));
    if (d > 0 && totalWords > 0) {
      const rev = estimatePlanLocal({ totalWords, readWords, days: d, dailyMin: Math.max(15, minutes) });
      setWph(rev.wordsPerHour);
    }
  };

  const handleSubmit = async () => {
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) {
      toast.show('阅读时长需在 1 到 600 分钟之间', 'error');
      return;
    }
    if (mode === 'once') {
      if (!runAt) {
        toast.show('请选择单次执行时间', 'error');
        return;
      }
      if (Date.parse(runAt) <= Date.now()) {
        toast.show('单次执行时间必须晚于当前时间', 'error');
        return;
      }
    }

    setSaving(true);
    try {
      const [hh, mm] = (dailyTime || '08:30').split(':');
      const body: Record<string, unknown> = {
        target_minutes: Math.round(minutes),
        schedule_type: mode === 'immediate' ? 'manual' : mode,
        cron_expr: `${Number(mm || 0)} ${Number(hh || 8)} * * *`,
        run_at: mode === 'once' ? runAt : '',
        jitter_minutes: Math.max(0, Math.min(60, Math.round(jitter))),
        current_chapter_uid: chapterUid,
        words_per_hour: Math.max(0.3, Math.min(50, Number(wph.toFixed(2)))),
        target_finish_days: Math.max(0, Math.round(Number(daysInput || 0))),
        progress_sync_mode: syncMode,
        on_finish_action: onFinish,
        auto_mark_finish: true,
        in_smart_plan: inSmartPlan,
        weight: Math.max(1, Math.min(100, Math.round(weight))),
        priority: Math.max(1, Math.min(9999, Math.round(priority))),
      };

      if (editTask) {
        if (mode === 'once' && !editTask.enabled && runAt !== editTask.run_at) {
          body.enabled = true;
        }
        await api.updateTask(editTask.id, body);
        toast.show('阅读计划已更新', 'ok');
        qc.invalidateQueries({ queryKey: queryKeys.tasks });
        qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
        onClose();
        onSaved?.(false);
      } else {
        body.book_id = bookId;
        body.book_title = bookTitle;
        const created = await api.createTask(body);
        if (mode === 'immediate' && created?.id) {
          await api.startTask(created.id);
          toast.show(`已开始挂机《${bookTitle}》`, 'ok');
          qc.invalidateQueries({ queryKey: queryKeys.dashboard });
          qc.invalidateQueries({ queryKey: queryKeys.tasks });
          onClose();
          onSaved?.(true);
        } else {
          toast.show('阅读计划已保存', 'ok');
          qc.invalidateQueries({ queryKey: queryKeys.tasks });
          qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
          onClose();
          onSaved?.(false);
        }
      }
    } catch (err) {
      toast.show((err as Error).message || '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const firstModeVal = editTask ? 'manual' : 'immediate';
  const firstModeLabel = editTask ? '手动触发' : '立即开刷';

  return (
    <AnimatePresence>
      {target && (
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
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t lg:max-h-full lg:w-[460px] lg:rounded-none lg:border-t-0 lg:border-l"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            {/* Header */}
            <div className="hairline-b flex items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <h2 className="m-0 truncate text-[16px] font-semibold tracking-tight">{bookTitle}</h2>
                <p className="mt-0.5 mb-0 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                  {editTask ? '编辑阅读计划与配速' : '精细配置阅读速度与排程'}
                </p>
              </div>
              <button type="button" onClick={onClose} className="ctrl-btn ctrl-btn-ghost h-8 w-8 p-0" aria-label="关闭">
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Speed calculator */}
              <div className="surface-subtle space-y-3 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <Calculator size={15} style={{ color: 'var(--accent)' }} />
                    字数与阅读速度双向推算
                  </span>
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={handleAnalyze}
                    className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[12px]"
                  >
                    {analyzing ? '测算中...' : '实时测字数'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      阅读速度（万字/小时）
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.3"
                      max="50"
                      value={wph}
                      onChange={(e) => {
                        setWph(Math.max(0.3, Math.min(50, Number(e.target.value || 0.3))));
                        setDaysInput('');
                      }}
                      className="ctrl-input font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      目标读完天数（反推）
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="3650"
                      placeholder="例如 30"
                      value={daysInput}
                      onChange={(e) => handleDaysChange(e.target.value)}
                      className="ctrl-input font-mono-num"
                    />
                  </div>
                </div>

                <input
                  type="range"
                  min="0.3"
                  max="50"
                  step="0.1"
                  value={Math.min(50, Math.max(0.3, wph))}
                  onChange={(e) => {
                    setWph(Number(e.target.value));
                    setDaysInput('');
                  }}
                  className="w-full cursor-pointer accent-[var(--accent)]"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor:
                        est.risk.level === 'realistic'
                          ? 'var(--ok-soft)'
                          : est.risk.level === 'fast'
                            ? 'var(--accent-soft)'
                            : 'var(--warn-soft)',
                      color:
                        est.risk.level === 'realistic'
                          ? 'var(--ok)'
                          : est.risk.level === 'fast'
                            ? 'var(--accent)'
                            : 'var(--warn)',
                    }}
                  >
                    {est.risk.label} {est.wordsPerHour} 万字/时
                  </span>
                  <span className="font-mono-num text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    {totalWords > 0
                      ? `${fmtWords(totalWords)} / 预计 ${est.remainingHours}h (${est.remainingDays}天)`
                      : '点击右上角测字数后自动估算天数'}
                  </span>
                </div>
              </div>

              {/* Duration */}
              <div>
                <label className="mb-1.5 block text-[12px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  单次阅读时长（分钟）
                </label>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {[15, 30, 45, 60, 90, 120].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setMinutes(v)}
                      className={`ctrl-btn h-7 px-2.5 text-[12px] ${minutes === v ? 'ctrl-btn-primary' : 'ctrl-btn-subtle'}`}
                    >
                      {v} 分
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={600}
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value || 45))}
                  className="ctrl-input font-mono-num"
                />
              </div>

              {/* Schedule mode */}
              <div>
                <label className="mb-1.5 block text-[12px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  执行方式
                </label>
                <div
                  className="grid grid-cols-3 gap-1 rounded-lg p-1"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  {(
                    [
                      [firstModeVal, firstModeLabel],
                      ['daily', '每天定时'],
                      ['once', '单次定时'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setMode(val);
                        if (val === 'once' && !runAt) setRunAt(defaultOnceRunAt());
                      }}
                      className="cursor-pointer rounded-md border-0 py-1.5 text-[12.5px] font-medium transition-colors"
                      style={{
                        backgroundColor: mode === val ? 'var(--bg-surface)' : 'transparent',
                        color: mode === val ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {mode === 'daily' && (
                  <div className="mt-2.5">
                    <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      每日开始时间
                    </label>
                    <input
                      type="time"
                      value={dailyTime}
                      onChange={(e) => setDailyTime(e.target.value)}
                      className="ctrl-input font-mono-num"
                    />
                  </div>
                )}
                {mode === 'once' && (
                  <div className="mt-2.5">
                    <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      指定日期时间
                    </label>
                    <input
                      type="datetime-local"
                      value={runAt}
                      onChange={(e) => setRunAt(e.target.value)}
                      className="ctrl-input font-mono-num"
                    />
                  </div>
                )}
              </div>

              {/* Sync & finish */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    进度对齐
                  </label>
                  <select value={syncMode} onChange={(e) => setSyncMode(e.target.value)} className="ctrl-input">
                    <option value="cloud_latest">防回退取较新</option>
                    <option value="force_cloud">跟随云端进度</option>
                    <option value="local_only">仅按本地章节</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    读完 100% 动作
                  </label>
                  <select value={onFinish} onChange={(e) => setOnFinish(e.target.value)} className="ctrl-input">
                    <option value="mark_stop">标读完并停刷</option>
                    <option value="next_queue">自动切下一本</option>
                    <option value="loop_restart">从头循环重读</option>
                  </select>
                </div>
              </div>

              {/* Smart plan switch */}
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <div>
                  <div className="text-[13px] font-medium">纳入多书「自动排程」计划池</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    开启后系统会自动分配每日空闲阅读时段
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={inSmartPlan}
                  onChange={(e) => setInSmartPlan(e.target.checked)}
                  className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                />
              </label>

              {inSmartPlan && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      排程权重 (1-100)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={weight}
                      onChange={(e) => setWeight(Number(e.target.value || 10))}
                      className="ctrl-input font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      顺序优先级（越小越先）
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={9999}
                      value={priority}
                      onChange={(e) => setPriority(Number(e.target.value || 100))}
                      className="ctrl-input font-mono-num"
                    />
                  </div>
                </div>
              )}

              {/* Jitter + start chapter */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    随机浮动延迟（分钟）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={jitter}
                    onChange={(e) => setJitter(Number(e.target.value || 0))}
                    className="ctrl-input font-mono-num"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                      起始章节
                    </label>
                    <button
                      type="button"
                      onClick={handleRefreshChapters}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px]"
                      style={{ color: 'var(--accent)' }}
                    >
                      <ArrowsClockwise size={12} />
                      刷新
                    </button>
                  </div>
                  <select
                    value={chapterUid}
                    onChange={(e) => setChapterUid(Number(e.target.value || 0))}
                    className="ctrl-input"
                  >
                    <option value={0}>
                      {loadingChaps ? '正在加载目录...' : '自动匹配云端进度'}
                    </option>
                    {chapters.map((c) => (
                      <option key={c.chapterUid} value={c.chapterUid}>
                        第{c.chapterIdx}章 {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="hairline-t px-5 py-3.5">
              <button
                type="button"
                disabled={saving}
                onClick={handleSubmit}
                className="ctrl-btn ctrl-btn-primary h-10 w-full text-[13.5px]"
              >
                {saving
                  ? '保存中...'
                  : editTask
                    ? '保存计划修改'
                    : mode === 'immediate'
                      ? '保存并立即开刷'
                      : '保存阅读计划'}
              </button>
            </div>
          </m.aside>
        </m.div>
      )}
    </AnimatePresence>
  );
}
