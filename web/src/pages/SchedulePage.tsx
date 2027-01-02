import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowsClockwise,
  CaretDown,
  Play,
  Plus,
  SlidersHorizontal,
  Stop,
  Trash,
} from '@phosphor-icons/react';
import type { SmartPlanData, TaskItem, TimeSlot } from '../types/api';
import { api } from '../lib/api';
import { fmtDurationHours, fmtEta, fmtWords, isTaskActive } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import { expandRange, fmtMinOfDay, GanttTimeline24h, hhmmToMin, sliceRange } from '../components/GanttTimeline24h';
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

interface PeriodEntry {
  key: string;
  startMin: number;
  endMin: number;
  kind: 'slice' | 'dnd';
  title: string;
  subtitle: string;
  status: string;
  statusLabel: string;
  sliceId: number;
}

const BUDGET_HOURS = [2, 4, 6, 8] as const;

export default function SchedulePage({
  smartPlan,
  tasks,
  loading,
  onStartTask,
  onStopTask,
  onDeleteTask,
  onEditTask,
  onGoShelf,
}: SchedulePageProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const [subTab, setSubTab] = useState<'smart' | 'tasks'>('smart');

  const [spEnabled, setSpEnabled] = useState(false);
  const [strategy, setStrategy] = useState('idle_random');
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
    setStrategy(smartPlan.smart_strategy || 'idle_random');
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

  const quickUpdateSmart = async (patch: Record<string, unknown>, msg?: string) => {
    try {
      await api.updateSmartPlan({ ...patch, auto_rebuild: true });
      if (msg) toast.show(msg, 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '更新失败', 'error');
    }
  };

  const applyPreset = async (key: string) => {
    await quickUpdateSmart({ smart_preset: key, apply_preset_slots: true }, '已切换作息方案并重算排程');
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
      toast.show('自动排程规则已保存', 'ok');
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
      toast.show('手读检测与免打扰配置已保存', 'ok');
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

  const slices =
    smartPlan?.today_slices && smartPlan.today_slices.length > 0
      ? smartPlan.today_slices
      : smartPlan?.preview?.slices || [];

  const periods = useMemo(() => {
    const raw: PeriodEntry[] = [];
    slices.forEach((sl, idx) => {
      const range = sliceRange(sl);
      if (!range) return;
      raw.push({
        key: `sl-${sl.id || idx}`,
        startMin: range[0],
        endMin: range[1],
        kind: 'slice',
        title: sl.book_title,
        subtitle: `${fmtDurationHours(sl.planned_minutes)} · ${sl.slot_label || '自动阅读'}`,
        status: sl.status,
        statusLabel: sl.status_label || '待执行',
        sliceId: sl.id || 0,
      });
    });
    (dndSlots || [])
      .filter((d) => d && d.enabled !== false)
      .forEach((d, idx) => {
        expandRange(hhmmToMin(d.start), hhmmToMin(d.end)).forEach(([a, b], j) => {
          raw.push({
            key: `dnd-${idx}-${j}`,
            startMin: a,
            endMin: b,
            kind: 'dnd',
            title: d.label || '免打扰时段',
            subtitle: '留给手机手读 · 暂停自动触发',
            status: 'dnd',
            statusLabel: '免打扰',
            sliceId: 0,
          });
        });
      });

    const buckets: Array<[string, string, number, number]> = [
      ['凌晨', '00:00 - 06:00', 0, 360],
      ['上午', '06:00 - 12:00', 360, 720],
      ['下午', '12:00 - 18:00', 720, 1080],
      ['晚间', '18:00 - 24:00', 1080, 1440],
    ];

    return buckets
      .map(([name, span, bStart, bEnd]) => {
        const items: PeriodEntry[] = [];
        for (const e of raw) {
          if (e.kind === 'slice') {
            if (e.startMin >= bStart && e.startMin < bEnd) items.push(e);
          } else {
            const os = Math.max(e.startMin, bStart);
            const oe = Math.min(e.endMin, bEnd);
            if (oe - os >= 15) {
              items.push({ ...e, key: `${e.key}-${bStart}`, startMin: os, endMin: oe });
            }
          }
        }
        items.sort((a, b) => a.startMin - b.startMin);
        return { name, span, items };
      })
      .filter((p) => p.items.length > 0);
  }, [slices, dndSlots]);

  if (loading && !smartPlan && tasks.length === 0) {
    return <ListSkeleton rows={5} />;
  }

  const etas = smartPlan?.preview?.book_etas || [];
  const allocatedMinutes = Number(smartPlan?.preview?.allocated_minutes || 0);
  const budgetMinutes = Number(smartPlan?.preview?.budget_minutes || budget || 120);
  const budgetPct = Math.min(100, Math.round((allocatedMinutes / Math.max(1, budgetMinutes)) * 100));

  const presets: Array<[string, string, string]> = [
    ['idle_mix', '空闲穿插', '夜间与白天工作间隙刷读，晚间自动留给手机手读'],
    ['sleep_only', '睡眠专属', '仅在凌晨睡眠期间挂机，白天与晚间全程静默'],
    ['always_yield', '全天避让', '全天候按需见缝插针，打开微信读书即刻避让'],
  ];
  const activePresetDesc = presets.find((p) => p[0] === smartPlan?.smart_preset)?.[2] || presets[0][2];

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-4">
      {/* Segmented Bar + Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-grid grid-cols-2 gap-1 rounded-lg border p-1"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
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
            今日排程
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
          {/* 1. Compact Control Overview + Presets */}
          <section className="surface space-y-3.5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: spEnabled ? 'var(--ok)' : 'var(--ink-tertiary)' }}
                />
                <h2 className="m-0 text-[14.5px] font-semibold">多书每日自动排程</h2>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium">
                <input
                  type="checkbox"
                  checked={spEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setSpEnabled(next);
                    quickUpdateSmart({ smart_plan_enabled: next });
                  }}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                启用自动排程
              </label>
            </div>

            <div>
              <div className="font-mono-num mb-1.5 flex items-center justify-between text-[12px]">
                <span className="font-semibold">今日已排 {fmtDurationHours(allocatedMinutes)}</span>
                <span style={{ color: 'var(--ink-secondary)' }}>目标 {fmtDurationHours(budgetMinutes)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <div className="h-full rounded-full" style={{ width: `${budgetPct}%`, backgroundColor: 'var(--accent)' }} />
              </div>
            </div>

            {/* Quick Budget Hours + Strategy */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                  每日目标
                </span>
                {BUDGET_HOURS.map((h) => {
                  const mins = h * 60;
                  const active = Math.abs(budget - mins) <= 5;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        setBudget(mins);
                        setSpEnabled(true);
                        quickUpdateSmart({ smart_plan_enabled: true, smart_daily_budget_minutes: mins });
                      }}
                      className="font-mono-num cursor-pointer rounded-md border-0 px-2.5 py-1 text-[12px] font-semibold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'var(--bg-subtle)',
                        color: active ? '#fff' : 'var(--ink-secondary)',
                      }}
                    >
                      {h}h
                    </button>
                  );
                })}
              </div>

              <div className="inline-grid grid-cols-4 gap-1 rounded-lg p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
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
                    onClick={() => {
                      setStrategy(k);
                      quickUpdateSmart({ smart_strategy: k });
                    }}
                    className="cursor-pointer rounded-md border-0 px-2.5 py-1 text-[11.5px] font-medium"
                    style={{
                      backgroundColor: strategy === k ? 'var(--bg-surface)' : 'transparent',
                      color: strategy === k ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {/* 3-Column Sleek Preset Pills */}
            <div className="hairline-t space-y-2 pt-3">
              <div className="grid grid-cols-3 gap-2">
                {presets.map(([k, name]) => {
                  const active = smartPlan.smart_preset === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => applyPreset(k)}
                      className="cursor-pointer rounded-lg border py-2 text-center text-[12.5px] font-semibold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-hairline)',
                        color: active ? 'var(--accent)' : 'var(--ink-primary)',
                      }}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              <div className="text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                {activePresetDesc}
              </div>
            </div>
          </section>

          {/* 2. Interactive 24h Timeline + 4-Period Plain-Chinese Schedule */}
          <section className="surface space-y-4 p-4">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-[13.5px] font-semibold">今日作息与挂机时间表</h3>
              <span className="text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                点击色块查看详情
              </span>
            </div>

            {smartPlan.preview?.capacity_warning && (
              <div className="text-[12px]" style={{ color: 'var(--warn)' }}>
                {smartPlan.preview.capacity_warning}
              </div>
            )}

            <GanttTimeline24h slots={smartPlan.smart_slots} dndSlots={dndSlots} slices={slices} />

            {/* 4-Period Plain-Chinese Schedule Breakdown */}
            <div className="hairline-t space-y-3 pt-3">
              {periods.length === 0 ? (
                <div className="py-4 text-center text-[12.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                  暂无已排时段，可在「单书计划」点开任意书籍加入自动排程，或在首页开启「空闲随机模式」。
                </div>
              ) : (
                periods.map((period) => (
                  <div key={period.name} className="space-y-1.5">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[12.5px] font-semibold">{period.name}</span>
                      <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                        {period.span}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {period.items.map((item) => {
                        const isDnd = item.kind === 'dnd';
                        const railColor = isDnd
                          ? 'var(--danger)'
                          : item.status === 'completed'
                            ? 'var(--ok)'
                            : item.status === 'skipped'
                              ? 'var(--ink-tertiary)'
                              : 'var(--accent)';
                        return (
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
                            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className="h-7 w-[3px] shrink-0 rounded-full" style={{ backgroundColor: railColor }} />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
                                  <span className="font-mono-num text-[12px] font-semibold" style={{ color: railColor }}>
                                    {fmtMinOfDay(item.startMin)} - {fmtMinOfDay(item.endMin)}
                                  </span>
                                  <span className="truncate">{isDnd ? item.title : `《${item.title}》`}</span>
                                </div>
                                <div className="text-[11.5px]" style={{ color: 'var(--ink-tertiary)' }}>
                                  {item.subtitle}
                                </div>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {isDnd ? (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                                  style={{ backgroundColor: 'rgba(220,38,38,0.1)', color: 'var(--danger)' }}
                                >
                                  免打扰
                                </span>
                              ) : (
                                <>
                                  <StatusBadge status={item.status} fallback={item.statusLabel} />
                                  {item.sliceId > 0 && item.status === 'pending' && (
                                    <button
                                      type="button"
                                      onClick={() => skipSlice(item.sliceId)}
                                      className="ctrl-btn ctrl-btn-subtle h-7 px-2.5 text-[11.5px]"
                                    >
                                      跳过
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* 3. Collapsible Advanced Schedule & DND Rules */}
          <details className="surface group overflow-hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[13px] font-semibold select-none">
              <span>高级规则（配额上限、切片时长与免打扰时段编辑）</span>
              <CaretDown size={15} className="transition-transform group-open:rotate-180" style={{ color: 'var(--ink-tertiary)' }} />
            </summary>
            <div className="hairline-t grid grid-cols-1 gap-4 p-4 lg:grid-cols-2">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold">配额与切片长度</span>
                  <button type="button" disabled={savingSmart} onClick={saveSmart} className="ctrl-btn ctrl-btn-primary h-7 px-2.5 text-[12px]">
                    {savingSmart ? '保存中' : '保存配额'}
                  </button>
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
                <label className="flex cursor-pointer items-center justify-between gap-2 text-[12.5px]">
                  <span>手机手读时长自动计入今日目标</span>
                  <input
                    type="checkbox"
                    checked={countManual}
                    onChange={(e) => setCountManual(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold">手读避让与免打扰时段</span>
                  <button type="button" disabled={savingGuard} onClick={saveGuard} className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[12px]">
                    {savingGuard ? '保存中' : '保存避让'}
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
                    停止手读后冷却恢复（分钟）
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
                <div className="flex items-center justify-between">
                  <span className="text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                    免打扰窗口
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
                  {dndSlots.map((sl, i) => (
                    <div key={i} className="grid grid-cols-[1.2fr_1fr_1fr_auto_auto] items-center gap-1.5">
                      <input
                        value={sl.label}
                        onChange={(e) => setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, label: e.target.value } : x)))}
                        className="ctrl-input text-[12px]"
                      />
                      <input
                        type="time"
                        value={sl.start}
                        onChange={(e) => setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, start: e.target.value } : x)))}
                        className="ctrl-input font-mono-num text-[12px]"
                      />
                      <input
                        type="time"
                        value={sl.end}
                        onChange={(e) => setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, end: e.target.value } : x)))}
                        className="ctrl-input font-mono-num text-[12px]"
                      />
                      <input
                        type="checkbox"
                        checked={sl.enabled !== false}
                        onChange={(e) => setDndSlots((prev) => prev.map((x, idx) => (idx === i ? { ...x, enabled: e.target.checked } : x)))}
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
                  ))}
                </div>
              </div>
            </div>
          </details>

          {/* 4. ETA Table (when books are in plan) */}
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
        /* Tab 2: Precision Cover + Progress Single-Book Plan Cards (Zero Chip Clutter) */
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
                const pct = t.is_finished ? 100 : Math.min(100, Math.max(0, Number(t.progress_pct || 0)));
                const wph = Number(t.words_per_hour || 4);

                return (
                  <div
                    key={t.id}
                    className="flex items-center gap-3 px-4 py-3 transition-colors"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <button
                      type="button"
                      onClick={() => onEditTask(t)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left"
                    >
                      <div
                        className="flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[6px] text-[14px] font-semibold text-white"
                        style={{ background: 'linear-gradient(135deg, #1d4ed8, #0d9488)' }}
                      >
                        {t.cover_url ? (
                          <img src={t.cover_url} alt={t.book_title} className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          (t.book_title || '书').slice(0, 1)
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <strong className="truncate text-[13.5px] font-semibold" style={{ color: 'var(--ink-primary)' }}>
                            {t.book_title}
                          </strong>
                          {(active || Boolean(t.is_finished)) && (
                            <StatusBadge status={t.is_finished ? 'completed' : t.status} fallback={t.is_finished ? '已读完' : t.status_label} />
                          )}
                        </div>
                        <div className="h-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: t.is_finished ? 'var(--ok)' : 'var(--accent)',
                            }}
                          />
                        </div>
                        <div className="font-mono-num flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                          <span>
                            单次 {fmtDurationHours(t.target_minutes)} · {wph.toFixed(wph === Math.round(wph) ? 0 : 1)}万/时 · {pct.toFixed(1)}%
                          </span>
                          {inSmart && (
                            <span
                              className="rounded px-1.5 py-0.2 text-[10.5px] font-medium"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              自动排程
                            </span>
                          )}
                          {!enabled && (
                            <span
                              className="rounded px-1.5 py-0.2 text-[10.5px]"
                              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-tertiary)' }}
                            >
                              已停用
                            </span>
                          )}
                        </div>
                        {t.last_error && (
                          <div className="truncate text-[11px]" style={{ color: 'var(--danger)' }}>
                            {t.last_error}
                          </div>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => (active ? onStopTask(t.id) : onStartTask(t.id))}
                        className={`ctrl-btn h-8 px-3 text-[12px] ${active ? 'ctrl-btn-danger' : 'ctrl-btn-primary'}`}
                      >
                        {active ? <Stop size={12} weight="fill" /> : <Play size={12} weight="fill" />}
                        {active ? '停止' : '开刷'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditTask(t)}
                        className="ctrl-btn ctrl-btn-subtle h-8 w-8 p-0"
                        aria-label="配置计划"
                        title="配置计划"
                      >
                        <SlidersHorizontal size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTask(t.id)}
                        className="ctrl-btn ctrl-btn-ghost h-8 w-8 p-0"
                        style={{ color: 'var(--danger)' }}
                        aria-label="删除计划"
                        title="删除计划"
                      >
                        <Trash size={14} />
                      </button>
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
