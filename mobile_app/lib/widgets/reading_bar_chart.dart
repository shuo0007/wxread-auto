import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';

class ReadingBarChart extends StatefulWidget {
  final List<DailyPoint> points;
  final int dailyGoalMinutes;

  const ReadingBarChart({
    super.key,
    required this.points,
    this.dailyGoalMinutes = 60,
  });

  @override
  State<ReadingBarChart> createState() => _ReadingBarChartState();
}

class _ReadingBarChartState extends State<ReadingBarChart> {
  int? _selectedIdx;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final accent = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final barIdle = isDark ? const Color(0xFF27272A) : const Color(0xFFE4E4E7);

    final points = widget.points;
    if (points.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 16),
        child: Text('暂无近 7 日统计数据', style: TextStyle(color: muted, fontSize: 13)),
      );
    }

    final maxSec = points.fold<int>(60, (acc, p) => math.max(acc, p.seconds));
    final selPoint = (_selectedIdx != null && _selectedIdx! >= 0 && _selectedIdx! < points.length)
        ? points[_selectedIdx!]
        : null;
    final goalSec = math.max(300, widget.dailyGoalMinutes * 60);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 128,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: points.asMap().entries.map((entry) {
              final idx = entry.key;
              final isLast = idx == points.length - 1;
              final isSel = _selectedIdx == idx;
              final p = entry.value;
              final h = math.max(5.0, (p.seconds / maxSec) * 76.0);
              final barCol = isSel ? okCol : (isLast ? accent : barIdle);
              return Expanded(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () {
                    HapticFeedback.selectionClick();
                    setState(() => _selectedIdx = isSel ? null : idx);
                  },
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      Text(
                        fmtHoursBar(p.seconds),
                        style: tabularText.copyWith(
                          fontSize: 10,
                          fontWeight: isSel ? FontWeight.w700 : FontWeight.w400,
                          color: isSel ? okCol : muted,
                        ),
                      ),
                      const SizedBox(height: 4),
                      AnimatedContainer(
                        duration: const Duration(milliseconds: 240),
                        curve: Curves.easeOutCubic,
                        width: isSel ? 23 : 20,
                        height: h,
                        decoration: BoxDecoration(
                          borderRadius: const BorderRadius.vertical(top: Radius.circular(5), bottom: Radius.circular(2)),
                          color: barCol,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        p.label,
                        style: tabularText.copyWith(
                          fontSize: 10.5,
                          fontWeight: (isLast || isSel) ? FontWeight.w600 : FontWeight.w400,
                          color: (isLast || isSel) ? (isDark ? AppColors.darkInk : AppColors.lightInk) : muted,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }).toList(),
          ),
        ),
        if (selPoint != null) ...[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(color: softBg, borderRadius: BorderRadius.circular(8)),
            child: Row(
              children: [
                Text(
                  selPoint.date.isNotEmpty ? selPoint.date : selPoint.label,
                  style: tabularText.copyWith(fontSize: 11.5, fontWeight: FontWeight.w600),
                ),
                const SizedBox(width: 8),
                Text(
                  '${fmtSec(selPoint.seconds)} (${fmtHoursBar(selPoint.seconds)})',
                  style: tabularText.copyWith(fontSize: 11.5, color: muted),
                ),
                const Spacer(),
                Text(
                  '目标达成 ${((selPoint.seconds / goalSec) * 100).round()}%',
                  style: tabularText.copyWith(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w600,
                    color: selPoint.seconds >= goalSec ? okCol : accent,
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}
