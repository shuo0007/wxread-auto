import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/book_cover_tile.dart';
import '../widgets/dnd_editor_sheet.dart';
import '../widgets/gantt_timeline_24h.dart';
import '../widgets/speed_calculator_sheet.dart';

class _PeriodEntry {
  final int startMin;
  final int endMin;
  final String kind; // 'slice' | 'dnd'
  final String title;
  final String subtitle;
  final String status;
  final String statusLabel;
  final int sliceId;

  const _PeriodEntry({
    required this.startMin,
    required this.endMin,
    required this.kind,
    required this.title,
    required this.subtitle,
    this.status = '',
    this.statusLabel = '',
    this.sliceId = 0,
  });

  String get rangeText => '${fmtMinOfDay(startMin)} - ${fmtMinOfDay(endMin)}';
}

class PlannerPage extends StatefulWidget {
  final AppStore store;

  const PlannerPage({super.key, required this.store});

  @override
  State<PlannerPage> createState() => _PlannerPageState();
}

class _PlannerPageState extends State<PlannerPage> {
  static const _budgetHourPresets = [2.0, 4.0, 6.0, 8.0];
  static const _presetMeta = [
    ('idle_mix', '空闲穿插', '夜间与白天工作间隙刷读，晚间自动留给手机手读'),
    ('sleep_only', '睡眠专属', '仅在凌晨睡眠期间挂机，白天与晚间全程静默'),
    ('always_yield', '全天避让', '全天候按需见缝插针，打开微信读书即刻避让'),
  ];
  static const _strategyMeta = [
    ('idle_random', '空闲随机'),
    ('deadline', '截止冲刺'),
    ('weighted', '权重比例'),
    ('sequential', '顺序逐本'),
  ];

  int _segment = 0;
  bool _busy = false;

