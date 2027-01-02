import 'package:flutter/material.dart';
import '../core/theme.dart';
import '../models/models.dart';

class GanttTimeline24h extends StatelessWidget {
  final List<TimeSlot> allowedSlots;
  final List<TimeSlot> dndSlots;
  final List<SmartSlice> slices;

  const GanttTimeline24h({
    super.key,
    required this.allowedSlots,
    required this.dndSlots,
    required this.slices,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cs = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: SizedBox(
            height: 44,
            child: CustomPaint(
              painter: _GanttPainter(
                allowedSlots: allowedSlots,
                dndSlots: dndSlots,
                slices: slices,
                trackBg: isDark ? AppColors.darkSoft : AppColors.lightSoft,
                winColor: cs.primary.withValues(alpha: 0.16),
                dndColor: cs.error.withValues(alpha: 0.24),
                sliceColor: cs.primary,
                doneColor: isDark ? AppColors.darkOk : AppColors.lightOk,
                nowColor: cs.error,
              ),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: const [
            Text('00:00', style: TextStyle(fontSize: 11, color: Colors.grey)),
            Text('06:00', style: TextStyle(fontSize: 11, color: Colors.grey)),
            Text('12:00', style: TextStyle(fontSize: 11, color: Colors.grey)),
            Text('18:00', style: TextStyle(fontSize: 11, color: Colors.grey)),
            Text('24:00', style: TextStyle(fontSize: 11, color: Colors.grey)),
          ],
        ),
      ],
    );
  }
}

class _GanttPainter extends CustomPainter {
  final List<TimeSlot> allowedSlots;
  final List<TimeSlot> dndSlots;
  final List<SmartSlice> slices;
  final Color trackBg;
  final Color winColor;
  final Color dndColor;
  final Color sliceColor;
  final Color doneColor;
  final Color nowColor;

  const _GanttPainter({
    required this.allowedSlots,
    required this.dndSlots,
    required this.slices,
    required this.trackBg,
    required this.winColor,
    required this.dndColor,
    required this.sliceColor,
    required this.doneColor,
    required this.nowColor,
  });

  int _hhmm(String s) {
    final p = s.split(':');
    final h = int.tryParse(p.isNotEmpty ? p[0] : '0') ?? 0;
    final m = int.tryParse(p.length > 1 ? p[1] : '0') ?? 0;
    return (h * 60 + m).clamp(0, 1440);
  }

  List<(int, int)> _expand(String s, String e) {
    final a = _hhmm(s);
    final b = _hhmm(e);
    if (a < b) return [(a, b)];
    if (a > b) return [(0, b), (a, 1440)];
    return const [];
  }

  @override
  void paint(Canvas canvas, Size size) {
    final bgPaint = Paint()..color = trackBg;
    canvas.drawRect(Offset.zero & size, bgPaint);

    double xOf(int min) => (min.clamp(0, 1440) / 1440.0) * size.width;

    final winPaint = Paint()..color = winColor;
    for (final sl in allowedSlots.where((e) => e.enabled)) {
      for (final (a, b) in _expand(sl.start, sl.end)) {
        canvas.drawRect(Rect.fromLTRB(xOf(a), 0, xOf(b), size.height), winPaint);
      }
    }

    final dndPaint = Paint()..color = dndColor;
    for (final sl in dndSlots.where((e) => e.enabled)) {
      for (final (a, b) in _expand(sl.start, sl.end)) {
        canvas.drawRect(Rect.fromLTRB(xOf(a), 0, xOf(b), size.height), dndPaint);
      }
    }

    for (final sl in slices) {
      int? sm = sl.startMinute;
      int? em = sl.endMinute;
      if (sm == null && sl.plannedStartAt.isNotEmpty) {
        final dt = DateTime.tryParse(sl.plannedStartAt)?.toUtc().add(const Duration(hours: 8));
        if (dt != null) {
          sm = dt.hour * 60 + dt.minute;
          em = (sm + sl.plannedMinutes).clamp(0, 1440);
        }
      }
      if (sm == null) continue;
      em ??= (sm + sl.plannedMinutes).clamp(0, 1440);
      final p = Paint()
        ..color = sl.status == 'completed'
            ? doneColor
            : (sl.status == 'skipped' ? Colors.grey.withValues(alpha: 0.45) : sliceColor);
      final left = xOf(sm);
      final right = (xOf(em) - left < 6) ? left + 6 : xOf(em);
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTRB(left, 6, right, size.height - 6), const Radius.circular(6)),
        p,
      );
    }

    final nowCn = DateTime.now().toUtc().add(const Duration(hours: 8));
    final nowX = xOf(nowCn.hour * 60 + nowCn.minute);
    canvas.drawRect(Rect.fromLTWH(nowX - 1, 0, 2, size.height), Paint()..color = nowColor);
  }

  @override
  bool shouldRepaint(covariant _GanttPainter oldDelegate) => true;
}
