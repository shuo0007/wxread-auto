import 'package:flutter/material.dart';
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
  bool _syncing = false;

  Future<void> _sync() async {
    setState(() => _syncing = true);
    try {
      await widget.store.syncShelf();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('书架同步完成，共 ${widget.store.books.length} 本')));
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('同步失败: $e')));
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  void _openBookSheet(BookItem b, bool runNow) {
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
        runImmediately: runNow,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final q = _query.trim().toLowerCase();
    final filtered = widget.store.books
        .where((b) => q.isEmpty || b.title.toLowerCase().contains(q) || b.author.toLowerCase().contains(q))
        .toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: '搜索书名或作者...',
                    prefixIcon: Icon(Icons.search, size: 20),
                    isDense: true,
                  ),
                  onChanged: (v) => setState(() => _query = v),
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
        Expanded(
          child: RefreshIndicator(
            onRefresh: widget.store.refreshBooks,
            child: filtered.isEmpty
                ? ListView(
                    children: const [
                      SizedBox(height: 80),
                      Center(child: Text('书架暂无缓存书籍，请点击「同步书架」', style: TextStyle(color: Colors.grey))),
                    ],
                  )
                : ListView.builder(
                    padding: const EdgeInsets.fromLTRB(14, 0, 14, 24),
                    itemCount: filtered.length,
                    itemBuilder: (_, idx) {
                      final b = filtered[idx];
                      return Card(
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Row(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(8),
                                child: SizedBox(
                                  width: 52,
                                  height: 74,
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
                                    Text(b.title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis),
                                    const SizedBox(height: 3),
                                    Text(
                                      '${b.author.isNotEmpty ? b.author : '未知作者'} · ${fmtWords(b.totalWords)} · ${b.progressPct.toStringAsFixed(0)}%',
                                      style: tabularText.copyWith(fontSize: 12, color: Colors.grey),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    const SizedBox(height: 6),
                                    LinearProgressIndicator(value: (b.progressPct / 100.0).clamp(0.0, 1.0), minHeight: 5, borderRadius: BorderRadius.circular(999)),
                                    const SizedBox(height: 8),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: FilledButton.tonal(
                                            style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                                            onPressed: () => _openBookSheet(b, true),
                                            child: const Text('配速开刷'),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: OutlinedButton(
                                            style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
                                            onPressed: () => _openBookSheet(b, false),
                                            child: const Text('设定时'),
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
        child: Text(title.isNotEmpty ? title.substring(0, 1) : '书', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 18)),
      );
}
