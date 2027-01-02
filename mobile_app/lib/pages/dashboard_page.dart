import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/book_cover_tile.dart';
import '../widgets/book_detail_sheet.dart';
import '../widgets/dual_ring_gauge.dart';
import '../widgets/motion.dart';
import '../widgets/permission_onboarding_sheet.dart';
import '../widgets/qr_login_dialog.dart';
import '../widgets/reading_bar_chart.dart';
import '../widgets/speed_calculator_sheet.dart';
import 'logs_page.dart';

class DashboardPage extends StatefulWidget {
  final AppStore store;
  final void Function(int tabIndex) onSwitchTab;

  const DashboardPage({super.key, required this.store, required this.onSwitchTab});

  @override
  State<DashboardPage> createState() => _DashboardPageState();
}

class _DashboardPageState extends State<DashboardPage> {
  static const _randomHourPresets = [2.0, 4.0, 6.0, 8.0];
  bool _updatingRandom = false;
  bool _progressExpanded = false;

  Future<void> _confirmClearLogs(BuildContext context) async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('清除全部执行记录', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
        content: const Text('确定清空本地保存的执行记录吗？微信读书云端已同步的阅读时长不受影响。', style: TextStyle(fontSize: 13)),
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
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已清除执行记录')));
      }
    }
  }

  void _openPermissionSheet(BuildContext context) {
    showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => PermissionOnboardingSheet(store: widget.store),
    );
  }

  void _openBookDetail(BuildContext context, String bookId, String title) {
    HapticFeedback.selectionClick();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => BookDetailSheet(store: widget.store, bookId: bookId, initialTitle: title),
    );
  }

  void _openProgressLongPressMenu(BuildContext context, ProgressBookItem item) {
    HapticFeedback.mediumImpact();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final existingTask = widget.store.tasks.where((t) => t.id == item.taskId).firstOrNull;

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
              Text(item.bookTitle, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis),
              const SizedBox(height: 2),
              Text(
                '当前进度 ${item.progressPct.toStringAsFixed(1)}% · ${fmtWords(item.totalWords)}',
                style: tabularText.copyWith(fontSize: 12, color: muted),
              ),
              const SizedBox(height: 10),
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: Icon(
                  item.isFinished ? Icons.undo_rounded : Icons.check_circle_outline_rounded,
                  color: item.isFinished ? muted : okCol,
                ),
                title: Text(item.isFinished ? '取消已读完状态' : '设为已读完（同步微信读书）'),
                subtitle: Text(
                  item.isFinished ? '恢复未读完状态，可继续安排刷读' : '同步官方读完标记并自动停刷该书计划',
                  style: TextStyle(fontSize: 11.5, color: muted),
                ),
                onTap: () async {
                  Navigator.of(ctx).pop();
                  try {
                    final res = await widget.store.markBookFinished(item.bookId, finished: !item.isFinished);
                    final synced = res['official_synced'] == true;
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            !item.isFinished
                                ? (synced ? '《${item.bookTitle}》已设为已读完并同步微信读书' : '《${item.bookTitle}》已设为已读完')
                                : '已取消《${item.bookTitle}》的已读完状态',
                          ),
                        ),
                      );
                    }
                  } catch (e) {
                    if (context.mounted) {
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
                  _openBookDetail(context, item.bookId, item.bookTitle);
                },
              ),
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.tune_rounded),
                title: const Text('配置阅读速度与时长'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  showModalBottomSheet(
                    context: context,
                    isScrollControlled: true,
                    useSafeArea: true,
                    builder: (_) => SpeedCalculatorSheet(
                      store: widget.store,
                      bookId: item.bookId,
                      bookTitle: item.bookTitle,
                      initialTotalWords: item.totalWords,
                      initialProgressPct: item.progressPct,
                      existingTask: existingTask,
                      runImmediately: existingTask == null,
                    ),
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _setIdleRandom({bool? enabled, double? dailyHours, bool reshuffle = false}) async {
    HapticFeedback.lightImpact();
    setState(() => _updatingRandom = true);
    try {
      final res = await widget.store.updateIdleRandom(
        enabled: enabled,
        dailyHours: dailyHours,
        reshuffle: reshuffle,
      );
      if (mounted) {
        final on = res['enabled'] == true;
        final hrs = (res['daily_hours'] as num?)?.toDouble() ?? 2.0;
        final msg = reshuffle
            ? '已重新随机打散今日空闲刷读时段'
            : (on ? '空闲随机模式已开启（每日 ${hrs.toStringAsFixed(hrs == hrs.roundToDouble() ? 0 : 1)}h）' : '空闲随机模式已关闭');
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('更新失败：$e')));
      }
    } finally {
      if (mounted) setState(() => _updatingRandom = false);
    }
  }

  Future<void> _promptCustomRandomHours(double currentHours) async {
    final ctrl = TextEditingController(text: currentHours.toStringAsFixed(1));
    final result = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('自定义每日随机刷读小时', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(hintText: '例如 3.5', suffixText: '小时'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('取消')),
          FilledButton(
            onPressed: () {
              final v = double.tryParse(ctrl.text.trim());
              if (v != null && v >= 0.5 && v <= 16.0) Navigator.of(ctx).pop(v);
            },
            child: const Text('确定'),
          ),
        ],
      ),
    );
    if (result != null) {
      await _setIdleRandom(enabled: true, dailyHours: result);
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final d = store.dashboard;
    if (d == null) {
      if (store.dashboardError != null) {
        final isDark = Theme.of(context).brightness == Brightness.dark;
        final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
        final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;
        return RefreshIndicator(
          onRefresh: store.refreshAll,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 48, 16, 24),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    children: [
                      Icon(Icons.cloud_off_rounded, size: 32, color: dangerCol),
                      const SizedBox(height: 10),
                      const Text('首页数据加载失败', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                      const SizedBox(height: 6),
                      Text(
                        store.dashboardError!,
                        textAlign: TextAlign.center,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12, color: muted),
                      ),
                      const SizedBox(height: 14),
                      FilledButton(
                        onPressed: () {
                          HapticFeedback.lightImpact();
                          store.refreshAll();
                        },
                        child: const Text('重新加载'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        );
      }
      return const DashboardSkeleton();
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final softBg = isDark ? AppColors.darkSoft : AppColors.lightSoft;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;

    final g = d.guard;
    final perm = store.permStatus;
    final ir = d.idleRandom;
    final runningMap = {for (final t in d.runningTasks) t.id: t};

    // Accurate guard wording: distinguish DND vs phone-reading vs manual pause
    final String guardTitle;
    final String guardSub;
    final Color guardDot;
    if (g.muted) {
      guardTitle = g.muteSource == 'android_app' ? '手机阅读检测 · 看书中已暂停' : '挂机已手动暂停';
      guardSub = g.muteSource == 'android_app' ? '检测到微信读书在前台，退出冷却后自动续刷' : '点击右上角按钮可随时恢复自动刷读';
      guardDot = warnCol;
    } else if (g.phoneActive) {
      final remMin = ((g.cooldownRemainingSeconds + 59) ~/ 60).clamp(1, 60);
      guardTitle = '手机阅读检测 · 冷却等待中';
      guardSub = '刚检测到手机阅读《${g.lastPhoneBook.isNotEmpty ? g.lastPhoneBook : '微信读书'}》，约 $remMin 分钟后自动续刷';
      guardDot = warnCol;
    } else if (g.inDnd) {
      guardTitle = '免打扰时段 · 暂停自动触发';
      guardSub = '当前处于免打扰窗口（${g.dndLabel}），手动开刷不受影响';
      guardDot = warnCol;
    } else if (!perm.allGranted) {
      guardTitle = '开启手机阅读自动检测';
      guardSub = '已授权 ${perm.grantedCount}/3 项，授权后打开微信读书秒停挂机';
      guardDot = primaryCol;
    } else {
      guardTitle = '手机阅读检测 · 守护正常';
      guardSub = perm.accessibilityEnabled ? '0ms 无障碍极速模式已启用，打开微信读书即停' : '打开微信读书自动暂停，退出冷却后自动续刷';
      guardDot = okCol;
    }

    final progressItems = d.progressBooks;
    final visibleProgress = (_progressExpanded || progressItems.length <= 4)
        ? progressItems
        : progressItems.take(4).toList();
    final hiddenProgressCount = progressItems.length - visibleProgress.length;
    final fallbackBooks = progressItems.isEmpty ? store.books.take(4).toList() : const <BookItem>[];

    return RefreshIndicator(
      onRefresh: store.refreshAll,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
        children: [
          // 1. Today Precision Metric Strip
          Card(
            child: Padding(
              padding: const EdgeInsets.all(15),
              child: ValueListenableBuilder<int>(
                valueListenable: store.clockTick,
                builder: (context, _, __) {
                  final liveToday = store.liveTodaySeconds;
                  final goalSec = (d.dailyGoalMinutes * 60).clamp(300, 86400);
                  final goalPct = (liveToday / goalSec).clamp(0.0, 1.0);
                  final autoShare = liveToday > 0 ? ((liveToday - d.manualTodaySeconds) / liveToday).clamp(0.0, 1.0) : 0.0;
                  return Column(
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('今日累计阅读 · 目标 ${fmtDurationHours(d.dailyGoalMinutes)}', style: TextStyle(color: muted, fontSize: 12)),
                                const SizedBox(height: 5),
                                Text(
                                  fmtSec(liveToday),
                                  style: tabularText.copyWith(fontSize: 27, fontWeight: FontWeight.w700, letterSpacing: -0.6),
                                ),
                                const SizedBox(height: 5),
                                Text(
                                  '云端挂机 ${fmtSec(liveToday - d.manualTodaySeconds)} · 手机手读 ${fmtSec(d.manualTodaySeconds)}',
                                  style: tabularText.copyWith(color: muted, fontSize: 11.5),
                                ),
                              ],
                            ),
                          ),
                          DualRingGauge(outerProgress: goalPct, innerProgress: autoShare),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.only(top: 10),
                        decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                        child: Row(
                          children: [
                            Expanded(child: _kpiCell('进行中', '${d.runningTasks.length} 本', muted)),
                            Expanded(child: _kpiCell('书架藏书', '${d.booksCount} 本', muted)),
                            Expanded(child: _kpiCell('已建计划', '${d.tasksCount} 本', muted)),
                          ],
                        ),
                      ),
                    ],
                  );
                },
              ),
            ),
          ),

          // 2. Home Compact Idle-Random Mode Card (空闲随机模式)
          Card(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 12, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 7,
                        height: 7,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: ir.enabled ? primaryCol : muted.withValues(alpha: 0.4),
                        ),
                      ),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text('空闲随机模式', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                      ),
                      if (ir.enabled)
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          tooltip: '重新随机打散时段',
                          icon: Icon(Icons.shuffle_rounded, size: 17, color: muted),
                          onPressed: _updatingRandom ? null : () => _setIdleRandom(enabled: true, reshuffle: true),
                        ),
                      Transform.scale(
                        scale: 0.82,
                        child: Switch(
                          value: ir.enabled,
                          onChanged: _updatingRandom ? null : (v) => _setIdleRandom(enabled: v),
                        ),
                      ),
                    ],
                  ),
                  Text(
                    ir.enabled
                        ? _idleRandomSummary(ir)
                        : '趁你不看书的空闲时间，从已排好书里随机挑时长穿插刷读',
                    style: tabularText.copyWith(fontSize: 11.5, color: muted),
                  ),
                  const SizedBox(height: 9),
                  Row(
                    children: [
                      ..._randomHourPresets.map((h) {
                        final sel = ir.enabled && (ir.dailyHours - h).abs() < 0.08;
                        return Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: _tinyChip(
                            label: '${h.toInt()}h',
                            selected: sel,
                            primaryCol: primaryCol,
                            softBg: softBg,
                            muted: muted,
                            onTap: _updatingRandom ? null : () => _setIdleRandom(enabled: true, dailyHours: h),
                          ),
                        );
                      }),
                      _tinyChip(
                        label: ir.enabled && !_randomHourPresets.any((h) => (ir.dailyHours - h).abs() < 0.08)
                            ? '${ir.dailyHours.toStringAsFixed(1)}h'
                            : '自定义',
                        selected: ir.enabled && !_randomHourPresets.any((h) => (ir.dailyHours - h).abs() < 0.08),
                        primaryCol: primaryCol,
                        softBg: softBg,
                        muted: muted,
                        onTap: _updatingRandom ? null : () => _promptCustomRandomHours(ir.dailyHours),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),

          // 3. Home Reading Progress List (Tap for Detail & Logs, Long-Press to Mark Finished!)
          Card(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Text('刷书进度', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                      const SizedBox(width: 6),
                      Text('左滑已读完 · 右滑配置', style: TextStyle(fontSize: 11, color: muted)),
                      const Spacer(),
                      GestureDetector(
                        onTap: () => widget.onSwitchTab(1),
                        child: Text('去书架选书', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: primaryCol)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  if (progressItems.isNotEmpty) ...[
                    ...visibleProgress.map((item) {
                      final liveTask = runningMap[item.taskId];
                      return _progressBookRow(
                        context: context,
                        item: item,
                        liveTask: liveTask,
                        isDark: isDark,
                        muted: muted,
                        borderCol: borderCol,
                        softBg: softBg,
                        primaryCol: primaryCol,
                        okCol: okCol,
                        warnCol: warnCol,
                        dangerCol: dangerCol,
                      );
                    }),
                    if (progressItems.length > 4)
                      InkWell(
                        onTap: () {
                          HapticFeedback.selectionClick();
                          setState(() => _progressExpanded = !_progressExpanded);
                        },
                        child: Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(vertical: 9),
                          decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                          alignment: Alignment.center,
                          child: Text(
                            _progressExpanded ? '收起部分书籍' : '展开其余 $hiddenProgressCount 本',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: primaryCol),
                          ),
                        ),
                      ),
                  ]
                  else if (fallbackBooks.isNotEmpty)
                    ...fallbackBooks.map((b) => Container(
                          decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                          padding: const EdgeInsets.symmetric(vertical: 9),
                          child: InkWell(
                            onTap: () => _openBookDetail(context, b.bookId, b.title),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(b.title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                                      const SizedBox(height: 2),
                                      Text('${fmtWords(b.totalWords)} · ${b.progressPct.toStringAsFixed(0)}%', style: tabularText.copyWith(fontSize: 11.5, color: muted)),
                                    ],
                                  ),
                                ),
                                _miniActionPill(
                                  label: '开刷',
                                  bg: primaryCol,
                                  fg: Colors.white,
                                  onTap: () async {
                                    HapticFeedback.lightImpact();
                                    await store.quickStartBook(b);
                                  },
                                ),
                              ],
                            ),
                          ),
                        ))
                  else
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      child: Text('暂无刷书计划，点击右上角去书架选书', style: TextStyle(fontSize: 12.5, color: muted)),
                    ),
                ],
              ),
            ),
          ),

          // 4. Compact Deduplicated Guard Status Strip
          Card(
            color: (g.muted || g.phoneActive || g.inDnd) ? warnCol.withValues(alpha: 0.08) : null,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
              child: Row(
                children: [
                  Container(width: 8, height: 8, decoration: BoxDecoration(shape: BoxShape.circle, color: guardDot)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(guardTitle, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12.5)),
                        const SizedBox(height: 2),
                        Text(guardSub, style: TextStyle(fontSize: 11.5, color: muted)),
                      ],
                    ),
                  ),
                  if (!perm.allGranted && !g.muted) ...[
                    const SizedBox(width: 8),
                    _miniActionPill(
                      label: '开启权限',
                      bg: primaryCol.withValues(alpha: 0.12),
                      fg: primaryCol,
                      onTap: () => _openPermissionSheet(context),
                    ),
                  ] else if (g.muted) ...[
                    const SizedBox(width: 8),
                    _miniActionPill(
                      label: '恢复',
                      bg: primaryCol,
                      fg: Colors.white,
                      onTap: () async {
                        HapticFeedback.mediumImpact();
                        await store.resumeAutoReading();
                      },
                    ),
                  ],
                ],
              ),
            ),
          ),

          // Account prompt if unbound
          if (d.account == null)
            Card(
              child: ListTile(
                dense: true,
                title: const Text('尚未绑定微信读书账号', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                subtitle: Text('扫码登录后自动同步书架', style: TextStyle(fontSize: 11.5, color: muted)),
                trailing: _miniActionPill(
                  label: '扫码',
                  bg: primaryCol,
                  fg: Colors.white,
                  onTap: () => showDialog(context: context, builder: (_) => QrLoginDialog(store: store, reauth: false)),
                ),
              ),
            ),

          // 5. 7-Day Hours Bar Chart
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Container(
              padding: const EdgeInsets.only(top: 14),
              decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('近 7 日阅读趋势（小时）', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                      GestureDetector(
                        onTap: () => widget.onSwitchTab(2),
                        child: Text('自动排程', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: primaryCol)),
                      ),
                    ],
                  ),
                  ReadingBarChart(points: store.weeklyDaily, dailyGoalMinutes: d.dailyGoalMinutes),
                ],
              ),
            ),
          ),

          // 6. Recent Logs (tap to view that book's detailed history)
          Padding(
            padding: const EdgeInsets.only(top: 14),
            child: Container(
              padding: const EdgeInsets.only(top: 14),
              decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Text('最近执行记录', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                      const Spacer(),
                      GestureDetector(
                        onTap: () {
                          HapticFeedback.selectionClick();
                          Navigator.of(context).push(MaterialPageRoute(builder: (_) => LogsPage(store: store)));
                        },
                        child: Text('全部', style: TextStyle(color: primaryCol, fontSize: 12, fontWeight: FontWeight.w500)),
                      ),
                      const SizedBox(width: 12),
                      GestureDetector(
                        onTap: () => _confirmClearLogs(context),
                        child: Text('清除记录', style: TextStyle(color: dangerCol, fontSize: 12)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  if (d.recentLogs.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Text('暂无执行记录', style: TextStyle(color: muted, fontSize: 12.5)),
                    )
                  else
                    ...d.recentLogs.take(6).map((l) => InkWell(
                          onTap: l.bookId.isNotEmpty ? () => _openBookDetail(context, l.bookId, l.bookTitle) : null,
                          child: Container(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            decoration: BoxDecoration(border: Border(bottom: BorderSide(color: borderCol))),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(l.bookTitle, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500), maxLines: 1, overflow: TextOverflow.ellipsis),
                                      const SizedBox(height: 2),
                                      Text(
                                        '${l.startedAt.length >= 16 ? l.startedAt.substring(0, 16).replaceFirst('T', ' ') : l.startedAt} · ${l.triggerSourceLabel}',
                                        style: tabularText.copyWith(fontSize: 11, color: muted),
                                      ),
                                    ],
                                  ),
                                ),
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(fmtSecHours(l.actualSeconds), style: tabularText.copyWith(fontWeight: FontWeight.w600, fontSize: 12.5)),
                                    Text(l.statusLabel, style: TextStyle(fontSize: 11, color: muted)),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        )),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _idleRandomSummary(IdleRandomState ir) {
    final allocH = (ir.allocatedMinutes / 60.0).toStringAsFixed(1);
    final budgetH = ir.dailyHours.toStringAsFixed(ir.dailyHours == ir.dailyHours.roundToDouble() ? 0 : 1);
    final next = ir.nextSlice;
    if (next != null && next.plannedStartAt.length >= 16) {
      final hm = next.plannedStartAt.substring(11, 16);
      return '今日已随机排 ${allocH}h / ${budgetH}h · ${ir.poolBooksCount} 本书 · 下段 $hm《${next.bookTitle}》';
    }
    if (ir.poolBooksCount == 0) {
      return '已开启（每日 ${budgetH}h），请先在书架为书籍建计划后自动纳入随机池';
    }
    return '今日已随机排 ${allocH}h / ${budgetH}h · ${ir.poolBooksCount} 本书空闲穿插';
  }

  Widget _progressBookRow({
    required BuildContext context,
    required ProgressBookItem item,
    required TaskItem? liveTask,
    required bool isDark,
    required Color muted,
    required Color borderCol,
    required Color softBg,
    required Color primaryCol,
    required Color okCol,
    required Color warnCol,
    required Color dangerCol,
  }) {
    final isRunning = item.status == 'running';
    final isYield = item.status == 'yielding';
    final pct = item.isFinished ? 100.0 : item.progressPct.clamp(0.0, 100.0);

    final existingTask = widget.store.tasks.where((t) => t.id == item.taskId).firstOrNull;

    return Dismissible(
      key: ValueKey('pb_${item.bookId}_${item.taskId}'),
      background: Container(
        alignment: Alignment.centerLeft,
        padding: const EdgeInsets.only(left: 16),
        color: primaryCol.withValues(alpha: 0.14),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.tune_rounded, size: 16, color: primaryCol),
            const SizedBox(width: 6),
            Text('配置计划', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: primaryCol)),
          ],
        ),
      ),
      secondaryBackground: Container(
        alignment: Alignment.centerRight,
        padding: const EdgeInsets.only(right: 16),
        color: (item.isFinished ? muted : okCol).withValues(alpha: 0.14),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              item.isFinished ? '取消已读完' : '设为已读完',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: item.isFinished ? muted : okCol),
            ),
            const SizedBox(width: 6),
            Icon(
              item.isFinished ? Icons.undo_rounded : Icons.check_circle_outline_rounded,
              size: 16,
              color: item.isFinished ? muted : okCol,
            ),
          ],
        ),
      ),
      confirmDismiss: (direction) async {
        HapticFeedback.mediumImpact();
        if (direction == DismissDirection.startToEnd) {
          showModalBottomSheet(
            context: context,
            isScrollControlled: true,
            useSafeArea: true,
            builder: (_) => SpeedCalculatorSheet(
              store: widget.store,
              bookId: item.bookId,
              bookTitle: item.bookTitle,
              initialTotalWords: item.totalWords,
              initialProgressPct: item.progressPct,
              existingTask: existingTask,
              runImmediately: existingTask == null,
            ),
          );
          return false;
        }
        try {
          final res = await widget.store.markBookFinished(item.bookId, finished: !item.isFinished);
          final synced = res['official_synced'] == true;
          if (context.mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(
                  !item.isFinished
                      ? (synced ? '《${item.bookTitle}》已设为已读完并同步微信读书' : '《${item.bookTitle}》已设为已读完')
                      : '已取消《${item.bookTitle}》的已读完状态',
                ),
              ),
            );
          }
        } catch (e) {
          if (context.mounted) {
            ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('操作失败：$e')));
          }
        }
        return false;
      },
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => _openBookDetail(context, item.bookId, item.bookTitle),
        onLongPress: () => _openProgressLongPressMenu(context, item),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
          child: ValueListenableBuilder<int>(
            valueListenable: widget.store.clockTick,
            builder: (context, _, __) {
              final liveSec = liveTask != null ? widget.store.liveTaskSeconds(liveTask) : item.elapsedSeconds;
              final subLine = isRunning
                  ? '已读 ${fmtSec(liveSec)} / ${fmtDurationHours(item.targetMinutes)} · ${pct.toStringAsFixed(1)}%'
                  : isYield
                      ? (item.lastError.isNotEmpty ? item.lastError : '手机在读暂停中，冷却后继续')
                      : item.isFinished
                          ? '已读完 · ${fmtWords(item.totalWords)}'
                          : '${pct.toStringAsFixed(1)}%${item.currentChapterIdx > 0 ? ' · 第${item.currentChapterIdx}章' : ''}${item.etaHours > 0 ? ' · 约剩 ${item.etaHours.toStringAsFixed(1)}h' : ' · ${fmtDurationHours(item.targetMinutes)}'}';

              return Row(
                children: [
                  BookCoverTile(
                    bookId: item.bookId,
                    title: item.bookTitle,
                    coverUrl: item.coverUrl,
                    width: 34,
                    height: 48,
                    radius: 5,
                  ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          if (isRunning) ...[
                            BreathingDot(color: okCol, size: 7),
                            const SizedBox(width: 6),
                          ],
                          Expanded(
                            child: Text(
                              item.bookTitle,
                              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          if (item.isFinished)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(999),
                                color: okCol.withValues(alpha: 0.14),
                              ),
                              child: Text('已读完', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: okCol)),
                            )
                          else if (item.isActive)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(999),
                                color: (isYield ? warnCol : primaryCol).withValues(alpha: 0.12),
                              ),
                              child: Text(
                                item.statusLabel,
                                style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: isYield ? warnCol : primaryCol),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 5),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(999),
                        child: LinearProgressIndicator(
                          value: (pct / 100.0).clamp(0.0, 1.0),
                          minHeight: 4,
                          color: item.isFinished ? okCol : (isYield ? warnCol : primaryCol),
                          backgroundColor: softBg,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        subLine,
                        style: tabularText.copyWith(fontSize: 11, color: muted),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                if (item.isActive)
                  _miniActionPill(
                    label: '停止',
                    bg: dangerCol.withValues(alpha: 0.12),
                    fg: dangerCol,
                    onTap: () async {
                      HapticFeedback.mediumImpact();
                      await widget.store.stopTaskOptimistic(item.taskId);
                    },
                  )
                else if (!item.isFinished)
                  _miniActionPill(
                    label: '续刷',
                    bg: primaryCol,
                    fg: Colors.white,
                    onTap: () async {
                      HapticFeedback.lightImpact();
                      try {
                        await widget.store.startTaskById(item.taskId);
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已开始挂机《${item.bookTitle}》')));
                        }
                      } catch (e) {
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
                        }
                      }
                    },
                  ),
              ],
            );
          },
        ),
      ),
      ),
    );
  }

  Widget _miniActionPill({required String label, required Color bg, required Color fg, required VoidCallback onTap}) {
    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(7),
      child: InkWell(
        borderRadius: BorderRadius.circular(7),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          child: Text(label, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: fg)),
        ),
      ),
    );
  }

  Widget _tinyChip({
    required String label,
    required bool selected,
    required Color primaryCol,
    required Color softBg,
    required Color muted,
    required VoidCallback? onTap,
  }) {
    return Material(
      color: selected ? primaryCol : softBg,
      borderRadius: BorderRadius.circular(7),
      child: InkWell(
        borderRadius: BorderRadius.circular(7),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          child: Text(
            label,
            style: tabularText.copyWith(fontSize: 11.5, fontWeight: FontWeight.w600, color: selected ? Colors.white : muted),
          ),
        ),
      ),
    );
  }

  Widget _kpiCell(String label, String value, Color muted) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 11, color: muted)),
          const SizedBox(height: 2),
          Text(value, style: tabularText.copyWith(fontSize: 14, fontWeight: FontWeight.w600)),
        ],
      );
}
