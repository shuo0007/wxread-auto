import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/book_detail_sheet.dart';

class LogsPage extends StatefulWidget {
  final AppStore store;

  const LogsPage({super.key, required this.store});

  @override
  State<LogsPage> createState() => _LogsPageState();
}

class _LogsPageState extends State<LogsPage> {
  static const _filters = [
    ('all', '全部'),
    ('running', '刷读中'),
    ('completed', '已完成'),
    ('failed', '执行失败'),
    ('stopped', '已停止'),
    ('interrupted', '已中断'),
  ];

  String _status = 'all';
  bool _loading = true;
  List<RunLogItem> _logs = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final list = await widget.store.api.fetchLogs(status: _status, limit: 150);
      if (mounted) setState(() => _logs = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _confirmClear() async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('清除全部执行记录', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
        content: const Text('确定清空本地保存的全部执行记录吗？微信读书云端已同步的阅读时长不受影响。', style: TextStyle(fontSize: 13)),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('取消')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: dangerCol),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('确认清除'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await widget.store.api.clearLogs();
      await widget.store.refreshDashboard().catchError((_) {});
      await _load();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已清除全部执行记录')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;

    return Scaffold(
      appBar: AppBar(
        title: const Text('全部执行记录', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
        actions: [
          TextButton(
            onPressed: _logs.isEmpty ? null : _confirmClear,
            child: Text('清除记录', style: TextStyle(color: dangerCol, fontSize: 12.5)),
          ),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Container(height: 1, color: borderCol),
        ),
      ),
      body: Column(
        children: [
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              children: _filters.map((f) {
                final sel = _status == f.$1;
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: GestureDetector(
                    onTap: () {
                      HapticFeedback.selectionClick();
                      setState(() => _status = f.$1);
                      _load();
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: sel ? primaryCol : softBg,
                      ),
                      child: Text(
                        f.$2,
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: sel ? Colors.white : muted,
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
                : RefreshIndicator(
                    onRefresh: _load,
                    child: _logs.isEmpty
                        ? ListView(
                            children: [
                              const SizedBox(height: 80),
                              Center(child: Text('暂无符合条件的执行记录', style: TextStyle(color: muted, fontSize: 13))),
                            ],
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.fromLTRB(14, 4, 14, 24),
                            itemCount: _logs.length,
                            separatorBuilder: (_, __) => Divider(height: 1, color: borderCol),
                            itemBuilder: (ctx, i) {
                              final l = _logs[i];
                              final stCol = l.status == 'completed'
                                  ? okCol
                                  : (l.status == 'running' ? primaryCol : (l.status == 'failed' ? dangerCol : warnCol));
                              final timeStr = l.startedAt.length >= 16
                                  ? l.startedAt.substring(0, 16).replaceFirst('T', ' ')
                                  : l.startedAt;
                              final extra = <String>[
                                l.triggerSourceLabel,
                                if (l.wordsAdvanced > 0) '+${fmtWords(l.wordsAdvanced)}',
                                if (l.startChapterIdx > 0 && l.endChapterIdx > 0)
                                  '第${l.startChapterIdx}->${l.endChapterIdx}章',
                              ].join(' · ');

                              return InkWell(
                                onTap: l.bookId.isNotEmpty
                                    ? () {
                                        showModalBottomSheet(
                                          context: ctx,
                                          isScrollControlled: true,
                                          useSafeArea: true,
                                          builder: (_) => BookDetailSheet(
                                            store: widget.store,
                                            bookId: l.bookId,
                                            initialTitle: l.bookTitle,
                                          ),
                                        );
                                      }
                                    : null,
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(vertical: 10),
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              l.bookTitle,
                                              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                            const SizedBox(height: 2.5),
                                            Text(
                                              '$timeStr · $extra',
                                              style: tabularText.copyWith(fontSize: 11, color: muted),
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                            if (l.errorMsg.isNotEmpty) ...[
                                              const SizedBox(height: 2),
                                              Text(
                                                l.errorMsg,
                                                style: TextStyle(fontSize: 11, color: dangerCol),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ],
                                          ],
                                        ),
                                      ),
                                      const SizedBox(width: 10),
                                      Column(
                                        crossAxisAlignment: CrossAxisAlignment.end,
                                        children: [
                                          Text(
                                            fmtSecHours(l.actualSeconds),
                                            style: tabularText.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600),
                                          ),
                                          const SizedBox(height: 2),
                                          Container(
                                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                                            decoration: BoxDecoration(
                                              borderRadius: BorderRadius.circular(999),
                                              color: stCol.withValues(alpha: 0.12),
                                            ),
                                            child: Text(
                                              l.statusLabel,
                                              style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: stCol),
                                            ),
                                          ),
                                        ],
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
      ),
    );
  }
}
