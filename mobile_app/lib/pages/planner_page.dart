import 'package:flutter/material.dart';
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
  int _segment = 0; // 0 = Smart Plan, 1 = Task List

  Future<void> _applyPreset(String key) async {
    await widget.store.api.updateSmartPlan({
      'smart_preset': key,
      'apply_preset_slots': true,
      'auto_rebuild': true,
    });
    await widget.store.refreshTasksAndSmartPlan();
  }

  @override
  Widget build(BuildContext context) {
    final sp = widget.store.smartPlan ?? const SmartPlanData();
    return RefreshIndicator(
      onRefresh: widget.store.refreshTasksAndSmartPlan,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 8, 14, 28),
        children: [
          SegmentedButton<int>(
            segments: [
              const ButtonSegment(value: 0, label: Text('智能配时')),
              ButtonSegment(value: 1, label: Text('单书计划 (${widget.store.tasks.length})')),
            ],
            selected: {_segment},
            onSelectionChanged: (s) => setState(() => _segment = s.first),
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
                      title: const Text('启用多书每日智能配时', style: TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text('今日预算 ${sp.dailyBudgetMinutes} 分钟 · 已排 ${sp.allocatedMinutes} 分钟', style: tabularText.copyWith(fontSize: 12)),
                      value: sp.enabled,
                      onChanged: (v) async {
                        await widget.store.api.updateSmartPlan({'smart_plan_enabled': v, 'auto_rebuild': true});
                        await widget.store.refreshTasksAndSmartPlan();
                      },
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        ChoiceChip(label: const Text('空闲穿插+晚间免打扰'), selected: sp.preset == 'idle_mix', onSelected: (_) => _applyPreset('idle_mix')),
                        ChoiceChip(label: const Text('睡眠专属零冲突'), selected: sp.preset == 'sleep_only', onSelected: (_) => _applyPreset('sleep_only')),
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
                    const Text('24 小时作息与切片甘特时间轴', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                    const SizedBox(height: 10),
                    GanttTimeline24h(
                      allowedSlots: sp.slots,
                      dndSlots: sp.guard.dndSlots,
                      slices: sp.slices,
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
                    const Text('今日切片清单', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                    const SizedBox(height: 6),
                    if (sp.slices.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 12),
                        child: Text('暂无今日切片，请切换至「单书计划」编辑勾选纳入智能配时池', style: TextStyle(color: Colors.grey, fontSize: 13)),
                      )
                    else
                      ...sp.slices.map((sl) {
                        final tStr = sl.plannedStartAt.length >= 16 ? sl.plannedStartAt.substring(11, 16) : '--:--';
                        return ListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          title: Text('$tStr · ${sl.bookTitle}', style: tabularText.copyWith(fontWeight: FontWeight.w600, fontSize: 13)),
                          subtitle: Text('${sl.plannedMinutes} 分钟 · ${sl.slotLabel} · ${sl.statusLabel}', style: const TextStyle(fontSize: 12)),
                          trailing: sl.id > 0 && sl.status == 'pending'
                              ? TextButton(
                                  onPressed: () async {
                                    await widget.store.api.skipSlice(sl.id);
                                    await widget.store.refreshTasksAndSmartPlan();
                                  },
                                  child: const Text('跳过'),
                                )
                              : null,
                        );
                      }),
                  ],
                ),
              ),
            ),
          ] else ...[
            if (widget.store.tasks.isEmpty)
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(child: Text('暂无阅读计划，请前往「书架」选书创建', style: TextStyle(color: Colors.grey))),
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
                              Expanded(child: Text(t.bookTitle, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
                              if (t.inSmartPlan)
                                const Padding(
                                  padding: EdgeInsets.only(right: 6),
                                  child: Chip(label: Text('智能池', style: TextStyle(fontSize: 10)), visualDensity: VisualDensity.compact),
                                ),
                              Chip(label: Text(t.statusLabel, style: const TextStyle(fontSize: 11)), visualDensity: VisualDensity.compact),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${t.targetMinutes}m · ${t.wordsPerHour.toStringAsFixed(1)} 万字/时 · 进度 ${t.progressPct.toStringAsFixed(1)}% · ${fmtWords(t.totalWords)}',
                            style: tabularText.copyWith(fontSize: 12, color: Colors.grey),
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              FilledButton.tonal(
                                style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                                onPressed: () async {
                                  if (t.isActive) {
                                    await widget.store.api.stopTask(t.id);
                                  } else {
                                    await widget.store.api.startTask(t.id);
                                  }
                                  await widget.store.refreshAll();
                                },
                                child: Text(t.isActive ? '停止' : '立即刷'),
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
                                child: const Text('编辑'),
                              ),
                              const Spacer(),
                              IconButton(
                                icon: const Icon(Icons.delete_outline, color: AppColors.lightDanger),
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
