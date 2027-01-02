import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';

class TimelineBlockInfo {
  final String kind; // 'slice' | 'dnd' | 'allowed'
  final int startMin;
  final int endMin;
  final String title;
  final String subtitle;
  final String status;
  final SmartSlice? slice;

  const TimelineBlockInfo({
    required this.kind,
    required this.startMin,
    required this.endMin,
    required this.title,
    required this.subtitle,
    this.status = '',
    this.slice,
  });

  String get rangeText => '${fmtMinOfDay(startMin)} - ${fmtMinOfDay(endMin)}';
}

String fmtMinOfDay(int m) {
  final c = m.clamp(0, 1440);
  if (c == 1440) return '24:00';
  final h = (c ~/ 60).toString().padLeft(2, '0');
  final mm = (c % 60).toString().padLeft(2, '0');
  return '$h:$mm';
}

int parseHhmmToMin(String s) {
  final p = s.split(':');
  final h = int.tryParse(p.isNotEmpty ? p[0] : '0') ?? 0;
  final m = int.tryParse(p.length > 1 ? p[1] : '0') ?? 0;
  return (h * 60 + m).clamp(0, 1440);
}

List<(int, int)> expandSlotRange(String s, String e) {
  final a = parseHhmmToMin(s);
  final b = parseHhmmToMin(e);
  if (a < b) return [(a, b)];
  if (a > b) return [(0, b), (a, 1440)];
  return const [];
}

(int, int)? sliceMinuteRange(SmartSlice sl) {
  int? sm = sl.startMinute;
  int? em = sl.endMinute;
  if (sm == null && sl.plannedStartAt.isNotEmpty) {
    final dt = DateTime.tryParse(sl.plannedStartAt)?.toUtc().add(const Duration(hours: 8));
    if (dt != null) {
      sm = dt.hour * 60 + dt.minute;
      em = (sm + sl.plannedMinutes).clamp(0, 1440);
    }
  }
  if (sm == null) return null;
  em ??= (sm + sl.plannedMinutes).clamp(0, 1440);
  return (sm.clamp(0, 1439), em.clamp(sm + 1, 1440));
}

class GanttTimeline24h extends StatefulWidget {
  final List<TimeSlot> allowedSlots;
  final List<TimeSlot> dndSlots;
  final List<SmartSlice> slices;
  final ValueChanged<SmartSlice>? onSelectSlice;

  const GanttTimeline24h({
    super.key,
    required this.allowedSlots,
    required this.dndSlots,
    required this.slices,
    this.onSelectSlice,
  });

  @override
  State<GanttTimeline24h> createState() => _GanttTimeline24hState();
}

class _GanttTimeline24hState extends State<GanttTimeline24h> {
  TimelineBlockInfo? _selected;

  List<TimelineBlockInfo> _buildBlocks() {
    final out = <TimelineBlockInfo>[];
    for (final sl in widget.slices) {
      final range = sliceMinuteRange(sl);
      if (range == null) continue;
      final (sm, em) = range;
      out.add(TimelineBlockInfo(
        kind: 'slice',
        startMin: sm,
        endMin: em,
        title: '刷《${sl.bookTitle}》',
        subtitle: '${fmtDurationHours(sl.plannedMinutes)} · ${sl.statusLabel}',
        status: sl.status,
        slice: sl,
      ));
    }
    for (final sl in widget.dndSlots.where((e) => e.enabled)) {
      for (final (a, b) in expandSlotRange(sl.start, sl.end)) {
        out.add(TimelineBlockInfo(
          kind: 'dnd',
          startMin: a,
          endMin: b,
          title: sl.label.isNotEmpty ? sl.label : '免打扰时段',
          subtitle: '此时段暂停自动挂机，留给手机阅读',
        ));
      }
    }
    for (final sl in widget.allowedSlots.where((e) => e.enabled)) {
      for (final (a, b) in expandSlotRange(sl.start, sl.end)) {
        out.add(TimelineBlockInfo(
          kind: 'allowed',
          startMin: a,
          endMin: b,
          title: sl.label.isNotEmpty ? sl.label : '允许挂机时段',
          subtitle: '空闲时自动安排云端阅读',
        ));
      }
    }
    return out;
  }

  TimelineBlockInfo? _hitTest(int minute, List<TimelineBlockInfo> blocks) {
    // Priority: slice -> dnd -> allowed (with small ±8 min tolerance for thin slices)
    for (final b in blocks.where((x) => x.kind == 'slice')) {
      if (minute >= b.startMin - 8 && minute <= b.endMin + 8) return b;
    }
    for (final b in blocks.where((x) => x.kind == 'dnd')) {
      if (minute >= b.startMin && minute <= b.endMin) return b;
    }
    for (final b in blocks.where((x) => x.kind == 'allowed')) {
      if (minute >= b.startMin && minute <= b.endMin) return b;
    }
    return null;
  }

