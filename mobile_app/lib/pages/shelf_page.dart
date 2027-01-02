import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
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
          SnackBar(content: Text('书架同步完成，共 ${widget.store.books.length} 本')),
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
        runImmediately: true,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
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
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: '搜索书名或作者...',
                    prefixIcon: Icon(Icons.search, size: 19),
                    isDense: true,
                  ),
                  onChanged: _onQueryChanged,
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: _syncing ? null : _sync,
                child: Text(_syncing ? '同步中' : '同步书架'),
              ),
            ],
          ),
        ),
        if (archiveEntries.isNotEmpty)
          SizedBox(
            height: 42,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              children: [
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text('全部 (${allBooks.length})', style: const TextStyle(fontSize: 12)),
                    selected: _selectedArchive.isEmpty,
                    onSelected: (_) {
                      HapticFeedback.selectionClick();
                      setState(() => _selectedArchive = '');
                    },
                  ),
                ),
                ...archiveEntries.map((e) => Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text('${e.key} (${e.value})', style: const TextStyle(fontSize: 12)),
                        selected: _selectedArchive == e.key,
                        onSelected: (_) {
                          HapticFeedback.selectionClick();
                          setState(() => _selectedArchive = _selectedArchive == e.key ? '' : e.key);
                        },
                      ),
                    )),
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
                    padding: const EdgeInsets.fromLTRB(14, 6, 14, 24),
                    itemCount: filtered.length,
                    separatorBuilder: (_, __) => Divider(height: 1, color: borderCol),
                    itemBuilder: (_, idx) {
                      final b = filtered[idx];
                      final isStarting = _startingBookId == b.bookId;
                      return RepaintBoundary(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          child: Row(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(6),
                                child: SizedBox(
                                  width: 48,
                                  height: 68,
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
                                    Text(
                                      b.title,
                                      style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    const SizedBox(height: 3),
                                    Text(
                                      '${b.author.isNotEmpty ? b.author : '未知作者'} · ${fmtWords(b.totalWords)}',
                                      style: tabularText.copyWith(fontSize: 12, color: muted),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    const SizedBox(height: 6),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: ClipRRect(
                                            borderRadius: BorderRadius.circular(999),
                                            child: LinearProgressIndicator(
                                              value: (b.progressPct / 100.0).clamp(0.0, 1.0),
                                              minHeight: 4,
                                              backgroundColor: isDark ? AppColors.darkSoft : AppColors.lightSoft,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Text('${b.progressPct.toStringAsFixed(0)}%', style: tabularText.copyWith(fontSize: 11, color: muted)),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: FilledButton(
                                            style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                                            onPressed: isStarting ? null : () => _quickStart(b),
                                            child: Text(isStarting ? '启动中...' : '直接开刷', style: const TextStyle(fontSize: 12)),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: OutlinedButton(
                                            style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
                                            onPressed: () => _openBookSheet(b),
                                            child: const Text('精细配置', style: TextStyle(fontSize: 12)),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ],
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

  Widget _fallbackCover(String title) => Container(
        color: AppColors.lightPrimary,
        alignment: Alignment.center,
        child: Text(
          title.isNotEmpty ? title.substring(0, 1) : '书',
          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 16),
        ),
      );
}
