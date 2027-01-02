import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wxread_auto/core/theme.dart';
import 'package:wxread_auto/main.dart';
import 'package:wxread_auto/models/models.dart';
import 'package:wxread_auto/pages/dashboard_page.dart';
import 'package:wxread_auto/pages/logs_page.dart';
import 'package:wxread_auto/pages/planner_page.dart';
import 'package:wxread_auto/pages/settings_page.dart';
import 'package:wxread_auto/pages/shelf_page.dart';
import 'package:wxread_auto/state/app_store.dart';
import 'package:wxread_auto/widgets/book_cover_tile.dart';
import 'package:wxread_auto/widgets/dnd_editor_sheet.dart';
import 'package:wxread_auto/widgets/dual_ring_gauge.dart';
import 'package:wxread_auto/widgets/gantt_timeline_24h.dart';
import 'package:wxread_auto/widgets/live_reading_dock.dart';
import 'package:wxread_auto/widgets/motion.dart';
import 'package:wxread_auto/widgets/permission_onboarding_sheet.dart';
import 'package:wxread_auto/widgets/reading_bar_chart.dart';
import 'package:wxread_auto/widgets/reading_goals_sheet.dart';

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

  testWidgets('DualRingGauge and interactive GanttTimeline24h render cleanly in light and dark themes', (tester) async {
    for (final theme in [AppTheme.light(), AppTheme.dark()]) {
      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: const Scaffold(
            body: SingleChildScrollView(
              child: Column(
                children: [
                  DualRingGauge(outerProgress: 0.72, innerProgress: 0.5),
                  GanttTimeline24h(
                    allowedSlots: [TimeSlot(label: '夜间', start: '00:30', end: '07:30')],
                    dndSlots: [TimeSlot(label: '晚间免打扰', start: '19:00', end: '23:59')],
                    slices: [SmartSlice(bookTitle: '测试书', plannedMinutes: 30, startMinute: 60, endMinute: 90)],
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('72%'), findsOneWidget);
      expect(find.text('12:00'), findsOneWidget);
      expect(find.text('允许挂机'), findsOneWidget);
      expect(find.text('免打扰'), findsOneWidget);
      expect(find.text('已排书籍'), findsOneWidget);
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
    expect(find.text('5分20秒 / 0.8h'), findsOneWidget);
    store.dispose();
  });

  test('Regression: live dashboard JSON with bool false fields parses without TypeError', () {
    final dash = DashboardData.fromJson({
      'account': {'name': '测试用户', 'avatar': '', 'status': 'valid'},
      'wrpa_ok': true,
      'today_seconds': 7200,
      'auto_today_seconds': 6000,
      'manual_today_seconds': 1200,
      'daily_goal_minutes': 120,
      'tasks_count': 3,
      'books_count': 94,
      'server_time_ms': 1798895000000,
      'running_tasks': [],
      'progress_books': [
        {
          'book_id': '3300225516',
          'book_title': '西西弗神话',
          'author': '加缪',
          'cover_url': '',
          'task_id': 1,
          'status': 'idle',
          'status_label': '空闲中',
          'progress_pct': 99.0,
          'total_words': 68167,
          'remaining_words': 682,
          'current_chapter_idx': 12,
          'chapter_count': 13,
          'words_per_hour': 4.0,
          'target_minutes': 120,
          'eta_hours': 0.02,
          'is_finished': false,
          'elapsed_seconds': 0,
        },
      ],
      'idle_random': {
        'enabled': false,
        'daily_hours': 2.0,
        'daily_budget_minutes': 120,
        'allocated_minutes': 0,
        'pool_books_count': 3,
        'next_slice': null,
      },
      'recent_logs': [],
      'guard': {'guard_enabled': true, 'muted': false, 'in_dnd': false, 'phone_active': false},
      'smart_plan_today': [],
    });

    expect(dash.progressBooks.length, 1);
    expect(dash.progressBooks.first.bookTitle, '西西弗神话');
    expect(dash.progressBooks.first.isFinished, isFalse);

    final bookBoolFalse = BookItem.fromJson({'book_id': '1', 'title': '蛊真人', 'is_finished': false, 'total_words': 7337000});
    expect(bookBoolFalse.isFinished, isFalse);
    final bookBoolTrue = BookItem.fromJson({'book_id': '2', 'title': '求魔', 'is_finished': true});
    expect(bookBoolTrue.isFinished, isTrue);

    final taskBoolFalse = TaskItem.fromJson({
      'id': 9,
      'book_id': '32088687',
      'book_title': '蛊真人',
      'cover_url': 'https://example.com/a.jpg',
      'enabled': false,
      'in_smart_plan': false,
      'is_finished': false,
    });
    expect(taskBoolFalse.enabled, isFalse);
    expect(taskBoolFalse.inSmartPlan, isFalse);
    expect(taskBoolFalse.isFinished, isFalse);
    expect(taskBoolFalse.coverUrl, 'https://example.com/a.jpg');
  });

  testWidgets('DashboardPage renders error retry state instead of infinite skeleton on error', (tester) async {
    final store = AppStore();
    store.dashboard = null;
    store.dashboardError = '网络超时';
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: DashboardPage(store: store, onSwitchTab: (_) {})),
      ),
    );
    await tester.pump();
    expect(find.text('首页数据加载失败'), findsOneWidget);
    expect(find.text('重新加载'), findsOneWidget);
    store.dispose();
  });

  testWidgets('PlannerPage renders 4-period plain-Chinese schedule and zero-chip book plan rows', (tester) async {
    final store = AppStore();
    store.smartPlan = const SmartPlanData(
      enabled: true,
      preset: 'idle_mix',
      strategy: 'idle_random',
      dailyBudgetMinutes: 120,
      allocatedMinutes: 60,
      slots: [TimeSlot(label: '夜间窗口', start: '00:30', end: '07:00')],
      guard: GuardState(dndSlots: [TimeSlot(label: '晚间手读免打扰', start: '19:00', end: '23:30')]),
      slices: [SmartSlice(id: 1, bookTitle: '蛊真人', plannedMinutes: 40, startMinute: 60, endMinute: 100, slotLabel: '夜间空闲')],
    );
    store.tasks = const [
      TaskItem(id: 1, bookId: 'b1', bookTitle: '西西弗神话', targetMinutes: 120, wordsPerHour: 4.0, progressPct: 99.0, inSmartPlan: true),
    ];

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: PlannerPage(store: store)),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('今日排程'), findsOneWidget);
    expect(find.text('单书计划 (1)'), findsOneWidget);
    expect(find.text('凌晨'), findsOneWidget);
    expect(find.text('晚间'), findsOneWidget);

    await tester.tap(find.text('单书计划 (1)'));
    await tester.pumpAndSettle();
    expect(find.text('西西弗神话'), findsOneWidget);
    expect(find.byType(ChoiceChip), findsNothing);
    expect(find.byType(FilterChip), findsNothing);
    store.dispose();
  });

  testWidgets('SettingsPage auto-collapses granted permissions and renders single-line theme switcher', (tester) async {
    final store = AppStore();
    store.dashboard = const DashboardData(account: AccountInfo(name: '书友小陈', status: 'valid'));
    store.permStatus = const PermissionSnapshot(
      notification: true,
      batteryIgnored: true,
      usageAccess: true,
      accessibilityEnabled: true,
      guardRunning: true,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: SettingsPage(store: store)),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('书友小陈'), findsOneWidget);
    expect(find.text('后台保活与权限'), findsOneWidget);
    expect(find.text('全部就绪'), findsOneWidget);
    // All 4 permission detail rows collapsed by default when allGranted == true
    expect(find.text('状态栏提醒权限'), findsNothing);
    expect(find.text('自动'), findsOneWidget);
    expect(find.text('浅色'), findsOneWidget);
    expect(find.text('深色'), findsOneWidget);

    // Tapping permission summary expands details
    await tester.tap(find.text('后台保活与权限'));
    await tester.pumpAndSettle();
    expect(find.text('状态栏提醒权限'), findsOneWidget);
    store.dispose();
  });

  test('Hours formatters and v3.1/v3.2 models parse cleanly', () {
    expect(fmtHoursBar(0), '0');
    expect(fmtHoursBar(795 * 60), '13.3h');
    expect(fmtHoursBar(608 * 60), '10.1h');
    expect(fmtDurationHours(300), '5h');
    expect(fmtDurationHours(90), '1.5h');

    final det = BookDetailData.fromJson({
      'book': {'book_id': '32088687', 'title': '蛊真人', 'total_words': 7337000, 'progress_pct': 8.8, 'is_finished': 0},
      'summary': {'total_seconds': 18000, 'total_sessions': 2, 'total_words_advanced': 200000, 'cloud_reading_seconds': 36000, 'remaining_hours': 167.2},
      'logs': [
        {
          'id': 1,
          'book_id': '32088687',
          'book_title': '蛊真人',
          'started_at': '2027-01-02T00:30:00+08:00',
          'ended_at': '2027-01-02T05:30:00+08:00',
          'actual_seconds': 18000,
          'rounds': 600,
          'status': 'completed',
          'start_chapter_idx': 120,
          'end_chapter_idx': 185,
          'words_advanced': 200000,
          'words_per_hour': 4.0,
          'trigger_source': 'idle_random',
        },
      ],
    });
    expect(det.book.totalWords, 7337000);
    expect(det.logs.first.startChapterIdx, 120);
    expect(det.logs.first.endChapterIdx, 185);
    expect(det.logs.first.triggerSourceLabel, '空闲随机');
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

  testWidgets('v3.3 BookCoverTile and interactive ReadingBarChart tap highlight work cleanly', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: const Scaffold(
          body: Column(
            children: [
              BookCoverTile(bookId: '32088687', title: '蛊真人', coverUrl: ''),
              ReadingBarChart(
                dailyGoalMinutes: 120,
                points: [
                  DailyPoint(date: '2027-01-01', label: '01-01', seconds: 3600),
                  DailyPoint(date: '2027-01-02', label: '01-02', seconds: 7200),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('蛊'), findsOneWidget);
    expect(find.text('目标达成 100%'), findsNothing);
    await tester.tap(find.text('01-02'));
    await tester.pumpAndSettle();
    expect(find.text('目标达成 100%'), findsOneWidget);
  });

  testWidgets('v3.3 DashboardPage collapses >4 progress books and guards clearLogs with confirm dialog', (tester) async {
    final store = AppStore();
    store.dashboard = DashboardData(
      dailyGoalMinutes: 120,
      progressBooks: List.generate(
        6,
        (i) => ProgressBookItem(
          bookId: 'b$i',
          bookTitle: '测试书 $i',
          taskId: i + 1,
          status: 'idle',
          statusLabel: '空闲中',
          progressPct: 10.0 * (i + 1),
          totalWords: 100000,
          targetMinutes: 60,
        ),
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: DashboardPage(store: store, onSwitchTab: (_) {})),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('展开其余 2 本'));
    await tester.pumpAndSettle();
    expect(find.text('展开其余 2 本'), findsOneWidget);
    await tester.tap(find.text('展开其余 2 本'));
    await tester.pumpAndSettle();
    expect(find.text('收起部分书籍'), findsOneWidget);

    await tester.drag(find.byType(ListView), const Offset(0, -600));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('清除记录'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('清除记录'));
    await tester.pumpAndSettle();
    expect(find.text('清除全部执行记录'), findsOneWidget);
    expect(find.text('确认清除'), findsOneWidget);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    store.dispose();
  });

  testWidgets('v3.3 ShelfPage shows running stop button, planned tag, and batch mode bar', (tester) async {
    final store = AppStore();
    store.books = const [
      BookItem(bookId: 'b1', title: '蛊真人', author: '蛊真人', totalWords: 7337000, progressPct: 12.0),
      BookItem(bookId: 'b2', title: '三体', author: '刘慈欣', totalWords: 880000, progressPct: 50.0),
    ];
    store.tasks = const [
      TaskItem(id: 1, bookId: 'b1', bookTitle: '蛊真人', status: 'running', statusLabel: '刷读中'),
      TaskItem(id: 2, bookId: 'b2', bookTitle: '三体', status: 'idle', statusLabel: '空闲中'),
    ];
    store.dashboard = const DashboardData(
      runningTasks: [
        TaskItem(id: 1, bookId: 'b1', bookTitle: '蛊真人', status: 'running', statusLabel: '刷读中'),
      ],
    );
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: ShelfPage(store: store)),
      ),
    );
    await tester.pump();
    expect(find.text('停止'), findsOneWidget);
    expect(find.text('已排'), findsOneWidget);
    expect(find.text('批量'), findsOneWidget);

    await tester.tap(find.text('批量'));
    await tester.pump();
    expect(find.text('加入自动排程池'), findsOneWidget);
    store.dispose();
  });

  testWidgets('v3.3 DndEditorSheet, ReadingGoalsSheet, and LogsPage render cleanly', (tester) async {
    final store = AppStore();
    store.settingsMap = {'daily_goal_minutes': 180, 'push_channel': ''};

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: DndEditorSheet(store: store)),
      ),
    );
    await tester.pump();
    expect(find.text('免打扰与手读冷却设置'), findsOneWidget);
    expect(find.text('添加时段'), findsOneWidget);

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: ReadingGoalsSheet(store: store)),
      ),
    );
    await tester.pump();
    expect(find.text('阅读目标、校准与通知'), findsOneWidget);
    expect(find.text('自动获取'), findsOneWidget);

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: LogsPage(store: store),
      ),
    );
    await tester.pump();
    expect(find.text('全部执行记录'), findsOneWidget);
    store.dispose();
  });
}