  String _currentStatusSummary(List<TimelineBlockInfo> blocks) {
    final nowCn = DateTime.now().toUtc().add(const Duration(hours: 8));
    final nowMin = nowCn.hour * 60 + nowCn.minute;
    final hhmm = '${nowCn.hour.toString().padLeft(2, '0')}:${nowCn.minute.toString().padLeft(2, '0')}';

    for (final b in blocks.where((x) => x.kind == 'slice')) {
      if (nowMin >= b.startMin && nowMin <= b.endMin && b.status != 'skipped') {
        return '现在 $hhmm · ${b.title}（${b.rangeText}）';
      }
    }
    for (final b in blocks.where((x) => x.kind == 'dnd')) {
      if (nowMin >= b.startMin && nowMin <= b.endMin) {
        return '现在 $hhmm · 处于${b.title}（${b.rangeText}），自动挂机休眠';
      }
    }
    for (final b in blocks.where((x) => x.kind == 'allowed')) {
      if (nowMin >= b.startMin && nowMin <= b.endMin) {
        return '现在 $hhmm · 处于${b.title}（${b.rangeText}），空闲可自动刷读';
      }
    }
    return '现在 $hhmm · 非挂机窗口，系统静默待命';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

    final blocks = _buildBlocks();
    final nowText = _currentStatusSummary(blocks);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Plain-Chinese current-time status bar
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          decoration: BoxDecoration(
            color: softBg,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Row(
            children: [
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(shape: BoxShape.circle, color: dangerCol),
              ),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  nowText,
                  style: tabularText.copyWith(fontSize: 11.5, fontWeight: FontWeight.w500),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),

        // Interactive 30px 24h strip
        LayoutBuilder(
          builder: (context, constraints) {
            final width = constraints.maxWidth > 0 ? constraints.maxWidth : 300.0;
            return GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTapDown: (details) {
                HapticFeedback.selectionClick();
                final ratio = (details.localPosition.dx / width).clamp(0.0, 1.0);
                final tapMin = (ratio * 1440).round().clamp(0, 1439);
                final hit = _hitTest(tapMin, blocks);
                setState(() => _selected = hit);
                if (hit?.slice != null) {
                  widget.onSelectSlice?.call(hit!.slice!);
                }
              },
              child: Container(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: borderCol),
                ),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(7),
                  child: SizedBox(
                    height: 30,
                    child: CustomPaint(
                      painter: _GanttPainter(
                        allowedSlots: widget.allowedSlots,
                        dndSlots: widget.dndSlots,
                        slices: widget.slices,
                        selected: _selected,
                        trackBg: softBg,
                        winColor: primaryCol.withValues(alpha: isDark ? 0.18 : 0.13),
                        dndColor: dangerCol.withValues(alpha: isDark ? 0.28 : 0.20),
                        dndStripeColor: dangerCol.withValues(alpha: isDark ? 0.45 : 0.35),
                        sliceColor: primaryCol,
                        doneColor: okCol,
                        nowColor: dangerCol,
                        highlightColor: isDark ? AppColors.darkInk : AppColors.lightInk,
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        ),
        const SizedBox(height: 5),

        // 24h hour axis
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text('00:00', style: tabularText.copyWith(fontSize: 10.5, color: muted)),
            Text('06:00', style: tabularText.copyWith(fontSize: 10.5, color: muted)),
            Text('12:00', style: tabularText.copyWith(fontSize: 10.5, color: muted)),
            Text('18:00', style: tabularText.copyWith(fontSize: 10.5, color: muted)),
            Text('24:00', style: tabularText.copyWith(fontSize: 10.5, color: muted)),
          ],
        ),

        // Tap-to-inspect inline detail pill
        if (_selected != null) ...[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(8),
              color: (_selected!.kind == 'dnd' ? dangerCol : primaryCol).withValues(alpha: 0.10),
              border: Border.all(
                color: (_selected!.kind == 'dnd' ? dangerCol : primaryCol).withValues(alpha: 0.28),
              ),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${_selected!.rangeText} · ${_selected!.title}',
                        style: tabularText.copyWith(fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 1),
                      Text(
                        _selected!.subtitle,
                        style: TextStyle(fontSize: 11, color: muted),
                      ),
                    ],
                  ),
                ),
                GestureDetector(
                  onTap: () => setState(() => _selected = null),
                  child: Padding(
                    padding: const EdgeInsets.all(4),
                    child: Icon(Icons.close_rounded, size: 15, color: muted),
                  ),
                ),
              ],
            ),
          ),
        ],

        const SizedBox(height: 9),

        // Clear plain-Chinese legend row
        Wrap(
          spacing: 12,
          runSpacing: 6,
          children: [
            _legendItem(
              color: primaryCol.withValues(alpha: 0.22),
              border: primaryCol.withValues(alpha: 0.55),
              label: '允许挂机',
              muted: muted,
            ),
            _legendItem(
              color: dangerCol.withValues(alpha: 0.24),
              border: dangerCol.withValues(alpha: 0.55),
              label: '免打扰',
              muted: muted,
            ),
            _legendItem(color: primaryCol, label: '已排书籍', muted: muted),
            _legendItem(color: okCol, label: '已完成', muted: muted),
            _legendLine(color: dangerCol, label: '现在', muted: muted),
          ],
        ),
      ],
    );
  }

  Widget _legendItem({required Color color, Color? border, required String label, required Color muted}) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 9,
          height: 9,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(2.5),
            border: border != null ? Border.all(color: border, width: 1) : null,
          ),
        ),
        const SizedBox(width: 4),
        Text(label, style: TextStyle(fontSize: 11, color: muted)),
      ],
    );
  }

  Widget _legendLine({required Color color, required String label, required Color muted}) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(width: 2, height: 10, color: color),
        const SizedBox(width: 4),
        Text(label, style: TextStyle(fontSize: 11, color: muted)),
      ],
    );
  }
}

