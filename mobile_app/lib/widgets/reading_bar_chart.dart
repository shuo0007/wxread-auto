import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../core/theme.dart';
import '../models/models.dart';

class ReadingBarChart extends StatelessWidget {
  final List<DailyPoint> points;

  const ReadingBarChart({super.key, required this.points});

  @override
  Widget build(BuildContext context) {
    if (points.isEmpty) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 16),
        child: Text('暂无近 7 日统计数据', style: TextStyle(color: Colors.grey, fontSize: 13)),
      );
    }
    final maxSec = points.fold<int>(60, (acc, p) => math.max(acc, p.seconds));
    final primary = Theme.of(context).colorScheme.primary;
    return SizedBox(
      height: 136,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: points.map((p) {
          final h = math.max(6.0, (p.seconds / maxSec) * 86.0);
          final mins = (p.seconds / 60).round();
          return Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                Text(
                  mins > 0 ? '${mins}m' : '0',
                  style: tabularText.copyWith(fontSize: 10, color: Colors.grey),
                ),
                const SizedBox(height: 4),
                AnimatedContainer(
                  duration: const Duration(milliseconds: 280),
                  width: 22,
                  height: h,
                  decoration: BoxDecoration(
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(6), bottom: Radius.circular(3)),
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [primary, primary.withValues(alpha: 0.55)],
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(p.label, style: const TextStyle(fontSize: 11, color: Colors.grey)),
              ],
            ),
          );
        }).toList(),
      ),
    );
  }
}