  Future<void> _updatePlan(Map<String, dynamic> body, {String? toast}) async {
    setState(() => _busy = true);
    try {
      await widget.store.api.updateSmartPlan(body);
      await widget.store.refreshTasksAndSmartPlan();
      if (toast != null && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(toast)));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('更新失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _applyPreset(String key) async {
    HapticFeedback.selectionClick();
    await _updatePlan(
      {'smart_preset': key, 'apply_preset_slots': true, 'auto_rebuild': true},
      toast: '已切换作息方案并重算今日排程',
    );
  }

  List<(String, String, List<_PeriodEntry>)> _buildPeriods(SmartPlanData sp) {
    final raw = <_PeriodEntry>[];
    for (final sl in sp.slices) {
      final range = sliceMinuteRange(sl);
      if (range == null) continue;
      final (sm, em) = range;
      raw.add(_PeriodEntry(
        startMin: sm,
        endMin: em,
        kind: 'slice',
        title: sl.bookTitle,
        subtitle: '${fmtDurationHours(sl.plannedMinutes)} · ${sl.slotLabel.isNotEmpty ? sl.slotLabel : '自动阅读'}',
        status: sl.status,
        statusLabel: sl.statusLabel,
        sliceId: sl.id,
      ));
    }
    for (final dnd in sp.guard.dndSlots.where((e) => e.enabled)) {
      for (final (a, b) in expandSlotRange(dnd.start, dnd.end)) {
        raw.add(_PeriodEntry(
          startMin: a,
          endMin: b,
          kind: 'dnd',
          title: dnd.label.isNotEmpty ? dnd.label : '免打扰时段',
          subtitle: '留给手机手读 · 暂停自动触发',
          status: 'dnd',
          statusLabel: '免打扰',
        ));
      }
    }

    const buckets = [
      ('凌晨', '00:00 - 06:00', 0, 360),
      ('上午', '06:00 - 12:00', 360, 720),
      ('下午', '12:00 - 18:00', 720, 1080),
      ('晚间', '18:00 - 24:00', 1080, 1440),
    ];

    final result = <(String, String, List<_PeriodEntry>)>[];
    for (final (name, span, bStart, bEnd) in buckets) {
      final items = <_PeriodEntry>[];
      for (final e in raw) {
        if (e.kind == 'slice') {
          if (e.startMin >= bStart && e.startMin < bEnd) {
            items.add(e);
          }
        } else {
          // Clip DND intervals into each 6h period bucket
          final os = e.startMin < bStart ? bStart : e.startMin;
          final oe = e.endMin > bEnd ? bEnd : e.endMin;
          if (oe - os >= 15) {
            items.add(_PeriodEntry(
              startMin: os,
              endMin: oe,
              kind: 'dnd',
              title: e.title,
              subtitle: e.subtitle,
              status: 'dnd',
              statusLabel: '免打扰',
            ));
          }
        }
      }
      items.sort((a, b) => a.startMin.compareTo(b.startMin));
      if (items.isNotEmpty) {
        result.add((name, span, items));
      }
    }
    return result;
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final surfaceCol = isDark ? AppColors.darkSurface : AppColors.lightSurface;
    final inkCol = isDark ? AppColors.darkInk : AppColors.lightInk;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

    final sp = widget.store.smartPlan ?? const SmartPlanData();
    final tasks = widget.store.tasks;
    final periods = _buildPeriods(sp);

    final activePresetDesc = _presetMeta
        .where((p) => p.$1 == sp.preset)
        .map((p) => p.$3)
        .firstOrNull ??
        '按你的作息窗口自动安排空闲阅读';

    final budgetPct = sp.dailyBudgetMinutes > 0
        ? (sp.allocatedMinutes / sp.dailyBudgetMinutes).clamp(0.0, 1.0)
        : 0.0;

    return RefreshIndicator(
      onRefresh: widget.store.refreshTasksAndSmartPlan,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
        children: [
          // Custom sleek 1px segmented bar (zero clunky Material checkmarks)
          Container(
            height: 38,
            padding: const EdgeInsets.all(3),
            decoration: BoxDecoration(
              color: softBg,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: borderCol),
            ),
            child: Row(
              children: [
                _segButton(
                  label: '今日排程',
                  active: _segment == 0,
                  surfaceCol: surfaceCol,
                  inkCol: inkCol,
                  muted: muted,
                  onTap: () {
                    HapticFeedback.selectionClick();
                    setState(() => _segment = 0);
                  },
                ),
                _segButton(
                  label: '单书计划 (${tasks.length})',
                  active: _segment == 1,
                  surfaceCol: surfaceCol,
                  inkCol: inkCol,
                  muted: muted,
                  onTap: () {
                    HapticFeedback.selectionClick();
                    setState(() => _segment = 1);
                  },
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          if (_segment == 0) ...[
            // 1. Compact Smart Plan Control Card
            Card(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 7,
                          height: 7,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: sp.enabled ? okCol : muted.withValues(alpha: 0.4),
                          ),
                        ),
                        const SizedBox(width: 8),
                        const Expanded(
                          child: Text('多书每日自动排程', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                        ),
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          tooltip: '重算今日排程',
                          icon: Icon(Icons.refresh_rounded, size: 18, color: muted),
                          onPressed: _busy
                              ? null
                              : () async {
                                  HapticFeedback.lightImpact();
                                  setState(() => _busy = true);
                                  try {
                                    await widget.store.api.rebuildSmartPlan();
                                    await widget.store.refreshTasksAndSmartPlan();
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        const SnackBar(content: Text('今日排程已重算')),
                                      );
                                    }
                                  } finally {
                                    if (mounted) setState(() => _busy = false);
                                  }
                                },
                        ),
                        Transform.scale(
                          scale: 0.82,
                          child: Switch(
                            value: sp.enabled,
                            onChanged: _busy
                                ? null
                                : (v) {
                                    HapticFeedback.lightImpact();
                                    _updatePlan({'smart_plan_enabled': v, 'auto_rebuild': true});
                                  },
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('今日已排 ${fmtDurationHours(sp.allocatedMinutes)}', style: tabularText.copyWith(fontSize: 12, fontWeight: FontWeight.w600)),
                        Text('目标 ${fmtDurationHours(sp.dailyBudgetMinutes)}', style: tabularText.copyWith(fontSize: 11.5, color: muted)),
                      ],
                    ),
                    const SizedBox(height: 5),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: LinearProgressIndicator(
                        value: budgetPct,
                        minHeight: 4,
                        color: primaryCol,
                        backgroundColor: softBg,
                      ),
                    ),
                    const SizedBox(height: 11),

                    // Inline daily target hours selector
                    Row(
                      children: [
                        Text('每日目标', style: TextStyle(fontSize: 11.5, color: muted)),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Row(
                            children: _budgetHourPresets.map((h) {
                              final mins = (h * 60).round();
                              final sel = (sp.dailyBudgetMinutes - mins).abs() <= 5;
                              return Expanded(
                                child: Padding(
                                  padding: const EdgeInsets.only(right: 6),
                                  child: _miniPill(
                                    label: '${h.toInt()}h',
                                    selected: sel,
                                    primaryCol: primaryCol,
                                    softBg: softBg,
                                    muted: muted,
                                    onTap: _busy
                                        ? null
                                        : () {
                                            HapticFeedback.selectionClick();
                                            _updatePlan({
                                              'smart_plan_enabled': true,
                                              'smart_daily_budget_minutes': mins,
                                              'auto_rebuild': true,
                                            });
                                          },
                                  ),
                                ),
                              );
                            }).toList(),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 9),

                    // Compact 4-option strategy bar
                    Container(
                      height: 32,
                      padding: const EdgeInsets.all(2.5),
                      decoration: BoxDecoration(color: softBg, borderRadius: BorderRadius.circular(8)),
                      child: Row(
                        children: _strategyMeta.map((item) {
                          final active = sp.strategy == item.$1;
                          return Expanded(
                            child: GestureDetector(
                              onTap: _busy
                                  ? null
                                  : () {
                                      HapticFeedback.selectionClick();
                                      _updatePlan({'smart_strategy': item.$1, 'auto_rebuild': true});
                                    },
                              child: Container(
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: active ? surfaceCol : Colors.transparent,
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  item.$2,
                                  maxLines: 1,
                                  softWrap: false,
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                                    color: active ? inkCol : muted,
                                  ),
                                ),
                              ),
                            ),
                          );
                        }).toList(),
                      ),
                    ),
                  ],
                ),
              ),
            ),

