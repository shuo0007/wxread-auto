import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';

class BrandLogoBadge extends StatelessWidget {
  final double size;
  final double radius;

  const BrandLogoBadge({super.key, this.size = 34, this.radius = 10});

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: SizedBox(
        width: size,
        height: size,
        child: CustomPaint(painter: _BrandLogoPainter()),
      ),
    );
  }
}

class _BrandLogoPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final bgPaint = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFF0E1B3D), Color(0xFF153E90), Color(0xFF1664FF)],
      ).createShader(rect);
    canvas.drawRect(rect, bgPaint);

    final w = size.width;
    final h = size.height;
    final center = Offset(w * 0.5, h * 0.5);

    // Subtle outer halo
    canvas.drawCircle(
      center,
      w * 0.38,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = w * 0.022
        ..color = Colors.white.withValues(alpha: 0.12),
    );

    // Teal reading-time arc
    final arcRect = Rect.fromCircle(center: center, radius: w * 0.35);
    canvas.drawArc(
      arcRect,
      -math.pi * 0.78,
      math.pi * 0.58,
      false,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = w * 0.055
        ..strokeCap = StrokeCap.round
        ..color = const Color(0xFF2DD4BF),
    );

    // Glowing endpoint dot
    final endAngle = -math.pi * 0.20;
    final dotPos = Offset(
      center.dx + w * 0.35 * math.cos(endAngle),
      center.dy + w * 0.35 * math.sin(endAngle),
    );
    canvas.drawCircle(dotPos, w * 0.036, Paint()..color = const Color(0xFF99F6E4));

    // Left paper page
    final leftPath = Path()
      ..moveTo(w * 0.49, h * 0.40)
      ..cubicTo(w * 0.41, h * 0.36, w * 0.29, h * 0.36, w * 0.21, h * 0.39)
      ..lineTo(w * 0.21, h * 0.69)
      ..cubicTo(w * 0.29, h * 0.66, w * 0.41, h * 0.67, w * 0.49, h * 0.71)
      ..close();
    canvas.drawPath(leftPath, Paint()..color = const Color(0xFFFFFDF8));

    // Right paper page
    final rightPath = Path()
      ..moveTo(w * 0.51, h * 0.40)
      ..cubicTo(w * 0.59, h * 0.36, w * 0.71, h * 0.36, w * 0.79, h * 0.39)
      ..lineTo(w * 0.79, h * 0.69)
      ..cubicTo(w * 0.71, h * 0.66, w * 0.59, h * 0.67, w * 0.51, h * 0.71)
      ..close();
    canvas.drawPath(rightPath, Paint()..color = const Color(0xFFECE7DC));
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class FadeSlideIn extends StatefulWidget {
  final Widget child;
  final int index;
  final Duration duration;

  const FadeSlideIn({
    super.key,
    required this.child,
    this.index = 0,
    this.duration = const Duration(milliseconds: 240),
  });

  @override
  State<FadeSlideIn> createState() => _FadeSlideInState();
}

class _FadeSlideInState extends State<FadeSlideIn> {
  bool _visible = false;

  @override
  void initState() {
    super.initState();
    final delayMs = (widget.index * 36).clamp(0, 180);
    Future<void>.delayed(Duration(milliseconds: delayMs), () {
      if (mounted) setState(() => _visible = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedOpacity(
      opacity: _visible ? 1.0 : 0.0,
      duration: widget.duration,
      curve: Curves.easeOutCubic,
      child: AnimatedSlide(
        offset: _visible ? Offset.zero : const Offset(0, 0.04),
        duration: widget.duration,
        curve: Curves.easeOutCubic,
        child: widget.child,
      ),
    );
  }
}

class PressableScale extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  final bool haptic;

  const PressableScale({
    super.key,
    required this.child,
    this.onTap,
    this.haptic = true,
  });

  @override
  State<PressableScale> createState() => _PressableScaleState();
}

class _PressableScaleState extends State<PressableScale> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: widget.onTap != null ? (_) => setState(() => _pressed = true) : null,
      onTapCancel: () => setState(() => _pressed = false),
      onTapUp: (_) => setState(() => _pressed = false),
      onTap: widget.onTap == null
          ? null
          : () {
              if (widget.haptic) HapticFeedback.lightImpact();
              widget.onTap?.call();
            },
      child: AnimatedScale(
        scale: _pressed ? 0.97 : 1.0,
        duration: const Duration(milliseconds: 110),
        curve: Curves.easeOutCubic,
        child: widget.child,
      ),
    );
  }
}

