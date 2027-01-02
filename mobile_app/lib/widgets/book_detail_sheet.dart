import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import 'speed_calculator_sheet.dart';

class BookDetailSheet extends StatefulWidget {
  final AppStore store;
  final String bookId;
  final String initialTitle;

  const BookDetailSheet({
    super.key,
    required this.store,
    required this.bookId,
    this.initialTitle = '',
  });

  @override
  State<BookDetailSheet> createState() => _BookDetailSheetState();
}

class _BookDetailSheetState extends State<BookDetailSheet> {
  BookDetailData? _detail;
  bool _loading = true;
  bool _acting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final d = await widget.store.fetchBookDetail(widget.bookId);
      if (mounted) {
        setState(() {
          _detail = d;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  Future<void> _toggleFinish(bool finished) async {
    HapticFeedback.mediumImpact();
    setState(() => _acting = true);
    try {
      final res = await widget.store.markBookFinished(widget.bookId, finished: finished);
      final synced = res['official_synced'] == true;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              finished
                  ? (synced ? '已设为已读完并同步至微信读书' : '已本地设为已读完并停刷该书计划')
                  : (synced ? '已取消已读完并同步至微信读书' : '已取消已读完状态'),
            ),
          ),
        );
      }
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('操作失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _startReading(BookItem book, TaskItem? existing) async {
    HapticFeedback.lightImpact();
    setState(() => _acting = true);
    try {
      if (existing != null) {
        await widget.store.startTaskById(existing.id);
      } else {
        await widget.store.quickStartBook(book);
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已开始挂机《${book.title}》')));
      }
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  void _openConfig(BookItem book, TaskItem? existing) {
    Navigator.of(context).pop();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => SpeedCalculatorSheet(
        store: widget.store,
        bookId: book.bookId,
        bookTitle: book.title,
        initialTotalWords: book.totalWords,
        initialProgressPct: book.progressPct,
        existingTask: existing,
        runImmediately: existing == null,
      ),
    );
  }

  String _fmtRange(String startIso, String endIso) {
    final s = startIso.length >= 16 ? startIso.substring(0, 16).replaceFirst('T', ' ') : startIso;
    if (endIso.length >= 16) {
      final endHm = endIso.substring(11, 16);
      return '$s - $endHm';
    }
    return s;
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
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;

    return DraggableScrollableSheet(
      initialChildSize: 0.78,
      minChildSize: 0.45,
      maxChildSize: 0.94,
      expand: false,
      builder: (context, scrollCtrl) {
        if (_loading) {
          return const Center(child: CircularProgressIndicator(strokeWidth: 2));
        }
        if (_error != null || _detail == null) {
          return Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(_error ?? '加载失败', style: TextStyle(color: dangerCol, fontSize: 13)),
                const SizedBox(height: 10),
                OutlinedButton(onPressed: _load, child: const Text('重试')),
              ],
            ),
          );
        }

        final detail = _detail!;
        final b = detail.book;
        final sum = detail.summary;
        final mainTask = detail.tasks.isNotEmpty ? detail.tasks.first : null;
        final pct = b.isFinished ? 100.0 : b.progressPct.clamp(0.0, 100.0);

        return Column(
          children: [
            // Drag handle
            Container(
              width: 36,
              height: 4,
              margin: const EdgeInsets.only(top: 10, bottom: 8),
              decoration: BoxDecoration(color: borderCol, borderRadius: BorderRadius.circular(999)),
            ),
            Expanded(
              child: ListView(
                controller: scrollCtrl,
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
                children: [
                  // Book Header
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(7),
                        child: SizedBox(
                          width: 52,
                          height: 72,
                          child: b.coverUrl.isNotEmpty
                              ? Image.network(b.coverUrl, fit: BoxFit.cover, errorBuilder: (_, __, ___) => _fallbackCover(b.title))
                              : _fallbackCover(b.title),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    b.title.isNotEmpty ? b.title : widget.initialTitle,
                                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                                if (b.isFinished)
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(999),
                                      color: okCol.withValues(alpha: 0.14),
                                    ),
                                    child: Text('已读完', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: okCol)),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 3),
                            Text(
                              '${b.author.isNotEmpty ? b.author : '未知作者'} · ${fmtWords(b.totalWords)}${b.chapterCount > 0 ? ' · 共${b.chapterCount}章' : ''}',
                              style: tabularText.copyWith(fontSize: 12, color: muted),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Expanded(
                                  child: ClipRRect(
                                    borderRadius: BorderRadius.circular(999),
                                    child: LinearProgressIndicator(
                                      value: (pct / 100.0).clamp(0.0, 1.0),
                                      minHeight: 5,
                                      color: b.isFinished ? okCol : primaryCol,
                                      backgroundColor: softBg,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  '${pct.toStringAsFixed(1)}%${b.currentChapterIdx > 0 ? ' · 第${b.currentChapterIdx}章' : ''}',
                                  style: tabularText.copyWith(fontSize: 11.5, color: muted),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // 4-cell Hours Summary Strip
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    decoration: BoxDecoration(
                      color: softBg,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: borderCol),
                    ),
                    child: Row(
                      children: [
                        _statCell('累计刷读', fmtHoursBar(sum.totalSeconds), muted),
                        _statCell('云端总时长', fmtHoursBar(sum.cloudReadingSeconds), muted),
                        _statCell('刷读次数', '${sum.totalSessions} 次', muted),
                        _statCell('预计还需', b.isFinished ? '已读完' : (sum.remainingHours > 0 ? '${sum.remainingHours.toStringAsFixed(1)}h' : '-'), muted),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Compact 32px Action Bar
                  Row(
                    children: [
                      Expanded(
                        child: _compactBtn(
                          label: mainTask?.isActive == true ? '刷读中' : '开刷',
                          primary: true,
                          color: primaryCol,
                          borderCol: borderCol,
                          onTap: _acting || mainTask?.isActive == true ? null : () => _startReading(b, mainTask),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: _compactBtn(
                          label: '配置速度',
                          primary: false,
                          color: primaryCol,
                          borderCol: borderCol,
                          onTap: () => _openConfig(b, mainTask),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: _compactBtn(
                          label: b.isFinished ? '取消已读完' : '设为已读完',
                          primary: false,
                          color: b.isFinished ? muted : okCol,
                          borderCol: borderCol,
                          onTap: _acting ? null : () => _toggleFinish(!b.isFinished),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),

                  // Detailed Reading History Header
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('详细刷读记录 (${detail.logs.length})', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                      if (sum.totalWordsAdvanced > 0)
                        Text('累计推进 ${fmtWords(sum.totalWordsAdvanced)}', style: tabularText.copyWith(fontSize: 11.5, color: muted)),
                    ],
                  ),
                  const SizedBox(height: 8),

                  if (detail.logs.isEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(vertical: 28),
                      alignment: Alignment.center,
                      child: Text('本书暂无刷读记录，点击上方「开刷」开始记录', style: TextStyle(fontSize: 12.5, color: muted)),
                    )
                  else
                    ...detail.logs.map((l) {
                      final stColor = l.status == 'completed'
                          ? okCol
                          : (l.status == 'running'
                              ? primaryCol
                              : (l.status == 'failed' ? dangerCol : warnCol));
                      final hasChapRange = l.startChapterIdx > 0 && l.endChapterIdx > 0;
                      final hasProgRange = l.endProgressPct > 0 || l.startProgressPct > 0;
                      return Container(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    _fmtRange(l.startedAt, l.endedAt),
                                    style: tabularText.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600),
                                  ),
                                ),
                                Text(
                                  fmtSecHours(l.actualSeconds),
                                  style: tabularText.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600),
                                ),
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(999),
                                    color: stColor.withValues(alpha: 0.12),
                                  ),
                                  child: Text(l.statusLabel, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: stColor)),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Wrap(
                              spacing: 8,
                              runSpacing: 4,
                              children: [
                                _metaTag(l.triggerSourceLabel, softBg, muted),
                                if (l.rounds > 0) _metaTag('${l.rounds} 轮心跳', softBg, muted),
                                if (l.wordsPerHour > 0) _metaTag('${l.wordsPerHour.toStringAsFixed(1)} 万字/时', softBg, muted),
                                if (l.wordsAdvanced > 0) _metaTag('+${fmtWords(l.wordsAdvanced)}', softBg, primaryCol),
                                if (hasChapRange)
                                  _metaTag('第${l.startChapterIdx}章 -> 第${l.endChapterIdx}章', softBg, muted),
                                if (hasProgRange)
                                  _metaTag('${l.startProgressPct.toStringAsFixed(1)}% -> ${l.endProgressPct.toStringAsFixed(1)}%', softBg, okCol),
                              ],
                            ),
                            if (l.endChapterTitle.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text('读至：${l.endChapterTitle}', style: TextStyle(fontSize: 11.5, color: muted), maxLines: 1, overflow: TextOverflow.ellipsis),
                            ],
                            if (l.errorMsg.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(l.errorMsg, style: TextStyle(fontSize: 11.5, color: dangerCol)),
                            ],
                          ],
                        ),
                      );
                    }),
                ],
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _statCell(String label, String val, Color muted) => Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: TextStyle(fontSize: 10.5, color: muted)),
            const SizedBox(height: 2),
            Text(val, style: tabularText.copyWith(fontSize: 13.5, fontWeight: FontWeight.w600)),
          ],
        ),
      );

  Widget _metaTag(String text, Color bg, Color fg) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(5)),
        child: Text(text, style: tabularText.copyWith(fontSize: 10.5, color: fg)),
      );

  Widget _compactBtn({
    required String label,
    required bool primary,
    required Color color,
    required Color borderCol,
    required VoidCallback? onTap,
  }) {
    return SizedBox(
      height: 34,
      child: Material(
        color: primary ? color : Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(8),
          side: primary ? BorderSide.none : BorderSide(color: borderCol),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: onTap,
          child: Center(
            child: Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: primary ? Colors.white : color,
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _fallbackCover(String title) => Container(
        color: AppColors.lightPrimary,
        alignment: Alignment.center,
        child: Text(
          title.isNotEmpty ? title.substring(0, 1) : '书',
          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 18),
        ),
      );
}