            // 2. Horizontal 3-option Schedule Preset Strip
            Card(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('作息避让方案', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                        GestureDetector(
                          onTap: () {
                            HapticFeedback.selectionClick();
                            showModalBottomSheet<bool>(
                              context: context,
                              isScrollControlled: true,
                              useSafeArea: true,
                              builder: (_) => DndEditorSheet(store: widget.store),
                            );
                          },
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.nights_stay_outlined, size: 14, color: primaryCol),
                              const SizedBox(width: 4),
                              Text('免打扰与冷却', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: primaryCol)),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 9),
                    Row(
                      children: _presetMeta.map((p) {
                        final active = sp.preset == p.$1;
                        return Expanded(
                          child: Padding(
                            padding: EdgeInsets.only(right: p.$1 == 'always_yield' ? 0 : 7),
                            child: GestureDetector(
                              onTap: _busy ? null : () => _applyPreset(p.$1),
                              child: AnimatedContainer(
                                duration: const Duration(milliseconds: 160),
                                padding: const EdgeInsets.symmetric(vertical: 9),
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(9),
                                  color: active ? primaryCol.withValues(alpha: 0.11) : softBg,
                                  border: Border.all(color: active ? primaryCol : borderCol),
                                ),
                                child: Text(
                                  p.$2,
                                  maxLines: 1,
                                  softWrap: false,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: active ? primaryCol : inkCol,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 8),
                    Text(activePresetDesc, style: TextStyle(fontSize: 11.5, color: muted)),
                  ],
                ),
              ),
            ),

            // 3. Interactive 24h Strip + Plain-Chinese 4-Period Schedule Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('今日作息与挂机时间表', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                        Text('点色块看明细', style: TextStyle(fontSize: 11, color: muted)),
                      ],
                    ),
                    const SizedBox(height: 10),
                    GanttTimeline24h(
                      allowedSlots: sp.slots,
                      dndSlots: sp.guard.dndSlots,
                      slices: sp.slices,
                    ),
                    const SizedBox(height: 14),
                    if (periods.isEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                        child: Text(
                          '暂无已排时段，可在「单书计划」点开任意书籍加入自动排程，或在首页开启「空闲随机模式」。',
                          style: TextStyle(fontSize: 12, color: muted),
                        ),
                      )
                    else
                      ...periods.map((period) {
                        final (label, span, entries) = period;
                        return Container(
                          padding: const EdgeInsets.only(top: 10),
                          decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Text(label, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                                  const SizedBox(width: 6),
                                  Text(span, style: tabularText.copyWith(fontSize: 11, color: muted)),
                                ],
                              ),
                              const SizedBox(height: 6),
                              ...entries.map((entry) => _periodRow(
                                    entry: entry,
                                    muted: muted,
                                    primaryCol: primaryCol,
                                    okCol: okCol,
                                    dangerCol: dangerCol,
                                    warnCol: warnCol,
                                    softBg: softBg,
                                  )),
                              const SizedBox(height: 4),
                            ],
                          ),
                        );
                      }),
                  ],
                ),
              ),
            ),
          ] else ...[
            // Tab 1: Single-book Precision Plan Cards (Zero Material Chips!)
            if (tasks.isEmpty)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Center(child: Text('暂无单书阅读计划，前往「书架」选书即可创建', style: TextStyle(fontSize: 12.5, color: muted))),
                ),
              )
            else
              Card(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
                  child: Column(
                    children: [
                      for (int i = 0; i < tasks.length; i++)
                        _taskPrecisionRow(
                          context: context,
                          task: tasks[i],
                          showTopDivider: i > 0,
                          muted: muted,
                          borderCol: borderCol,
                          softBg: softBg,
                          primaryCol: primaryCol,
                          okCol: okCol,
                          warnCol: warnCol,
                          dangerCol: dangerCol,
                        ),
                    ],
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _periodRow({
    required _PeriodEntry entry,
    required Color muted,
    required Color primaryCol,
    required Color okCol,
    required Color dangerCol,
    required Color warnCol,
    required Color softBg,
  }) {
    final isDnd = entry.kind == 'dnd';
    final isDone = entry.status == 'completed';
    final isSkipped = entry.status == 'skipped';
    final railCol = isDnd
        ? dangerCol
        : (isDone ? okCol : (isSkipped ? muted.withValues(alpha: 0.4) : primaryCol));

    return Padding(
      padding: const EdgeInsets.only(bottom: 7),
      child: Row(
        children: [
          Container(
            width: 3,
            height: 34,
            decoration: BoxDecoration(color: railCol, borderRadius: BorderRadius.circular(999)),
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(
                      entry.rangeText,
                      style: tabularText.copyWith(fontSize: 11.5, fontWeight: FontWeight.w600, color: railCol),
                    ),
                    const SizedBox(width: 7),
                    Expanded(
                      child: Text(
                        isDnd ? entry.title : '《${entry.title}》',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 1.5),
                Text(entry.subtitle, style: TextStyle(fontSize: 11, color: muted), maxLines: 1, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
          if (!isDnd && entry.sliceId > 0 && entry.status == 'pending')
            GestureDetector(
              onTap: () async {
                HapticFeedback.selectionClick();
                await widget.store.api.skipSlice(entry.sliceId);
                await widget.store.refreshTasksAndSmartPlan();
              },
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(color: softBg, borderRadius: BorderRadius.circular(6)),
                child: Text('跳过', style: TextStyle(fontSize: 11, color: muted, fontWeight: FontWeight.w500)),
              ),
            )
          else
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
              decoration: BoxDecoration(
                color: railCol.withValues(alpha: 0.11),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                entry.statusLabel,
                style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: railCol),
              ),
            ),
        ],
      ),
    );
  }

  Widget _taskPrecisionRow({
    required BuildContext context,
    required TaskItem task,
    required bool showTopDivider,
    required Color muted,
    required Color borderCol,
    required Color softBg,
    required Color primaryCol,
    required Color okCol,
    required Color warnCol,
    required Color dangerCol,
  }) {
    final pct = task.isFinished ? 100.0 : task.progressPct.clamp(0.0, 100.0);
    final isYield = task.status == 'yielding';
    final metaParts = <String>[
      '单次 ${fmtDurationHours(task.targetMinutes)}',
      '${task.wordsPerHour.toStringAsFixed(task.wordsPerHour == task.wordsPerHour.roundToDouble() ? 0 : 1)}万/时',
      '${pct.toStringAsFixed(1)}%',
    ];

    void openConfig() {
      HapticFeedback.selectionClick();
      showModalBottomSheet(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        builder: (_) => SpeedCalculatorSheet(
          store: widget.store,
          bookId: task.bookId,
          bookTitle: task.bookTitle,
          existingTask: task,
        ),
      );
    }

    return InkWell(
      onTap: openConfig,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 11),
        decoration: showTopDivider ? BoxDecoration(border: Border(top: BorderSide(color: borderCol))) : null,
        child: Row(
          children: [
            BookCoverTile(
              bookId: task.bookId,
              title: task.bookTitle,
              coverUrl: task.coverUrl,
              width: 40,
              height: 56,
              radius: 6,
            ),
            const SizedBox(width: 11),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          task.bookTitle,
                          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (task.isFinished)
                        _statusTag('已读完', okCol)
                      else if (task.isActive)
                        _statusTag(task.statusLabel, isYield ? warnCol : primaryCol),
                    ],
                  ),
                  const SizedBox(height: 5),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(999),
                    child: LinearProgressIndicator(
                      value: (pct / 100.0).clamp(0.0, 1.0),
                      minHeight: 4,
                      color: task.isFinished ? okCol : (isYield ? warnCol : primaryCol),
                      backgroundColor: softBg,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          metaParts.join(' · '),
                          style: tabularText.copyWith(fontSize: 11.5, color: muted),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (task.inSmartPlan) _subtleTag('自动排程', primaryCol, softBg),
                      if (!task.enabled) _subtleTag('已停用', muted, softBg),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Material(
              color: task.isActive ? dangerCol.withValues(alpha: 0.12) : primaryCol,
              borderRadius: BorderRadius.circular(7),
              child: InkWell(
                borderRadius: BorderRadius.circular(7),
                onTap: () async {
                  HapticFeedback.lightImpact();
                  if (task.isActive) {
                    await widget.store.stopTaskOptimistic(task.id);
                  } else {
                    await widget.store.quickResumeTask(task);
                  }
                },
                child: SizedBox(
                  height: 30,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 11),
                    child: Center(
                      child: Text(
                        task.isActive ? '停止' : '开刷',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: task.isActive ? dangerCol : Colors.white,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 4),
            Material(
              color: softBg,
              borderRadius: BorderRadius.circular(7),
              child: InkWell(
                borderRadius: BorderRadius.circular(7),
                onTap: openConfig,
                child: SizedBox(
                  width: 30,
                  height: 30,
                  child: Icon(Icons.tune_rounded, size: 15, color: muted),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _segButton({
    required String label,
    required bool active,
    required Color surfaceCol,
    required Color inkCol,
    required Color muted,
    required VoidCallback onTap,
  }) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? surfaceCol : Colors.transparent,
            borderRadius: BorderRadius.circular(7),
          ),
          child: Text(
            label,
            maxLines: 1,
            softWrap: false,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              color: active ? inkCol : muted,
            ),
          ),
        ),
      ),
    );
  }

  Widget _miniPill({
    required String label,
    required bool selected,
    required Color primaryCol,
    required Color softBg,
    required Color muted,
    required VoidCallback? onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        height: 28,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(7),
          color: selected ? primaryCol : softBg,
        ),
        child: Text(
          label,
          style: tabularText.copyWith(
            fontSize: 11.5,
            fontWeight: FontWeight.w600,
            color: selected ? Colors.white : muted,
          ),
        ),
      ),
    );
  }

  Widget _statusTag(String label, Color col) {
    return Container(
      margin: const EdgeInsets.only(left: 6),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(999),
        color: col.withValues(alpha: 0.12),
      ),
      child: Text(label, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: col)),
    );
  }

  Widget _subtleTag(String label, Color col, Color bg) {
    return Container(
      margin: const EdgeInsets.only(left: 5),
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(4), color: bg),
      child: Text(label, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w500, color: col)),
    );
  }

}
