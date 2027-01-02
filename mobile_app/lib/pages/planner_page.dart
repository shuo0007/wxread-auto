import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/gantt_timeline_24h.dart';
import '../widgets/speed_calculator_sheet.dart';

class PlannerPage extends StatefulWidget {
  final AppStore store;

  const PlannerPage({super.key, required this.store});

  @override
  State<PlannerPage> createState() => _PlannerPageState();
}

class _PlannerPageState extends State<PlannerPage> {
  int _segment = 0;

  Future<void> _applyPreset(String key) async {
    HapticFeedback.selectionClick();
    await widget.store.api.updateSmartPlan({
      'smart_preset': key,
      'apply_preset_slots': true,
      'auto_rebuild': true,
    });
    await widget.store.refreshTasksAndSmartPlan();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

    final sp = widget.store.smartPlan ?? const SmartPlanData();
    return RefreshIndicator(
      onRefresh: widget.store.refreshTasksAndSmartPlan,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
        children: [
          SegmentedButton<int>(
            segments: [
              const ButtonSegment(value: 0, label: Text('自动排程')),
              ButtonSegment(value: 1, label: Text('单书计划 (${widget.store.tasks.length})')),
            ],
            selected: {_segment},
            onSelectionChanged: (s) {
              HapticFeedback.selectionClick();
              setState(() => _segment = s.first);
            },
          ),
          const SizedBox(height: 12),
          if (_segment == 0) ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('启用多书每日自动排程', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                      subtitle: Text(
                        '今日目标 ${fmtDurationHours(sp.dailyBudgetMinutes)} · 已安排 ${fmtDurationHours(sp.allocatedMinutes)}',
                        style: tabularText.copyWith(fontSize: 12, color: muted),
                      ),
                      value: sp.enabled,
                      onChanged: (v) async {
                        HapticFeedback.lightImpact();
                        await widget.store.api.updateSmartPlan({'smart_plan_enabled': v, 'auto_rebuild': true});
                        await widget.store.refreshTasksAndSmartPlan();
                      },
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        ChoiceChip(label: const Text('空闲穿插+晚间免打扰'), selected: sp.preset == 'idle_mix', onSelected: (_) => _applyPreset('idle_mix')),
                        ChoiceChip(label: const Text('睡眠专属时段'), selected: sp.preset == 'sleep_only', onSelected: (_) => _applyPreset('sleep_only')),
                        ChoiceChip(label: const Text('全天候见缝插针'), selected: sp.preset == 'always_yield', onSelected: (_) => _applyPreset('always_yield')),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: sp.strategy,
                            decoration: const InputDecoration(labelText: '多书分配策略', isDense: true),
                            items: const [
                              DropdownMenuItem(value: 'idle_random', child: Text('空闲随机穿插（推荐）')),
                              DropdownMenuItem(value: 'deadline', child: Text('按截止天数冲刺')),
                              DropdownMenuItem(value: 'weighted', child: Text('按权重比例分配')),
                              DropdownMenuItem(value: 'sequential', child: Text('按优先级逐本刷完')),
                            ],
                            onChanged: (v) async {
                              if (v == null) return;
                              await widget.store.api.updateSmartPlan({'smart_strategy': v, 'auto_rebuild': true});
                              await widget.store.refreshTasksAndSmartPlan();
                            },
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton.tonal(
                          onPressed: () async {
                            HapticFeedback.lightImpact();
                            await widget.store.api.rebuildSmartPlan();
                            await widget.store.refreshTasksAndSmartPlan();
                          },
                          child: const Text('重算排程'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('24 小时阅读与免打扰时间轴', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                    const SizedBox(height: 10),
                    GanttTimeline24h(allowedSlots: sp.slots, dndSlots: sp.guard.dndSlots, slices: sp.slices),
                  ],
                ),
              ),
            ),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('今日阅读时段', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                    const SizedBox(height: 6),
                    if (sp.slices.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        child: Text('暂无今日安排，可在「单书计划」直接点亮自动排程加入', style: TextStyle(color: muted, fontSize: 12.5)),
                      )
                    else
                      ...sp.slices.map((sl) {
                        final tStr = sl.plannedStartAt.length >= 16 ? sl.plannedStartAt.substring(11, 16) : '-';
                        return Container(
                          decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text('$tStr · ${sl.bookTitle}', style: tabularText.copyWith(fontWeight: FontWeight.w500, fontSize: 13)),
                            subtitle: Text('${fmtDurationHours(sl.plannedMinutes)} · ${sl.slotLabel} (${sl.statusLabel})', style: TextStyle(fontSize: 11.5, color: muted)),
                            trailing: sl.id > 0 && sl.status == 'pending'
                                ? TextButton(
                                    onPressed: () async {
                                      await widget.store.api.skipSlice(sl.id);
                                      await widget.store.refreshTasksAndSmartPlan();
                                    },
                                    child: const Text('跳过', style: TextStyle(fontSize: 12)),
                                  )
                                : null,
                          ),
                        );
                      }),
                  ],
                ),
              ),
            ),
          ] else ...[
            if (widget.store.tasks.isEmpty)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Center(child: Text('暂无阅读计划，请前往「书架」选书创建', style: TextStyle(color: muted))),
                ),
              )
            else
              ...widget.store.tasks.map((t) => Card(
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(child: Text(t.bookTitle, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14.5))),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(999),
                                  color: primaryCol.withValues(alpha: 0.12),
                                ),
                                child: Text(t.statusLabel, style: TextStyle(fontSize: 11, color: primaryCol, fontWeight: FontWeight.w600)),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '单次 ${fmtDurationHours(t.targetMinutes)} · ${fmtWords(t.totalWords)} (${t.progressPct.toStringAsFixed(1)}%)',
                            style: tabularText.copyWith(fontSize: 12, color: muted),
                          ),
                          const SizedBox(height: 10),
                          // Inline speed pills + auto-schedule & enable quick toggles
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              ...[4.0, 8.0, 12.0].map((sp) {
                                final sel = (t.wordsPerHour - sp).abs() < 0.2;
                                return ChoiceChip(
                                  label: Text('${sp.toInt()}万/时', style: const TextStyle(fontSize: 11)),
                                  visualDensity: VisualDensity.compact,
                                  selected: sel,
                                  onSelected: (_) {
                                    HapticFeedback.selectionClick();
                                    widget.store.patchTaskInline(t.id, {'words_per_hour': sp});
                                  },
                                );
                              }),
                              FilterChip(
                                label: Text(t.inSmartPlan ? '已入自动排程' : '+ 自动排程', style: const TextStyle(fontSize: 11)),
                                visualDensity: VisualDensity.compact,
                                selected: t.inSmartPlan,
                                onSelected: (v) {
                                  HapticFeedback.selectionClick();
                                  widget.store.patchTaskInline(t.id, {'in_smart_plan': v});
                                },
                              ),
                              FilterChip(
                                label: Text(t.enabled ? '定时已启' : '定时已停', style: const TextStyle(fontSize: 11)),
                                visualDensity: VisualDensity.compact,
                                selected: t.enabled,
                                onSelected: (v) {
                                  HapticFeedback.selectionClick();
                                  widget.store.patchTaskInline(t.id, {'enabled': v});
                                },
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              FilledButton(
                                style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                                onPressed: () async {
                                  HapticFeedback.lightImpact();
                                  if (t.isActive) {
                                    await widget.store.stopTaskOptimistic(t.id);
                                  } else {
                                    await widget.store.quickResumeTask(t);
                                  }
                                },
                                child: Text(t.isActive ? '停止' : '立即刷', style: const TextStyle(fontSize: 12)),
                              ),
                              const SizedBox(width: 8),
                              OutlinedButton(
                                style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
                                onPressed: () => showModalBottomSheet(
                                  context: context,
                                  isScrollControlled: true,
                                  useSafeArea: true,
                                  builder: (_) => SpeedCalculatorSheet(
                                    store: widget.store,
                                    bookId: t.bookId,
                                    bookTitle: t.bookTitle,
                                    existingTask: t,
                                  ),
                                ),
                                child: const Text('编辑', style: TextStyle(fontSize: 12)),
                              ),
                              const Spacer(),
                              IconButton(
                                icon: Icon(Icons.delete_outline, color: dangerCol, size: 20),
                                onPressed: () async {
                                  await widget.store.api.deleteTask(t.id);
                                  await widget.store.refreshTasksAndSmartPlan();
                                },
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  )),
          ],
        ],
      ),
    );
  }
}
