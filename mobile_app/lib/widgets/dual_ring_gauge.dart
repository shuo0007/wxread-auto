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
    this.size = 94,
  });

  @override
  Widget build(BuildContext context) {
    final targetOuter = outerProgress.clamp(0.0, 1.0);
    final targetInner = innerProgress.clamp(0.0, 1.0);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0.0, end: targetOuter),
      duration: const Duration(milliseconds: 680),
      curve: Curves.easeOutCubic,
      builder: (context, animOuter, _) => TweenAnimationBuilder<double>(
        tween: Tween<double>(begin: 0.0, end: targetInner),
        duration: const Duration(milliseconds: 760),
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
                  painter: _DualRingPainter(outer: animOuter, inner: animInner),
                ),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      '$pct%',
                      style: tabularText.copyWith(
                        color: Colors.white,
                        fontSize: 17,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '目标',
                      style: TextStyle(
                        color: Colors.white.withValues(alpha: 0.72),
                        fontSize: 10,
                      ),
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

  const _DualRingPainter({required this.outer, required this.inner});

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final outerR = size.width / 2 - 6;
    final innerR = outerR - 11;
    final trackPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = Colors.white.withValues(alpha: 0.16)
      ..strokeCap = StrokeCap.round;

    canvas.drawCircle(center, outerR, trackPaint..strokeWidth = 6.5);
    canvas.drawCircle(center, innerR, trackPaint..strokeWidth = 5.0);

    final outerPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = const Color(0xFF60A5FA)
      ..strokeWidth = 6.5
      ..strokeCap = StrokeCap.round;

    final innerPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = const Color(0xFF2DD4BF)
      ..strokeWidth = 5.0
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
      oldDelegate.outer != outer || oldDelegate.inner != inner;
}
