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
    final liveToday = store.liveTodaySeconds;
    final goalSec = (d.dailyGoalMinutes * 60).clamp(300, 86400);
    final goalPct = (liveToday / goalSec).clamp(0.0, 1.0);
    final autoShare = liveToday > 0 ? ((liveToday - d.manualTodaySeconds) / liveToday).clamp(0.0, 1.0) : 0.0;
    final g = d.guard;
    final perm = store.permStatus;

    // Build top 1-3 quick-resume candidates (idle tasks first, then shelf books)
    final runningBookIds = d.runningTasks.map((t) => t.bookId).toSet();
    final idleTasks = store.tasks.where((t) => !t.isActive && !runningBookIds.contains(t.bookId)).take(3).toList();
    final quickBooks = idleTasks.isEmpty
        ? store.books.where((b) => !runningBookIds.contains(b.bookId)).take(3).toList()
        : const <BookItem>[];

    return RefreshIndicator(
      onRefresh: store.refreshAll,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 8, 14, 28),
        children: [
          // 1. Hero Card with Elastic Dual-Ring Gauge
          FadeSlideIn(
            index: 0,
            child: Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(20),
                gradient: const LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [Color(0xFF101930), Color(0xFF1A2A4A), Color(0xFF1652B8)],
                ),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('今日累计阅读', style: TextStyle(color: Colors.white.withValues(alpha: 0.76), fontSize: 13)),
                        const SizedBox(height: 6),
                        Text(
                          fmtSec(liveToday),
                          style: tabularText.copyWith(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '云端挂机 ${fmtSec(liveToday - d.manualTodaySeconds)} · 手机手读 ${fmtSec(d.manualTodaySeconds)}',
                          style: tabularText.copyWith(color: Colors.white.withValues(alpha: 0.8), fontSize: 12),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          '进行中 ${d.runningTasks.length} 本 · 书架 ${d.booksCount} 本 · 计划 ${d.tasksCount} 个',
                          style: TextStyle(color: Colors.white.withValues(alpha: 0.66), fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                  DualRingGauge(outerProgress: goalPct, innerProgress: autoShare),
                ],
              ),
            ),
          ),

          // 2. Quick-Resume Strip (1-tap start)
          FadeSlideIn(
            index: 1,
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('一键续刷', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                        TextButton(
                          onPressed: () => onSwitchTab(1),
                          child: const Text('去书架选书'),
                        ),
                      ],
                    ),
                    if (idleTasks.isNotEmpty)
                      ...idleTasks.map((t) => ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(t.bookTitle, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                            subtitle: Text(
                              '${t.targetMinutes} 分钟 · ${t.wordsPerHour.toStringAsFixed(1)} 万字/时 · 进度 ${t.progressPct.toStringAsFixed(0)}%',
                              style: tabularText.copyWith(fontSize: 11.5, color: Colors.grey),
                            ),
                            trailing: PressableScale(
                              onTap: () async {
                                try {
                                  await store.quickResumeTask(t);
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text('已开始挂机《${t.bookTitle}》')),
                                    );
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
                                  }
                                }
                              },
                              child: FilledButton.tonal(
                                style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                                onPressed: () async {
                                  try {
                                    await store.quickResumeTask(t);
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        SnackBar(content: Text('已开始挂机《${t.bookTitle}》')),
                                      );
                                    }
                                  } catch (e) {
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
                                    }
                                  }
                                },
                                child: const Text('继续刷'),
                              ),
                            ),
                          ))
                    else if (quickBooks.isNotEmpty)
                      ...quickBooks.map((b) => ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(b.title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5), maxLines: 1, overflow: TextOverflow.ellipsis),
                            subtitle: Text(
                              '${b.author.isNotEmpty ? b.author : '书架书籍'} · ${fmtWords(b.totalWords)} · ${b.progressPct.toStringAsFixed(0)}%',
                              style: tabularText.copyWith(fontSize: 11.5, color: Colors.grey),
                            ),
                            trailing: FilledButton.tonal(
                              style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                              onPressed: () async {
                                HapticFeedback.lightImpact();
                                try {
                                  await store.quickStartBook(b);
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text('已开始挂机《${b.title}》')),
                                    );
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('启动失败：$e')));
                                  }
                                }
                              },
                              child: const Text('直接开刷'),
                            ),
                          ))
                    else
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 6),
                        child: Text('所有计划都在运行中，或点击右上角前往书架挑选新书', style: TextStyle(fontSize: 12.5, color: Colors.grey)),
                      ),
                  ],
                ),
              ),
            ),
          ),

          // 3. Phone Reading Auto-Detection Banner
          FadeSlideIn(
            index: 2,
            child: Card(
              color: g.isYielding ? AppColors.lightWarn.withValues(alpha: 0.14) : null,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    Icon(
                      g.isYielding
                          ? Icons.pause_circle_outline_rounded
                          : (!perm.allGranted ? Icons.shield_outlined : Icons.verified_user_rounded),
                      color: g.isYielding
                          ? AppColors.lightWarn
                          : (!perm.allGranted ? AppColors.lightPrimary : AppColors.lightOk),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            g.isYielding
                                ? '手读暂停中'
                                : (!perm.allGranted ? '开启手机阅读自动检测' : '手机阅读自动检测 · 正常'),
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            g.muted
                                ? (g.muteSource == 'android_app'
                                    ? '检测到你正在使用微信读书，挂机已自动暂停'
                                    : '你已手动暂停挂机，点击右侧随时恢复')
                                : (g.phoneActive
                                    ? '检测到手机在读《${g.lastPhoneBook}》，稍后自动恢复'
                                    : (g.inDnd
                                        ? '当前处于免打扰时段（${g.dndLabel}）'
                                        : (!perm.allGranted
                                            ? '已授权 ${perm.grantedCount}/3 项权限，开启后打开微信读书即自动暂停'
                                            : '打开微信读书时自动暂停，退出后自动继续'))),
                            style: const TextStyle(fontSize: 12, color: Colors.grey),
                          ),
                        ],
                      ),
                    ),
                    if (!perm.allGranted && !g.isYielding)
                      FilledButton.tonal(
                        style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
                        onPressed: () => _openPermissionSheet(context),
                        child: const Text('一键开启'),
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
                        child: Text(g.muted ? '恢复挂机' : '暂停挂机'),
                      ),
                  ],
                ),
              ),
            ),
          ),

          // 4. Account Card
          FadeSlideIn(
            index: 3,
            child: Card(
              child: ListTile(
                leading: CircleAvatar(
                  backgroundImage: (d.account?.avatar.isNotEmpty ?? false) ? NetworkImage(d.account!.avatar) : null,
                  child: (d.account?.avatar.isEmpty ?? true)
                      ? Text((d.account?.name ?? '未').substring(0, 1))
                      : null,
                ),
                title: Text(d.account?.name ?? '尚未绑定微信读书账号', style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text(
                  d.account != null
                      ? (d.wrpaOk ? '云端服务正常 · 登录态自动保持' : '云端服务重连中')
                      : '点击右侧扫码登录',
                ),
                trailing: OutlinedButton(
                  onPressed: () => showDialog(
                    context: context,
                    builder: (_) => QrLoginDialog(store: store, reauth: d.account != null),
                  ),
                  child: Text(d.account != null ? '续期' : '扫码'),
                ),
              ),
            ),
          ),

          // 5. Running / Yielding Tasks
          if (d.runningTasks.isNotEmpty) ...[
            const Padding(
              padding: EdgeInsets.fromLTRB(4, 6, 4, 8),
              child: Text('正在进行的阅读', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
            ),
            ...d.runningTasks.asMap().entries.map((entry) {
              final t = entry.value;
              final live = store.liveTaskSeconds(t);
              final pct = (live / (t.targetMinutes * 60).clamp(60, 86400)).clamp(0.0, 1.0);
              return FadeSlideIn(
                index: 4 + entry.key,
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            if (t.status == 'running') ...[
                              const BreathingDot(color: AppColors.lightOk, size: 8),
                              const SizedBox(width: 8),
                            ],
                            Expanded(child: Text(t.bookTitle, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
                            Chip(label: Text(t.statusLabel, style: const TextStyle(fontSize: 11)), visualDensity: VisualDensity.compact),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          t.status == 'yielding'
                              ? (t.lastError.isNotEmpty ? t.lastError : '检测到你在看书，挂机已自动暂停，读完继续')
                              : '已读 ${fmtSec(live)} / ${t.targetMinutes} 分钟 · 第${t.currentChapterIdx}章 · ${t.progressPct.toStringAsFixed(1)}% · ${t.wordsPerHour.toStringAsFixed(1)}万字/时',
                          style: tabularText.copyWith(fontSize: 12, color: Colors.grey),
                        ),
                        const SizedBox(height: 8),
                        TweenAnimationBuilder<double>(
                          tween: Tween<double>(end: pct),
                          duration: const Duration(milliseconds: 420),
                          curve: Curves.easeOutCubic,
                          builder: (_, v, __) => LinearProgressIndicator(
                            value: v,
                            minHeight: 6,
                            borderRadius: BorderRadius.circular(999),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Align(
                          alignment: Alignment.centerRight,
                          child: TextButton(
                            onPressed: () async {
                              HapticFeedback.lightImpact();
                              await store.api.stopTask(t.id);
                              await store.refreshDashboard();
                            },
                            child: const Text('停止任务', style: TextStyle(color: AppColors.lightDanger)),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),
          ],

          // 6. 7-day chart
          FadeSlideIn(
            index: 5,
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('近 7 日阅读趋势', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                        TextButton(onPressed: () => onSwitchTab(2), child: const Text('自动排程')),
                      ],
                    ),
                    ReadingBarChart(points: store.weeklyDaily),
                  ],
                ),
              ),
            ),
          ),

          // 7. Recent Logs
          FadeSlideIn(
            index: 6,
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('最近执行记录', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                        TextButton(
                          onPressed: () async {
                            await store.api.clearLogs();
                            await store.refreshDashboard();
                          },
                          child: const Text('清除记录', style: TextStyle(color: AppColors.lightDanger)),
                        ),
                      ],
                    ),
                    if (d.recentLogs.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 12),
                        child: Text('暂无执行记录', style: TextStyle(color: Colors.grey, fontSize: 13)),
                      )
                    else
                      ...d.recentLogs.take(6).map((l) => ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(l.bookTitle, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                            subtitle: Text(
                              l.startedAt.length >= 19 ? l.startedAt.substring(0, 19).replaceFirst('T', ' ') : l.startedAt,
                              style: tabularText.copyWith(fontSize: 11),
                            ),
                            trailing: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(fmtSec(l.actualSeconds), style: tabularText.copyWith(fontWeight: FontWeight.w600, fontSize: 12)),
                                Text(l.statusLabel, style: const TextStyle(fontSize: 11, color: Colors.grey)),
                              ],
                            ),
                          )),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