class _GanttPainter extends CustomPainter {
  final List<TimeSlot> allowedSlots;
  final List<TimeSlot> dndSlots;
  final List<SmartSlice> slices;
  final TimelineBlockInfo? selected;
  final Color trackBg;
  final Color winColor;
  final Color dndColor;
  final Color dndStripeColor;
  final Color sliceColor;
  final Color doneColor;
  final Color nowColor;
  final Color highlightColor;

  const _GanttPainter({
    required this.allowedSlots,
    required this.dndSlots,
    required this.slices,
    required this.selected,
    required this.trackBg,
    required this.winColor,
    required this.dndColor,
    required this.dndStripeColor,
    required this.sliceColor,
    required this.doneColor,
    required this.nowColor,
    required this.highlightColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = trackBg);

    double xOf(int min) => (min.clamp(0, 1440) / 1440.0) * size.width;

    // 1. Allowed windows
    final winPaint = Paint()..color = winColor;
    for (final sl in allowedSlots.where((e) => e.enabled)) {
      for (final (a, b) in expandSlotRange(sl.start, sl.end)) {
        canvas.drawRect(Rect.fromLTRB(xOf(a), 0, xOf(b), size.height), winPaint);
      }
    }

    // 2. DND windows with subtle diagonal stripes
    final dndPaint = Paint()..color = dndColor;
    final stripePaint = Paint()
      ..color = dndStripeColor
      ..strokeWidth = 1.0;
    for (final sl in dndSlots.where((e) => e.enabled)) {
      for (final (a, b) in expandSlotRange(sl.start, sl.end)) {
        final rect = Rect.fromLTRB(xOf(a), 0, xOf(b), size.height);
        canvas.drawRect(rect, dndPaint);
        canvas.save();
        canvas.clipRect(rect);
        for (double x = rect.left - size.height; x < rect.right + size.height; x += 7) {
          canvas.drawLine(Offset(x, size.height), Offset(x + size.height, 0), stripePaint);
        }
        canvas.restore();
      }
    }

    // 3. Scheduled book slices
    for (final sl in slices) {
      final range = sliceMinuteRange(sl);
      if (range == null) continue;
      final (sm, em) = range;
      final p = Paint()
        ..color = sl.status == 'completed'
            ? doneColor
            : (sl.status == 'skipped' ? Colors.grey.withValues(alpha: 0.45) : sliceColor);
      final left = xOf(sm);
      final right = (xOf(em) - left < 6) ? left + 6 : xOf(em);
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTRB(left, 5, right, size.height - 5), const Radius.circular(4)),
        p,
      );
    }

    // 4. Selected block highlight outline
    if (selected != null) {
      final left = xOf(selected!.startMin);
      final right = (xOf(selected!.endMin) - left < 6) ? left + 6 : xOf(selected!.endMin);
      final top = selected!.kind == 'slice' ? 4.0 : 1.0;
      final bottom = selected!.kind == 'slice' ? size.height - 4.0 : size.height - 1.0;
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTRB(left, top, right, bottom), const Radius.circular(4)),
        Paint()
          ..color = highlightColor
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6,
      );
    }

    // 5. Current Beijing time marker
    final nowCn = DateTime.now().toUtc().add(const Duration(hours: 8));
    final nowX = xOf(nowCn.hour * 60 + nowCn.minute);
    canvas.drawRect(Rect.fromLTWH(nowX - 1, 0, 2, size.height), Paint()..color = nowColor);
  }

  @override
  bool shouldRepaint(covariant _GanttPainter oldDelegate) => true;
}
