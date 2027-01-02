import 'package:flutter/material.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/app_store.dart';
import '../widgets/dual_ring_gauge.dart';
import '../widgets/qr_login_dialog.dart';
import '../widgets/reading_bar_chart.dart';

class DashboardPage extends StatelessWidget {
  final AppStore store;
  final void Function(int tabIndex) onSwitchTab;

  const DashboardPage({super.key, required this.store, required this.onSwitchTab});

  @override
  Widget build(BuildContext context) {
    final d = store.dashboard;
    if (d == null) {
      return const Center(child: CircularProgressIndicator());
    }
    final liveToday = store.liveTodaySeconds;
    final goalSec = (d.dailyGoalMinutes * 60).clamp(300, 86400);
    final goalPct = (liveToday / goalSec).clamp(0.0, 1.0);
    final autoShare = liveToday > 0 ? ((liveToday - d.manualTodaySeconds) / liveToday).clamp(0.0, 1.0) : 0.0;
    final g = d.guard;

    return RefreshIndicator(
      onRefresh: store.refreshAll,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 8, 14, 28),
        children: [
          // Hero Card with Dual-Ring Gauge
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(20),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xFF121826), Color(0xFF1C2740), Color(0xFF1C4085)],
              ),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('今日累计阅读', style: TextStyle(color: Colors.white.withValues(alpha: 0.74), fontSize: 13)),
                      const SizedBox(height: 6),
                      Text(
                        fmtSec(liveToday),
                        style: tabularText.copyWith(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '自动 ${fmtSec(liveToday - d.manualTodaySeconds)} · 手机手读 ${fmtSec(d.manualTodaySeconds)}',
                        style: tabularText.copyWith(color: Colors.white.withValues(alpha: 0.78), fontSize: 12),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '运行中 ${d.runningTasks.length} 个 · 书架 ${d.booksCount} 本 · 计划 ${d.tasksCount} 个',
                        style: TextStyle(color: Colors.white.withValues(alpha: 0.65), fontSize: 12),
                      ),
                    ],
                  ),
                ),
                DualRingGauge(outerProgress: goalPct, innerProgress: autoShare),
              ],
            ),
          ),

          // Guard Status Banner
          Card(
            color: g.isYielding ? AppColors.lightWarn.withValues(alpha: 0.14) : null,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  Icon(
                    g.isYielding ? Icons.shield_outlined : Icons.verified_user_outlined,
                    color: g.isYielding ? AppColors.lightWarn : AppColors.lightOk,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          g.isYielding ? '零冲突守卫 · 避让生效中' : '零冲突守卫 · 手机空闲',
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          g.muted
                              ? (g.muteSource == 'android_app' ? '原生守卫检测到微信读书运行中，已静默避让' : '已开启手动「我在看书」避让')
                              : (g.phoneActive
                                  ? '检测到手机在读《${g.lastPhoneBook}》，冷却期避让中'
                                  : (g.inDnd ? '免打扰禁刷时段（${g.dndLabel}）' : (store.nativeGuardRunning ? '原生前台监听 + 服务端 3 信号双保护已开启' : '服务端 3 信号守卫监听中'))),
                          style: const TextStyle(fontSize: 12, color: Colors.grey),
                        ),
                      ],
                    ),
                  ),
                  TextButton(
                    onPressed: store.toggleGuardMute,
                    child: Text(g.muted ? '恢复' : '静音'),
                  ),
                ],
              ),
            ),
          ),

          // Account Card
          Card(
            child: ListTile(
              leading: CircleAvatar(
                backgroundImage: (d.account?.avatar.isNotEmpty ?? false) ? NetworkImage(d.account!.avatar) : null,
                child: (d.account?.avatar.isEmpty ?? true) ? Text((d.account?.name ?? '未').substring(0, 1)) : null,
              ),
              title: Text(d.account?.name ?? '尚未绑定微信读书账号', style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(d.account != null ? (d.wrpaOk ? '签名引擎在线 · Cookie 自动续期' : '签名引擎离线') : '点击右侧扫码登录'),
              trailing: OutlinedButton(
                onPressed: () => showDialog(context: context, builder: (_) => QrLoginDialog(store: store, reauth: d.account != null)),
                child: Text(d.account != null ? '续期' : '扫码'),
              ),
            ),
          ),

          // Running / Yielding Tasks
          if (d.runningTasks.isNotEmpty) ...[
            const Padding(
              padding: EdgeInsets.fromLTRB(4, 6, 4, 8),
              child: Text('实时阅读任务', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
            ),
            ...d.runningTasks.map((t) {
              final live = store.liveTaskSeconds(t);
              final pct = (live / (t.targetMinutes * 60).clamp(60, 86400)).clamp(0.0, 1.0);
              return Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(child: Text(t.bookTitle, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
                          Chip(label: Text(t.statusLabel, style: const TextStyle(fontSize: 11)), visualDensity: VisualDensity.compact),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        t.status == 'yielding'
                            ? (t.lastError.isNotEmpty ? t.lastError : '避让手机中，读完自动续刷')
                            : '已刷 ${fmtSec(live)} / ${t.targetMinutes}m · 第${t.currentChapterIdx}章 · ${t.progressPct.toStringAsFixed(1)}% · ${t.wordsPerHour.toStringAsFixed(1)}万字/时',
                        style: tabularText.copyWith(fontSize: 12, color: Colors.grey),
                      ),
                      const SizedBox(height: 8),
                      LinearProgressIndicator(value: pct, minHeight: 6, borderRadius: BorderRadius.circular(999)),
                      const SizedBox(height: 8),
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton(
                          onPressed: () async {
                            await store.api.stopTask(t.id);
                            await store.refreshDashboard();
                          },
                          child: const Text('停止任务', style: TextStyle(color: AppColors.lightDanger)),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }),
          ],

          // 7-day chart
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('近 7 日阅读时长趋势', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                      TextButton(onPressed: () => onSwitchTab(2), child: const Text('智能配时')),
                    ],
                  ),
                  ReadingBarChart(points: store.weeklyDaily),
                ],
              ),
            ),
          ),

          // Recent Logs
          Card(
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
                          subtitle: Text(l.startedAt.length >= 19 ? l.startedAt.substring(0, 19).replaceFirst('T', ' ') : l.startedAt, style: tabularText.copyWith(fontSize: 11)),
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
        ],
      ),
    );
  }
}
