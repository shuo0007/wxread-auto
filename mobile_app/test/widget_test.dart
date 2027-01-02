import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wxread_auto/core/theme.dart';
import 'package:wxread_auto/main.dart';
import 'package:wxread_auto/models/models.dart';
import 'package:wxread_auto/state/app_store.dart';
import 'package:wxread_auto/widgets/dual_ring_gauge.dart';
import 'package:wxread_auto/widgets/gantt_timeline_24h.dart';
import 'package:wxread_auto/widgets/live_reading_dock.dart';
import 'package:wxread_auto/widgets/motion.dart';
import 'package:wxread_auto/widgets/permission_onboarding_sheet.dart';

void main() {
  testWidgets('Server login page renders brand badge and remember-password toggle', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore();
    await tester.runAsync(() => store.init());
    await tester.pumpWidget(WxReadAutoApp(store: store));
    await tester.pumpAndSettle();

    expect(find.byType(BrandLogoBadge), findsOneWidget);
    expect(find.text('wxread-auto'), findsOneWidget);
    expect(find.text('记住管理密码，下次自动填充'), findsOneWidget);
    expect(find.text('登录服务器'), findsOneWidget);
    store.dispose();
  });

  testWidgets('DualRingGauge adapts cleanly in both light and dark Linear themes', (tester) async {
    for (final theme in [AppTheme.light(), AppTheme.dark()]) {
      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: const Scaffold(
            body: Column(
              children: [
                DualRingGauge(outerProgress: 0.72, innerProgress: 0.5),
                GanttTimeline24h(
                  allowedSlots: [TimeSlot(label: '夜间', start: '00:30', end: '07:30')],
                  dndSlots: [TimeSlot(label: '晚间', start: '19:00', end: '23:59')],
                  slices: [SmartSlice(bookTitle: '测试书', plannedMinutes: 30, startMinute: 60, endMinute: 90)],
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('72%'), findsOneWidget);
      expect(find.text('12:00'), findsOneWidget);
    }
  });

  testWidgets('LiveReadingDock renders active running task without rebuilding parent', (tester) async {
    final store = AppStore();
    store.dashboard = const DashboardData(
      runningTasks: [
        TaskItem(
          id: 7,
          bookId: '33000101',
          bookTitle: '三体全集',
          targetMinutes: 45,
          elapsedSeconds: 320,
          status: 'running',
          statusLabel: '刷读中',
        ),
      ],
    );
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: LiveReadingDock(
            store: store,
            onJumpDashboard: () {},
            onOpenPauseSheet: () {},
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('三体全集'), findsOneWidget);
    expect(find.text('5分20秒 / 45m'), findsOneWidget);
    store.dispose();
  });

  testWidgets('PauseDurationSheet selects chosen pause duration', (tester) async {
    int? chosen;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: PauseDurationSheet(
            onSelect: (m) async => chosen = m,
          ),
        ),
      ),
    );
    expect(find.text('暂停 30 分钟'), findsOneWidget);
    expect(find.text('一直暂停直到我恢复'), findsOneWidget);
    await tester.tap(find.text('暂停 1 小时'));
    await tester.pumpAndSettle();
    expect(chosen, 60);
  });

  testWidgets('PermissionOnboardingSheet renders all 3 auto-permission steps', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore();
    await tester.runAsync(() => store.init());
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: PermissionOnboardingSheet(store: store),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('开启后台零冲突保护'), findsOneWidget);
    expect(find.text('1. 允许状态栏提醒'), findsOneWidget);
    expect(find.text('2. 允许后台无限制运行'), findsOneWidget);
    expect(find.text('3. 允许识别微信读书前台'), findsOneWidget);
    store.dispose();
  });
}
