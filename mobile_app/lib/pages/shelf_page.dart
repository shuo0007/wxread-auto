import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/book_detail_sheet.dart';
import '../widgets/speed_calculator_sheet.dart';

class ShelfPage extends StatefulWidget {
  final AppStore store;

  const ShelfPage({super.key, required this.store});

  @override
  State<ShelfPage> createState() => _ShelfPageState();
}

class _ShelfPageState extends State<ShelfPage> {
  String _query = '';
  String _selectedArchive = '';
  bool _syncing = false;
  String? _startingBookId;
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  void _onQueryChanged(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 120), () {
      if (mounted) setState(() => _query = v);
    });
  }

  Future<void> _sync() async {
    HapticFeedback.lightImpact();
    setState(() => _syncing = true);
    try {
      await widget.store.syncShelf();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('书架同步完成，共 ${widget.store.books.length} 本（字数后台自动补全）')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('同步失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  Future<void> _quickStart(BookItem b) async {
    HapticFeedback.lightImpact();
    setState(() => _startingBookId = b.bookId);
    try {
      await widget.store.quickStartBook(b);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已开始挂机《${b.title}》')));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _startingBookId = null);
    }
  }

  void _openBookSheet(BookItem b) {
    HapticFeedback.selectionClick();
    final existing = widget.store.tasks.where((t) => t.bookId == b.bookId).firstOrNull;
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => SpeedCalculatorSheet(
        store: widget.store,
        bookId: b.bookId,
        bookTitle: b.title,
        initialTotalWords: b.totalWords,
        initialProgressPct: b.progressPct,
        existingTask: existing,
        runImmediately: existing == null,
      ),
    );
  }

  void _openBookDetail(BookItem b) {
    HapticFeedback.selectionClick();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => BookDetailSheet(store: widget.store, bookId: b.bookId, initialTitle: b.title),
    );
  }

  void _openLongPressMenu(BookItem b) {
    HapticFeedback.mediumImpact();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(b.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis),
              const SizedBox(height: 8),
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: Icon(b.isFinished ? Icons.undo_rounded : Icons.check_circle_outline_rounded, color: b.isFinished ? muted : okCol),
                title: Text(b.isFinished ? '取消已读完状态' : '设为已读完（同步微信读书）'),
                onTap: () async {
                  Navigator.of(ctx).pop();
                  try {
                    await widget.store.markBookFinished(b.bookId, finished: !b.isFinished);
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text(!b.isFinished ? '《${b.title}》已设为已读完' : '已取消已读完状态')),
                      );
                    }
                  } catch (e) {
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('操作失败：$e')));
                    }
                  }
                },
              ),
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.history_rounded),
                title: const Text('查看详细刷读记录'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openBookDetail(b);
                },
              ),
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.tune_rounded),
                title: const Text('配置速度与定时'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openBookSheet(b);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final allBooks = widget.store.books;

    final archiveCounts = <String, int>{};
    for (final b in allBooks) {
      for (final a in b.archives) {
        final name = a.trim();
        if (name.isNotEmpty) archiveCounts[name] = (archiveCounts[name] ?? 0) + 1;
      }
    }
    final archiveEntries = archiveCounts.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));

    final q = _query.trim().toLowerCase();
    final filtered = allBooks.where((b) {
      if (_selectedArchive.isNotEmpty && !b.archives.contains(_selectedArchive)) return false;
      if (q.isEmpty) return true;
      return b.title.toLowerCase().contains(q) || b.author.toLowerCase().contains(q);
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
          child: Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: 36,
                  child: TextField(
                    style: const TextStyle(fontSize: 13),
                    decoration: const InputDecoration(
                      hintText: '搜索书名或作者...',
                      prefixIcon: Icon(Icons.search, size: 18),
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    ),
                    onChanged: _onQueryChanged,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                height: 36,
                child: FilledButton(
                  style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 12)),
                  onPressed: _syncing ? null : _sync,
                  child: Text(_syncing ? '同步中' : '同步书架', style: const TextStyle(fontSize: 12.5)),
                ),
              ),
            ],
          ),
        ),
        if (archiveEntries.isNotEmpty)
          SizedBox(
            height: 36,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              children: [
                _filterPill('全部 (${allBooks.length})', _selectedArchive.isEmpty, primaryCol, softBg, muted, () {
                  HapticFeedback.selectionClick();
                  setState(() => _selectedArchive = '');
                }),
                ...archiveEntries.map((e) => _filterPill('${e.key} (${e.value})', _selectedArchive == e.key, primaryCol, softBg, muted, () {
                      HapticFeedback.selectionClick();
                      setState(() => _selectedArchive = _selectedArchive == e.key ? '' : e.key);
                    })),
              ],
            ),
          ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: widget.store.refreshBooks,
            child: filtered.isEmpty
                ? ListView(
                    children: [
                      const SizedBox(height: 80),
                      Center(child: Text('书架暂无匹配书籍，请点击「同步书架」', style: TextStyle(color: muted))),
                    ],
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(14, 4, 14, 24),
                    itemCount: filtered.length,
                    separatorBuilder: (_, __) => Divider(height: 1, color: borderCol),
                    itemBuilder: (_, idx) {
                      final b = filtered[idx];
                      final isStarting = _startingBookId == b.bookId;
                      final pct = b.isFinished ? 100.0 : b.progressPct.clamp(0.0, 100.0);
                      return RepaintBoundary(
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () => _openBookDetail(b),
                          onLongPress: () => _openLongPressMenu(b),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 10),
                            child: Row(
                              children: [
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(5),
                                  child: SizedBox(
                                    width: 40,
                                    height: 56,
                                    child: b.coverUrl.isNotEmpty
                                        ? Image.network(b.coverUrl, fit: BoxFit.cover, errorBuilder: (_, __, ___) => _fallbackCover(b.title))
                                        : _fallbackCover(b.title),
                                  ),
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
                                              b.title,
                                              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5),
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                          ),
                                          if (b.isFinished)
                                            Container(
                                              margin: const EdgeInsets.only(left: 5),
                                              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                              decoration: BoxDecoration(
                                                borderRadius: BorderRadius.circular(999),
                                                color: okCol.withValues(alpha: 0.14),
                                              ),
                                              child: Text('已读完', style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w600, color: okCol)),
                                            ),
                                        ],
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '${b.author.isNotEmpty ? b.author : '未知作者'} · ${fmtWords(b.totalWords)}',
                                        style: tabularText.copyWith(fontSize: 11.5, color: muted),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                      const SizedBox(height: 5),
                                      Row(
                                        children: [
                                          Expanded(
                                            child: ClipRRect(
                                              borderRadius: BorderRadius.circular(999),
                                              child: LinearProgressIndicator(
                                                value: (pct / 100.0).clamp(0.0, 1.0),
                                                minHeight: 3.5,
                                                color: b.isFinished ? okCol : primaryCol,
                                                backgroundColor: softBg,
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 6),
                                          Text('${pct.toStringAsFixed(0)}%', style: tabularText.copyWith(fontSize: 10.5, color: muted)),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 8),
                                // Slim right-aligned compact actions (replaces bloated dual 42px buttons)
                                Material(
                                  color: primaryCol,
                                  borderRadius: BorderRadius.circular(7),
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(7),
                                    onTap: isStarting ? null : () => _quickStart(b),
                                    child: SizedBox(
                                      height: 30,
                                      child: Padding(
                                        padding: const EdgeInsets.symmetric(horizontal: 10),
                                        child: Center(
                                          child: Text(
                                            isStarting ? '...' : '开刷',
                                            style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w600),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 5),
                                Material(
                                  color: Colors.transparent,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(7),
                                    side: BorderSide(color: borderCol),
                                  ),
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(7),
                                    onTap: () => _openBookSheet(b),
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
                        ),
                      );
                    },
                  ),
          ),
        ),
      ],
    );
  }

  Widget _filterPill(String label, bool selected, Color primaryCol, Color softBg, Color muted, VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(right: 6, top: 3, bottom: 3),
      child: Material(
        color: selected ? primaryCol : softBg,
        borderRadius: BorderRadius.circular(999),
        child: InkWell(
          borderRadius: BorderRadius.circular(999),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 4),
            child: Center(
              child: Text(
                label,
                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w500, color: selected ? Colors.white : muted),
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
          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 15),
        ),
      );
}