class BreathingDot extends StatefulWidget {
  final Color color;
  final double size;

  const BreathingDot({super.key, required this.color, this.size = 8});

  @override
  State<BreathingDot> createState() => _BreathingDotState();
}

class _BreathingDotState extends State<BreathingDot> with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500))
      ..repeat(reverse: true);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FadeTransition(
      opacity: Tween<double>(begin: 0.42, end: 1.0).animate(
        CurvedAnimation(parent: _ctrl, curve: Curves.easeInOut),
      ),
      child: Container(
        width: widget.size,
        height: widget.size,
        decoration: BoxDecoration(shape: BoxShape.circle, color: widget.color),
      ),
    );
  }
}

class ShimmerBox extends StatefulWidget {
  final double width;
  final double height;
  final double radius;

  const ShimmerBox({
    super.key,
    required this.width,
    required this.height,
    this.radius = 12,
  });

  @override
  State<ShimmerBox> createState() => _ShimmerBoxState();
}

class _ShimmerBoxState extends State<ShimmerBox> with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 1200))
      ..repeat(reverse: true);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final c1 = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final c2 = isDark ? const Color(0xFF283040) : const Color(0xFFE6E2D6);
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, __) => Container(
        width: widget.width,
        height: widget.height,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(widget.radius),
          color: Color.lerp(c1, c2, _ctrl.value),
        ),
      ),
    );
  }
}

class DashboardSkeleton extends StatelessWidget {
  const DashboardSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 8, 14, 28),
      children: const [
        ShimmerBox(width: double.infinity, height: 142, radius: 20),
        SizedBox(height: 12),
        ShimmerBox(width: double.infinity, height: 68, radius: 18),
        SizedBox(height: 12),
        ShimmerBox(width: double.infinity, height: 112, radius: 18),
        SizedBox(height: 12),
        ShimmerBox(width: double.infinity, height: 168, radius: 18),
      ],
    );
  }
}

class PauseDurationSheet extends StatelessWidget {
  final Future<void> Function(int minutes) onSelect;

  const PauseDurationSheet({super.key, required this.onSelect});

  @override
  Widget build(BuildContext context) {
    final items = const [
      (30, '暂停 30 分钟', '短时手机阅读，到点自动恢复挂机'),
      (60, '暂停 1 小时', '适合通勤或午休看书'),
      (120, '暂停 2 小时', '晚间沉浸手读，互不打扰'),
      (0, '一直暂停直到我恢复', '完全由你手动点「恢复挂机」'),
    ];
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 22),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 36,
                height: 4,
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: Colors.grey.withValues(alpha: 0.35),
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ),
            const Text('选择暂停挂机时长', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            const SizedBox(height: 4),
            const Text('暂停期间云端不会上报阅读时长，已排程进度完整保留', style: TextStyle(fontSize: 12, color: Colors.grey)),
            const SizedBox(height: 14),
            ...items.map((it) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                      side: BorderSide(color: Theme.of(context).dividerColor.withValues(alpha: 0.25)),
                    ),
                    title: Text(it.$2, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                    subtitle: Text(it.$3, style: const TextStyle(fontSize: 12)),
                    trailing: const Icon(Icons.chevron_right_rounded, size: 20),
                    onTap: () async {
                      HapticFeedback.selectionClick();
                      Navigator.of(context).pop();
                      await onSelect(it.$1);
                    },
                  ),
                )),
          ],
        ),
      ),
    );
  }
}
