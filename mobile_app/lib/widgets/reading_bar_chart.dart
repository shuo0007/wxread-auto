import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../core/theme.dart';
import '../models/models.dart';

class ReadingBarChart extends StatelessWidget {
  final List<DailyPoint> points;

  const ReadingBarChart({super.key, required this.points});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final accent = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final barIdle = isDark ? const Color(0xFF27272A) : const Color(0xFFE4E4E7);

    if (points.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 16),
        child: Text('暂无近 7 日统计数据', style: TextStyle(color: muted, fontSize: 13)),
      );
    }
    final maxSec = points.fold<int>(60, (acc, p) => math.max(acc, p.seconds));
    return SizedBox(
      height: 128,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: points.asMap().entries.map((entry) {
          final isLast = entry.key == points.length - 1;
          final p = entry.value;
          final h = math.max(5.0, (p.seconds / maxSec) * 78.0);
          final mins = (p.seconds / 60).round();
          return Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                Text(
                  mins > 0 ? '${mins}m' : '0',
                  style: tabularText.copyWith(fontSize: 10, color: muted),
                ),
                const SizedBox(height: 4),
                AnimatedContainer(
                  duration: const Duration(milliseconds: 280),
                  curve: Curves.easeOutCubic,
                  width: 20,
                  height: h,
                  decoration: BoxDecoration(
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(5), bottom: Radius.circular(2)),
                    color: isLast ? accent : barIdle,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  p.label,
                  style: tabularText.copyWith(
                    fontSize: 10.5,
                    fontWeight: isLast ? FontWeight.w600 : FontWeight.w400,
                    color: isLast ? (isDark ? AppColors.darkInk : AppColors.lightInk) : muted,
                  ),
                ),
              ],
            ),
          );
        }).toList(),
      ),
    );
  }
}
