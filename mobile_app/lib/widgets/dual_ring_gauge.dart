import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../core/theme.dart';

class DualRingGauge extends StatelessWidget {
  final double outerProgress; // 0.0..1.0 (total vs daily goal)
  final double innerProgress; // 0.0..1.0 (auto share of total)
  final double size;

  const DualRingGauge({
    super.key,
    required this.outerProgress,
    required this.innerProgress,
    this.size = 86,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final inkColor = isDark ? AppColors.darkInk : AppColors.lightInk;
    final mutedColor = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final trackColor = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final outerColor = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final innerColor = isDark ? AppColors.darkTeal : AppColors.lightTeal;

    final targetOuter = outerProgress.clamp(0.0, 1.0);
    final targetInner = innerProgress.clamp(0.0, 1.0);

    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0.0, end: targetOuter),
      duration: const Duration(milliseconds: 520),
      curve: Curves.easeOutCubic,
      builder: (context, animOuter, _) => TweenAnimationBuilder<double>(
        tween: Tween<double>(begin: 0.0, end: targetInner),
        duration: const Duration(milliseconds: 600),
        curve: Curves.easeOutCubic,
        builder: (context, animInner, _) {
          final pct = (animOuter * 100).round();
          return SizedBox(
            width: size,
            height: size,
            child: Stack(
              alignment: Alignment.center,
              children: [
                CustomPaint(
                  size: Size.square(size),
                  painter: _DualRingPainter(
                    outer: animOuter,
                    inner: animInner,
                    trackColor: trackColor,
                    outerColor: outerColor,
                    innerColor: innerColor,
                  ),
                ),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      '$pct%',
                      style: tabularText.copyWith(
                        color: inkColor,
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '目标',
                      style: TextStyle(color: mutedColor, fontSize: 10),
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _DualRingPainter extends CustomPainter {
  final double outer;
  final double inner;
  final Color trackColor;
  final Color outerColor;
  final Color innerColor;

  const _DualRingPainter({
    required this.outer,
    required this.inner,
    required this.trackColor,
    required this.outerColor,
    required this.innerColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final outerR = size.width / 2 - 5.5;
    final innerR = outerR - 10;
    final trackPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = trackColor
      ..strokeCap = StrokeCap.round;

    canvas.drawCircle(center, outerR, trackPaint..strokeWidth = 5.5);
    canvas.drawCircle(center, innerR, trackPaint..strokeWidth = 4.5);

    final outerPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = outerColor
      ..strokeWidth = 5.5
      ..strokeCap = StrokeCap.round;

    final innerPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = innerColor
      ..strokeWidth = 4.5
      ..strokeCap = StrokeCap.round;

    if (outer > 0) {
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: outerR),
        -math.pi / 2,
        2 * math.pi * outer,
        false,
        outerPaint,
      );
    }
    if (inner > 0) {
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: innerR),
        -math.pi / 2,
        2 * math.pi * inner,
        false,
        innerPaint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _DualRingPainter oldDelegate) =>
      oldDelegate.outer != outer ||
      oldDelegate.inner != inner ||
      oldDelegate.trackColor != trackColor ||
      oldDelegate.outerColor != outerColor;
}
