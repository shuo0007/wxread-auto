import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowsClockwise,
  PencilSimple,
  Play,
  Plus,
  Stop,
  Trash,
} from '@phosphor-icons/react';
import type { SmartPlanData, TaskItem, TimeSlot } from '../types/api';
import { api } from '../lib/api';
import { fmtCountdown, fmtCronLabel, fmtDurationHours, fmtEta, fmtShortTime, fmtWords, isTaskActive } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import { GanttTimeline24h } from '../components/GanttTimeline24h';
import { StatusBadge } from '../components/StatusBadge';
import { ListSkeleton } from '../components/Skeletons';

interface SchedulePageProps {
  smartPlan?: SmartPlanData;
  tasks: TaskItem[];
  loading: boolean;
  onStartTask: (id: number) => void;
  onStopTask: (id: number) => void;
  onPatchTask: (id: number, body: Record<string, unknown>) => void;
  onDeleteTask: (id: number) => void;
  onEditTask: (task: TaskItem) => void;
  onGoShelf: () => void;
}

export default function SchedulePage({
  smartPlan,
  tasks,
  loading,
  onStartTask,
  onStopTask,
  onPatchTask,
  onDeleteTask,
  onEditTask,
  onGoShelf,
}: SchedulePageProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const [subTab, setSubTab] = useState<'smart' | 'tasks'>('smart');

  // Local editable fields synced from smartPlan
  const [spEnabled, setSpEnabled] = useState(false);
  const [strategy, setStrategy] = useState('deadline');
  const [budget, setBudget] = useState(120);
  const [hardCap, setHardCap] = useState(360);
  const [sMin, setSMin] = useState(20);
  const [sMax, setSMax] = useState(45);
  const [countManual, setCountManual] = useState(true);
  const [gdEnabled, setGdEnabled] = useState(true);
  const [gdAutoResume, setGdAutoResume] = useState(true);
  const [gdCooldown, setGdCooldown] = useState(10);
  const [dndSlots, setDndSlots] = useState<TimeSlot[]>([]);
  const [savingSmart, setSavingSmart] = useState(false);
  const [savingGuard, setSavingGuard] = useState(false);

  useEffect(() => {
    if (!smartPlan) return;
    setSpEnabled(Boolean(smartPlan.smart_plan_enabled));
    setStrategy(smartPlan.smart_strategy || 'deadline');
    setBudget(Number(smartPlan.smart_daily_budget_minutes || 120));
    setHardCap(Number(smartPlan.smart_daily_hard_cap_minutes || 360));
    setSMin(Number(smartPlan.smart_slice_min_minutes || 20));
    setSMax(Number(smartPlan.smart_slice_max_minutes || 45));
    setCountManual(smartPlan.count_manual_reading_toward_goal !== false);
    const g = smartPlan.guard;
    if (g) {
      setGdEnabled(g.guard_enabled !== false);
      setGdAutoResume(g.guard_auto_resume !== false);
      setGdCooldown(Number(g.guard_cooldown_minutes || 10));
      setDndSlots(g.guard_dnd_slots || []);
    }
  }, [smartPlan]);

  const applyPreset = async (key: string) => {
    try {
      await api.updateSmartPlan({ smart_preset: key, apply_preset_slots: true, auto_rebuild: true });
      toast.show('已应用作息预设并重算排程', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '应用失败', 'error');
    }
  };

  const saveSmart = async () => {
    setSavingSmart(true);
    try {
      await api.updateSmartPlan({
        smart_plan_enabled: spEnabled,
        smart_strategy: strategy,
        smart_daily_budget_minutes: budget,
        smart_daily_hard_cap_minutes: hardCap,
        smart_slice_min_minutes: sMin,
        smart_slice_max_minutes: sMax,
        count_manual_reading_toward_goal: countManual,
        auto_rebuild: true,
      });
      toast.show('自动排程配置已保存', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '保存失败', 'error');
    } finally {
      setSavingSmart(false);
    }
  };

  const rebuildSmart = async () => {
    try {
      await api.rebuildSmartPlan();
      toast.show('今日排程已重算', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '重算失败', 'error');
    }
  };

  const saveGuard = async () => {
    setSavingGuard(true);
    try {
      await api.updateGuard({
        guard_enabled: gdEnabled,
        guard_auto_resume: gdAutoResume,
        guard_cooldown_minutes: gdCooldown,
        guard_dnd_slots: dndSlots,
      });
      toast.show('手机检测与免打扰配置已保存', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '保存失败', 'error');
    } finally {
      setSavingGuard(false);
    }
  };

  const skipSlice = async (id: number) => {
    try {
      await api.skipSlice(id);
      toast.show('已跳过该阅读时段', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '跳过失败', 'error');
    }
  };

  const batchToggle = async (enabled: boolean) => {
    try {
      await api.batchTasks(enabled);
      toast.show(enabled ? '已启用全部计划' : '已停用全部计划', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
    } catch (err) {
      toast.show((err as Error).message || '操作失败', 'error');
    }
  };

  if (loading && !smartPlan && tasks.length === 0) {
    return <ListSkeleton rows={5} />;
  }

  const slices =
    smartPlan?.today_slices && smartPlan.today_slices.length > 0
      ? smartPlan.today_slices
      : smartPlan?.preview?.slices || [];
  const etas = smartPlan?.preview?.book_etas || [];
  const presets = smartPlan?.presets || {
    idle_mix: { name: '空闲穿插 + 晚间免打扰', desc: '夜间与白天工作间隙自动安排，晚间留给手机阅读' },
    sleep_only: { name: '睡眠专属时段', desc: '仅在凌晨睡眠期间运行，白天与晚间不触发' },
    always_yield: { name: '全天候见缝插针', desc: '24 小时开放，完全依赖手机阅读自动检测暂停' },
  };

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-4">
      {/* Sub-tab Segmented Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-grid grid-cols-2 gap-1 rounded-lg p-1"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          <button
            type="button"
            onClick={() => setSubTab('smart')}
            className="cursor-pointer rounded-md border-0 px-4 py-1.5 text-[13px] font-medium transition-colors"
            style={{
              backgroundColor: subTab === 'smart' ? 'var(--bg-surface)' : 'transparent',
              color: subTab === 'smart' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
            }}
          >
            自动排程
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tasks')}
            className="cursor-pointer rounded-md border-0 px-4 py-1.5 text-[13px] font-medium transition-colors"
            style={{
              backgroundColor: subTab === 'tasks' ? 'var(--bg-surface)' : 'transparent',
              color: subTab === 'tasks' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
            }}
          >
            单书计划 ({tasks.length})
          </button>
        </div>

        {subTab === 'smart' ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={rebuildSmart} className="ctrl-btn ctrl-btn-secondary h-8 px-3 text-[12px]">
              <ArrowsClockwise size={13} />
              重算排程
            </button>
            <button
              type="button"
              disabled={savingSmart}
              onClick={saveSmart}
              className="ctrl-btn ctrl-btn-primary h-8 px-3 text-[12px]"
            >
              {savingSmart ? '保存中' : '保存配置'}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => batchToggle(true)} className="ctrl-btn ctrl-btn-secondary h-8 px-2.5 text-[12px]">
              全启
            </button>
            <button type="button" onClick={() => batchToggle(false)} className="ctrl-btn ctrl-btn-secondary h-8 px-2.5 text-[12px]">
              全停
            </button>
            <button type="button" onClick={onGoShelf} className="ctrl-btn ctrl-btn-primary h-8 px-3 text-[12px]">
              <Plus size={13} />
              选书新建
            </button>
          </div>
        )}
      </div>

      {subTab === 'smart' && smartPlan ? (
        <>
          {/* Presets + 24h Timeline */}
          <section className="surface space-y-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="m-0 text-[14.5px] font-semibold">多书每日自动排程</h2>
                <p className="mt-0.5 mb-0 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                  今日目标 {fmtDurationHours(smartPlan.preview?.budget_minutes || budget)} · 已安排 {fmtDurationHours(smartPlan.preview?.allocated_minutes || 0)}
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium">
                <input
                  type="checkbox"
                  checked={spEnabled}
                  onChange={(e) => setSpEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                启用自动排程
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {(['idle_mix', 'sleep_only', 'always_yield'] as const).map((k) => {
                const p = presets[k] || { name: k, desc: '' };
                const active = smartPlan.smart_preset === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => applyPreset(k)}
                    className="cursor-pointer rounded-xl border p-3 text-left transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <div className="text-[13px] font-semibold">{p.name}</div>
                    <div className="mt-1 text-[11.5px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                      {p.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="hairline-t pt-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[12.5px] font-semibold">24 小时阅读与免打扰时间轴</span>
                {smartPlan.preview?.capacity_warning && (
                  <span className="text-[11.5px]" style={{ color: 'var(--warn)' }}>
                    {smartPlan.preview.capacity_warning}
                  </span>
                )}
              </div>
              <GanttTimeline24h slots={smartPlan.smart_slots} dndSlots={dndSlots} slices={slices} />
            </div>
          </section>

          {/* Strategy & Guard 2-col */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="surface space-y-3 p-4">
              <h3 className="m-0 text-[13.5px] font-semibold">分配策略与每日配额</h3>
              <div className="grid grid-cols-4 gap-1 rounded-lg p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                {(
                  [
                    ['idle_random', '空闲随机'],
                    ['deadline', '截止冲刺'],
                    ['weighted', '权重比例'],
                    ['sequential', '顺序逐本'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStrategy(k)}
                    className="cursor-pointer rounded-md border-0 py-1.5 text-[12px] font-medium"
                    style={{
                      backgroundColor: strategy === k ? 'var(--bg-surface)' : 'transparent',
                      color: strategy === k ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    每日目标（小时）
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0.5}
                    max={18}
                    value={Number((budget / 60).toFixed(1))}
                    onChange={(e) => setBudget(Math.max(15, Math.min(1080, Math.round(Number(e.target.value || 2) * 60))))}
                    className="ctrl-input font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    每日上限（小时，0不限）
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={24}
                    value={Number((hardCap / 60).toFixed(1))}
                    onChange={(e) => setHardCap(Math.max(0, Math.min(1440, Math.round(Number(e.target.value || 0) * 60))))}
                    className="ctrl-input font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    单段最短（分钟）
                  </label>
                  <input type="number" min={10} max={120} value={sMin} onChange={(e) => setSMin(Number(e.target.value || 20))} className="ctrl-input font-mono-num" />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                    单段最长（分钟）
                  </label>
                  <input type="number" min={15} max={180} value={sMax} onChange={(e) => setSMax(Number(e.target.value || 45))} className="ctrl-input font-mono-num" />
                </div>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 pt-1 text-[12.5px]">
                <span>手机手读时长自动计入今日目标</span>
                <input
                  type="checkbox"
                  checked={countManual}
                  onChange={(e) => setCountManual(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>
            </section>

            <section className="surface space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h3 className="m-0 text-[13.5px] font-semibold">手机检测与免打扰时段</h3>
                <button
                  type="button"
                  disabled={savingGuard}
                  onClick={saveGuard}
                  className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[12px]"
                >
                  {savingGuard ? '保存中' : '保存检测'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 text-[12px]" style={{ borderColor: 'var(--border-hairline)' }}>
                  <span>自动暂停</span>
                  <input type="checkbox" checked={gdEnabled} onChange={(e) => setGdEnabled(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent)]" />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 text-[12px]" style={{ borderColor: 'var(--border-hairline)' }}>
                  <span>自动恢复</span>
                  <input type="checkbox" checked={gdAutoResume} onChange={(e) => setGdAutoResume(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent)]" />
                </label>
              </div>
              <div>
                <label className="mb-1 block text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                  停止手读后等待恢复（分钟）
                </label>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={gdCooldown}
                  onChange={(e) => setGdCooldown(Number(e.target.value || 10))}
                  className="ctrl-input font-mono-num"
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                  免打扰时段
                </span>
                <button
                  type="button"
                  onClick={() => setDndSlots((prev) => [...prev, { label: '免打扰', start: '20:00', end: '22:30', enabled: true }])}
                  className="ctrl-btn ctrl-btn-ghost h-6 px-2 text-[11.5px]"
                  style={{ color: 'var(--accent)' }}
                >
                  + 添加时段
                </button>
              </div>
              <div className="space-y-2">
                {dndSlots.length === 0 ? (
                  <div className="text-[12px]" style={{ color: 'var(--ink-tertiary)' }}>
                    暂无固定免打扰时段
                  </div>
                ) : (
                  dndSlots.map((sl, i) => (
                    <div key={i} className="grid grid-cols-[1.2fr_1fr_1fr_auto_auto] items-center gap-1.5">
                      <input
                        value={sl.label}
                        onChange={(e) =>
                          setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, label: e.target.value } : x)))
                        }
                        className="ctrl-input text-[12px]"
                      />
                      <input
                        type="time"
                        value={sl.start}
                        onChange={(e) =>
                          setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, start: e.target.value } : x)))
                        }
                        className="ctrl-input font-mono-num text-[12px]"
                      />
                      <input
                        type="time"
                        value={sl.end}
                        onChange={(e) =>
                          setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, end: e.target.value } : x)))
                        }
                        className="ctrl-input font-mono-num text-[12px]"
                      />
                      <input
                        type="checkbox"
                        checked={sl.enabled !== false}
                        onChange={(e) =>
                          setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, enabled: e.target.checked } : x)))
                        }
                        className="h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => setDndSlots((prev) => prev.filter((_, idx) => idx !== i))}
                        className="ctrl-btn ctrl-btn-danger h-7 px-2 text-[11px]"
                      >
                        删
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Today slices */}
          <section className="surface overflow-hidden">
            <div className="hairline-b flex items-center justify-between px-4 py-3">
              <h3 className="m-0 text-[13.5px] font-semibold">今日阅读时段</h3>
              <span className="text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                在「单书计划」直接勾选自动排程即可加入
              </span>
            </div>
            {slices.length === 0 ? (
              <div className="px-4 py-7 text-center text-[12.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                暂无今日阅读时段
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                {slices.map((sl) => (
                  <div
                    key={sl.id || `${sl.planned_start_at}-${sl.book_id}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium">
                        <span className="font-mono-num mr-2" style={{ color: 'var(--ink-secondary)' }}>
                          {sl.planned_start_at ? fmtShortTime(sl.planned_start_at).slice(11, 16) : '-'}
                        </span>
                        {sl.book_title}
                      </div>
                      <div className="font-mono-num text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                        {fmtDurationHours(sl.planned_minutes)} · {sl.slot_label || '阅读时段'}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge status={sl.status} fallback={sl.status_label} />
                      {sl.id > 0 && sl.status === 'pending' && (
                        <button type="button" onClick={() => skipSlice(sl.id)} className="ctrl-btn ctrl-btn-subtle h-7 px-2.5 text-[11.5px]">
                          跳过
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ETA table */}
          {etas.length > 0 && (
            <section className="surface overflow-x-auto">
              <div className="hairline-b px-4 py-3">
                <h3 className="m-0 text-[13.5px] font-semibold">预计读完时间 (ETA)</h3>
              </div>
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="hairline-b" style={{ color: 'var(--ink-tertiary)' }}>
                    <th className="px-4 py-2.5 font-medium">书籍</th>
                    <th className="px-3 py-2.5 font-medium">字数</th>
                    <th className="px-3 py-2.5 font-medium">进度</th>
                    <th className="px-3 py-2.5 font-medium">速度</th>
                    <th className="px-3 py-2.5 font-medium">今日分配</th>
                    <th className="px-4 py-2.5 font-medium">预计读完</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                  {etas.map((b) => (
                    <tr key={b.book_title} style={{ borderColor: 'var(--border-hairline)' }}>
                      <td className="px-4 py-2.5 font-medium">{b.book_title}</td>
                      <td className="font-mono-num px-3 py-2.5">{fmtWords(b.total_words)}</td>
                      <td className="font-mono-num px-3 py-2.5">{Number(b.progress_pct || 0).toFixed(1)}%</td>
                      <td className="font-mono-num px-3 py-2.5">{Number(b.words_per_hour || 4).toFixed(1)} 万/时</td>
                      <td className="font-mono-num px-3 py-2.5">{fmtDurationHours(b.today_allocated_minutes)}</td>
                      <td className="font-mono-num px-4 py-2.5" style={{ color: 'var(--ink-secondary)' }}>
                        {fmtEta(b.remaining_hours, b.remaining_days, b.eta_date)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : (
        /* Single-book plans with inline quick switches & speed pills */
        <section className="surface overflow-hidden">
          {tasks.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="m-0 text-[13.5px]" style={{ color: 'var(--ink-secondary)' }}>
                还没有阅读计划，前往书架挑一本书开始吧
              </p>
              <button type="button" onClick={onGoShelf} className="ctrl-btn ctrl-btn-primary mt-3 h-8 px-3.5 text-[12.5px]">
                去书架选书
              </button>
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {tasks.map((t) => {
                const active = isTaskActive(t.status);
                const enabled = Boolean(t.enabled);
                const inSmart = Boolean(t.in_smart_plan);
                return (
                  <div key={t.id} className="space-y-2.5 px-4 py-3.5" style={{ borderColor: 'var(--border-hairline)' }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <strong className="truncate text-[14px] font-semibold">{t.book_title}</strong>
                          <StatusBadge status={t.status} fallback={t.status_label} />
                        </div>
                        <div className="font-mono-num mt-0.5 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                          单次 {fmtDurationHours(t.target_minutes)} · {fmtCronLabel(t)} ({enabled ? fmtCountdown(t.next_run_at) : '已停用'})
                        </div>
                        {t.last_error && (
                          <div className="mt-1 text-[11.5px]" style={{ color: 'var(--danger)' }}>
                            {t.last_error}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => (active ? onStopTask(t.id) : onStartTask(t.id))}
                        className={`ctrl-btn h-8 px-3 text-[12px] ${active ? 'ctrl-btn-danger' : 'ctrl-btn-primary'}`}
                      >
                        {active ? <Stop size={12} weight="fill" /> : <Play size={12} weight="fill" />}
                        {active ? '停止' : '立即刷'}
                      </button>
                    </div>

                    {/* Inline quick controls: speed pills + smart plan toggle + enable toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[4, 8, 12].map((sp) => {
                          const selected = Math.abs(Number(t.words_per_hour || 4) - sp) < 0.2;
                          return (
                            <button
                              key={sp}
                              type="button"
                              onClick={() => onPatchTask(t.id, { words_per_hour: sp })}
                              className="cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
                              style={{
                                backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                                borderColor: selected ? 'var(--accent-border)' : 'var(--border-hairline)',
                                color: selected ? 'var(--accent)' : 'var(--ink-secondary)',
                              }}
                            >
                              {sp}万/时
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => onPatchTask(t.id, { in_smart_plan: !inSmart })}
                          className="cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: inSmart ? 'var(--accent-soft)' : 'transparent',
                            borderColor: inSmart ? 'var(--accent-border)' : 'var(--border-hairline)',
                            color: inSmart ? 'var(--accent)' : 'var(--ink-secondary)',
                          }}
                        >
                          {inSmart ? '已入自动排程' : '+ 自动排程'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onPatchTask(t.id, { enabled: !enabled })}
                          className="cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: enabled ? 'var(--ok-soft)' : 'transparent',
                            borderColor: enabled ? 'rgba(5,150,105,0.28)' : 'var(--border-hairline)',
                            color: enabled ? 'var(--ok)' : 'var(--ink-tertiary)',
                          }}
                        >
                          {enabled ? '定时已启' : '定时已停'}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditTask(t)}
                          className="ctrl-btn ctrl-btn-ghost h-7 px-2 text-[12px]"
                        >
                          <PencilSimple size={13} />
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTask(t.id)}
                          className="ctrl-btn ctrl-btn-ghost h-7 px-2 text-[12px]"
                          style={{ color: 'var(--danger)' }}
                          aria-label="删除计划"
                        >
                          <Trash size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
