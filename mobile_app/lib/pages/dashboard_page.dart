import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/dual_ring_gauge.dart';
import '../widgets/motion.dart';
import '../widgets/permission_onboarding_sheet.dart';
import '../widgets/qr_login_dialog.dart';
import '../widgets/reading_bar_chart.dart';

class DashboardPage extends StatelessWidget {
  final AppStore store;
  final void Function(int tabIndex) onSwitchTab;

  const DashboardPage({super.key, required this.store, required this.onSwitchTab});

  void _openPauseSheet(BuildContext context) {
    HapticFeedback.lightImpact();
    showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      builder: (_) => PauseDurationSheet(
        onSelect: (minutes) async {
          try {
            await store.pauseAutoReading(minutes: minutes);
            if (context.mounted) {
              final label = minutes == 0
                  ? '已暂停挂机，直到你手动恢复'
                  : (minutes >= 60 ? '已暂停挂机 ${minutes ~/ 60} 小时' : '已暂停挂机 $minutes 分钟');
              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(label)));
            }
          } catch (e) {
            if (context.mounted) {
              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('操作失败：$e')));
            }
          }
        },
      ),
    );
  }

  void _openPermissionSheet(BuildContext context) {
    showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => PermissionOnboardingSheet(store: store),
    );
  }

  @override
  Widget build(BuildContext context) {
    final d = store.dashboard;
    if (d == null) {
      return const DashboardSkeleton();
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final okCol = isDark ? AppColors.darkOk : AppColors.lightOk;
    final warnCol = isDark ? AppColors.darkWarn : AppColors.lightWarn;
    final dangerCol = isDark ? AppColors.darkDanger : AppColors.lightDanger;
    final primaryCol = isDark ? AppColors.darkPrimary : AppColors.lightPrimary;

    final g = d.guard;
    final perm = store.permStatus;

    final runningBookIds = d.runningTasks.map((t) => t.bookId).toSet();
    final idleTasks = store.tasks.where((t) => !t.isActive && !runningBookIds.contains(t.bookId)).take(3).toList();
    final quickBooks = idleTasks.isEmpty
        ? store.books.where((b) => !runningBookIds.contains(b.bookId)).take(3).toList()
        : const <BookItem>[];

    return RefreshIndicator(
      onRefresh: store.refreshAll,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
        children: [
          // 1. Linear Precision Today Metric Strip (Zero dark-card inversion in light mode!)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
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
                                Text('今日累计阅读', style: TextStyle(color: muted, fontSize: 12.5)),
                                const SizedBox(height: 6),
                                Text(
                                  fmtSec(liveToday),
                                  style: tabularText.copyWith(fontSize: 28, fontWeight: FontWeight.w700, letterSpacing: -0.6),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  '云端挂机 ${fmtSec(liveToday - d.manualTodaySeconds)} · 手机手读 ${fmtSec(d.manualTodaySeconds)}',
                                  style: tabularText.copyWith(color: muted, fontSize: 12),
                                ),
                              ],
                            ),
                          ),
                          DualRingGauge(outerProgress: goalPct, innerProgress: autoShare),
                        ],
                      ),
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.only(top: 12),
                        decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                        child: Row(
                          children: [
                            Expanded(child: _kpiCell('进行中', '${d.runningTasks.length} 本', muted)),
                            Expanded(child: _kpiCell('书架藏书', '${d.booksCount} 本', muted)),
                            Expanded(child: _kpiCell('阅读计划', '${d.tasksCount} 个', muted)),
                          ],
                        ),
                      ),
                    ],
                  );
                },
              ),
            ),
          ),

          // 2. Running Tasks (scoped 1s tick via clockTick)
          if (d.runningTasks.isNotEmpty) ...[
            const Padding(
              padding: EdgeInsets.fromLTRB(2, 4, 2, 8),
              child: Text('正在进行的阅读', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
            ),
            ...d.runningTasks.map((t) => Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: ValueListenableBuilder<int>(
                      valueListenable: store.clockTick,
                      builder: (context, _, __) {
                        final live = store.liveTaskSeconds(t);
                        final pct = (live / (t.targetMinutes * 60).clamp(60, 86400)).clamp(0.0, 1.0);
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                if (t.status == 'running') ...[
                                  BreathingDot(color: okCol, size: 8),
                                  const SizedBox(width: 8),
                                ],
                                Expanded(child: Text(t.bookTitle, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14.5))),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(999),
                                    color: (t.status == 'yielding' ? warnCol : primaryCol).withValues(alpha: 0.12),
                                  ),
                                  child: Text(
                                    t.statusLabel,
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      color: t.status == 'yielding' ? warnCol : primaryCol,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              t.status == 'yielding'
                                  ? (t.lastError.isNotEmpty ? t.lastError : '检测到你在看书，挂机已自动暂停，读完继续')
                                  : '已读 ${fmtSec(live)} / ${t.targetMinutes} 分钟 · 第${t.currentChapterIdx}章 (${t.progressPct.toStringAsFixed(1)}%)',
                              style: tabularText.copyWith(fontSize: 12, color: muted),
                            ),
                            const SizedBox(height: 8),
                            ClipRRect(
                              borderRadius: BorderRadius.circular(999),
                              child: LinearProgressIndicator(
                                value: pct,
                                minHeight: 4,
                                color: t.status == 'yielding' ? warnCol : primaryCol,
                                backgroundColor: isDark ? AppColors.darkSoft : AppColors.lightSoft,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  '${t.wordsPerHour.toStringAsFixed(1)} 万字/时',
                                  style: tabularText.copyWith(fontSize: 11.5, color: muted),
                                ),
                                TextButton(
                                  onPressed: () async {
                                    HapticFeedback.mediumImpact();
                                    await store.stopTaskOptimistic(t.id);
                                  },
                                  child: Text('停止任务', style: TextStyle(color: dangerCol, fontSize: 12.5)),
                                ),
                              ],
                            ),
                          ],
                        );
                      },
                    ),
                  ),
                )),
          ],

          // 3. 1-Tap Quick-Resume Strip
          Card(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('一键续刷', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                      TextButton(onPressed: () => onSwitchTab(1), child: const Text('去书架选书', style: TextStyle(fontSize: 12.5))),
                    ],
                  ),
                  if (idleTasks.isNotEmpty)
                    ...idleTasks.map((t) => Container(
                          decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(t.bookTitle, style: const TextStyle(fontWeight: FontWeight.w500, fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                            subtitle: Text(
                              '${t.targetMinutes} 分钟 · ${t.wordsPerHour.toStringAsFixed(1)} 万字/时',
                              style: tabularText.copyWith(fontSize: 11.5, color: muted),
                            ),
                            trailing: FilledButton(
                              style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                              onPressed: () async {
                                HapticFeedback.lightImpact();
                                try {
                                  await store.quickResumeTask(t);
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已开始挂机《${t.bookTitle}》')));
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
                                  }
                                }
                              },
                              child: const Text('继续刷', style: TextStyle(fontSize: 12)),
                            ),
                          ),
                        ))
                  else if (quickBooks.isNotEmpty)
                    ...quickBooks.map((b) => Container(
                          decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(b.title, style: const TextStyle(fontWeight: FontWeight.w500, fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                            subtitle: Text(
                              '${b.author.isNotEmpty ? b.author : '书架书籍'} · ${fmtWords(b.totalWords)}',
                              style: tabularText.copyWith(fontSize: 11.5, color: muted),
                            ),
                            trailing: FilledButton(
                              style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                              onPressed: () async {
                                HapticFeedback.lightImpact();
                                try {
                                  await store.quickStartBook(b);
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已开始挂机《${b.title}》')));
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
                                  }
                                }
                              },
                              child: const Text('直接开刷', style: TextStyle(fontSize: 12)),
                            ),
                          ),
                        ))
                  else
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Text('全部计划都在运行中，或去书架挑选新书', style: TextStyle(fontSize: 12.5, color: muted)),
                    ),
                ],
              ),
            ),
          ),

          // 4. Single-line Phone Reading Auto-Detect Status Strip
          Card(
            color: g.isYielding ? warnCol.withValues(alpha: 0.10) : null,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: [
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: g.isYielding ? warnCol : (!perm.allGranted ? primaryCol : okCol),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          g.isYielding
                              ? '手机阅读自动检测 · 手读暂停中'
                              : (!perm.allGranted ? '开启手机阅读自动检测' : '手机阅读自动检测 · 正常'),
                          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          g.muted
                              ? (g.muteSource == 'android_app'
                                  ? '检测到正在使用微信读书，挂机已自动暂停'
                                  : '已手动暂停挂机，点击右侧随时恢复')
                              : (g.phoneActive
                                  ? '检测到手机在读《${g.lastPhoneBook}》，稍后自动继续'
                                  : (g.inDnd
                                      ? '当前处于免打扰时段（${g.dndLabel}）'
                                      : (!perm.allGranted
                                          ? '已授权 ${perm.grantedCount}/3 项，开启后打开微信读书即自动暂停'
                                          : '打开微信读书时自动暂停，退出后自动继续'))),
                          style: TextStyle(fontSize: 11.5, color: muted),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                  if (!perm.allGranted && !g.isYielding)
                    FilledButton.tonal(
                      style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                      onPressed: () => _openPermissionSheet(context),
                      child: const Text('一键开启', style: TextStyle(fontSize: 12)),
                    )
                  else
                    TextButton(
                      onPressed: () async {
                        if (g.muted) {
                          HapticFeedback.mediumImpact();
                          await store.resumeAutoReading();
                        } else {
                          _openPauseSheet(context);
                        }
                      },
                      child: Text(g.muted ? '恢复挂机' : '暂停挂机', style: const TextStyle(fontSize: 12.5)),
                    ),
                ],
              ),
            ),
          ),

          // Account prompt if unbound
          if (d.account == null)
            Card(
              child: ListTile(
                title: const Text('尚未绑定微信读书账号', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                subtitle: Text('扫码登录后自动同步书架', style: TextStyle(fontSize: 12, color: muted)),
                trailing: FilledButton(
                  style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                  onPressed: () => showDialog(context: context, builder: (_) => QrLoginDialog(store: store, reauth: false)),
                  child: const Text('扫码'),
                ),
              ),
            ),

          // 5. Hairline-separated 7-day trend & recent activity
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
                      const Text('近 7 日阅读趋势', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                      TextButton(onPressed: () => onSwitchTab(2), child: const Text('自动排程', style: TextStyle(fontSize: 12.5))),
                    ],
                  ),
                  ReadingBarChart(points: store.weeklyDaily),
                ],
              ),
            ),
          ),

          Padding(
            padding: const EdgeInsets.only(top: 14),
            child: Container(
              padding: const EdgeInsets.only(top: 14),
              decoration: BoxDecoration(border: Border(top: BorderSide(color: borderCol))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('最近执行记录', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                      TextButton(
                        onPressed: () async {
                          await store.api.clearLogs();
                          await store.refreshDashboard();
                        },
                        child: Text('清除记录', style: TextStyle(color: dangerCol, fontSize: 12.5)),
                      ),
                    ],
                  ),
                  if (d.recentLogs.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Text('暂无执行记录', style: TextStyle(color: muted, fontSize: 12.5)),
                    )
                  else
                    ...d.recentLogs.take(6).map((l) => Container(
                          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: borderCol))),
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(l.bookTitle, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500)),
                            subtitle: Text(
                              l.startedAt.length >= 16 ? l.startedAt.substring(0, 16).replaceFirst('T', ' ') : l.startedAt,
                              style: tabularText.copyWith(fontSize: 11, color: muted),
                            ),
                            trailing: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(fmtSec(l.actualSeconds), style: tabularText.copyWith(fontWeight: FontWeight.w600, fontSize: 12)),
                                Text(l.statusLabel, style: TextStyle(fontSize: 11, color: muted)),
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

  Widget _kpiCell(String label, String value, Color muted) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 11, color: muted)),
          const SizedBox(height: 2),
          Text(value, style: tabularText.copyWith(fontSize: 14.5, fontWeight: FontWeight.w600)),
        ],
      );
}
