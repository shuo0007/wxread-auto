import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/api_client.dart';
import '../core/native_guard.dart';
import '../core/sse_client.dart';
import '../models/models.dart';

class AppStore extends ChangeNotifier {
  static const _kServerUrl = 'wr_server_url';
  static const _kToken = 'wr_token';
  static const _kThemeMode = 'wr_theme_mode';
  static const _kProfiles = 'wr_server_profiles';
  static const _kRememberPwd = 'wr_remember_pwd';
  static const _kSavedPwd = 'wr_saved_pwd';
  static const _kOnboardingSeen = 'wr_perm_onboarding_seen_v21';
  static const _kCacheDashboard = 'wr_cache_dash_v3';
  static const _kCacheBooks = 'wr_cache_books_v3';
  static const _kCacheTasks = 'wr_cache_tasks_v3';
  static const _kLastTargetMinutes = 'wr_last_target_minutes';
  static const _kLastWph = 'wr_last_wph';

  final WxReadApiClient api = WxReadApiClient();
  final SseClient _sse = SseClient();
  final ValueNotifier<int> clockTick = ValueNotifier<int>(0);
  Timer? _tickTimer;

  bool initialized = false;
  bool loading = false;
  bool sseConnected = false;
  bool rememberPassword = true;
  String savedPassword = '';
  bool _onboardingDismissed = false;
  PermissionSnapshot permStatus = const PermissionSnapshot();
  ThemeMode themeMode = ThemeMode.system;
  int lastTargetMinutes = 60;
  double lastWordsPerHour = 4.0;

  List<ServerProfile> profiles = const [
    ServerProfile(name: '默认云端节点', url: 'http://103.236.89.43:64505'),
  ];

  DashboardData? dashboard;
  String? dashboardError;
  List<DailyPoint> weeklyDaily = const [];
  List<BookItem> books = const [];
  List<TaskItem> tasks = const [];
  SmartPlanData? smartPlan;
  Map<String, dynamic> telemetry = const {};
  Map<String, dynamic> settingsMap = const {};
  DateTime _dashFetchedAt = DateTime.now();

  bool get isLoggedIn => api.cleanBase.isNotEmpty && api.token.isNotEmpty;
  bool get nativeGuardRunning => permStatus.guardRunning;
  bool get hasUsagePerm => permStatus.usageAccess;
  bool get needsPermissionOnboarding =>
      isLoggedIn && !_onboardingDismissed && !permStatus.allGranted;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    api.baseUrl = prefs.getString(_kServerUrl) ?? 'http://103.236.89.43:64505';
    api.token = prefs.getString(_kToken) ?? '';
    rememberPassword = prefs.getBool(_kRememberPwd) ?? true;
    savedPassword = rememberPassword ? (prefs.getString(_kSavedPwd) ?? '') : '';
    _onboardingDismissed = prefs.getBool(_kOnboardingSeen) ?? false;
    lastTargetMinutes = (prefs.getInt(_kLastTargetMinutes) ?? 60).clamp(10, 720);
    lastWordsPerHour = (prefs.getDouble(_kLastWph) ?? 4.0).clamp(0.3, 50.0);

    final t = prefs.getString(_kThemeMode) ?? 'system';
    themeMode = t == 'dark' ? ThemeMode.dark : (t == 'light' ? ThemeMode.light : ThemeMode.system);
    final rawProfiles = prefs.getString(_kProfiles);
    if (rawProfiles != null && rawProfiles.isNotEmpty) {
      try {
        final list = (jsonDecode(rawProfiles) as List<dynamic>)
            .whereType<Map<String, dynamic>>()
            .map(ServerProfile.fromJson)
            .toList();
        if (list.isNotEmpty) profiles = list;
      } catch (_) {}
    }

    // Hydrate SWR cold-start snapshots (<50ms instant paint)
    if (isLoggedIn) {
      _hydrateSnapshot(prefs);
    }

    await refreshPermissions();
    initialized = true;
    notifyListeners();
    if (isLoggedIn) {
      await NativeGuardBridge.syncCredentials(api.cleanBase, api.token);
      if (permStatus.usageAccess && permStatus.autoStartEnabled && !permStatus.guardRunning) {
        await NativeGuardBridge.startGuard(api.cleanBase, api.token);
        await refreshPermissions();
      }
      _startLiveLoops();
      unawaited(refreshAll().catchError((_) {}));
    }
  }

  void _hydrateSnapshot(SharedPreferences prefs) {
    try {
      final rawDash = prefs.getString(_kCacheDashboard);
      if (rawDash != null && rawDash.isNotEmpty) {
        dashboard = DashboardData.fromJson(jsonDecode(rawDash) as Map<String, dynamic>);
      }
      final rawBooks = prefs.getString(_kCacheBooks);
      if (rawBooks != null && rawBooks.isNotEmpty) {
        books = (jsonDecode(rawBooks) as List<dynamic>)
            .whereType<Map<String, dynamic>>()
            .map(BookItem.fromJson)
            .toList();
      }
      final rawTasks = prefs.getString(_kCacheTasks);
      if (rawTasks != null && rawTasks.isNotEmpty) {
        tasks = (jsonDecode(rawTasks) as List<dynamic>)
            .whereType<Map<String, dynamic>>()
            .map(TaskItem.fromJson)
            .toList();
      }
    } catch (_) {}
  }

  Future<void> _persistSnapshot() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final d = dashboard;
      if (d != null) {
        await prefs.setString(
          _kCacheDashboard,
          jsonEncode({
            'account': d.account == null
                ? null
                : {'name': d.account!.name, 'avatar': d.account!.avatar, 'status': d.account!.status},
            'wrpa_ok': d.wrpaOk,
            'today_seconds': d.todaySeconds,
            'auto_today_seconds': d.autoTodaySeconds,
            'manual_today_seconds': d.manualTodaySeconds,
            'daily_goal_minutes': d.dailyGoalMinutes,
            'tasks_count': d.tasksCount,
            'books_count': d.booksCount,
            'server_time_ms': d.serverTimeMs,
            'guard': {
              'guard_enabled': d.guard.guardEnabled,
              'guard_cooldown_minutes': d.guard.cooldownMinutes,
              'guard_auto_resume': d.guard.autoResume,
              'muted': d.guard.muted,
              'mute_until': d.guard.muteUntil,
              'mute_source': d.guard.muteSource,
              'in_dnd': d.guard.inDnd,
              'dnd_label': d.guard.dndLabel,
              'phone_active': d.guard.phoneActive,
              'last_phone_book': d.guard.lastPhoneBook,
            },
            'idle_random': {
              'enabled': d.idleRandom.enabled,
              'daily_hours': d.idleRandom.dailyHours,
              'daily_budget_minutes': d.idleRandom.dailyBudgetMinutes,
              'allocated_minutes': d.idleRandom.allocatedMinutes,
              'pool_books_count': d.idleRandom.poolBooksCount,
            },
            'progress_books': d.progressBooks
                .take(8)
                .map((p) => {
                      'book_id': p.bookId,
                      'book_title': p.bookTitle,
                      'author': p.author,
                      'cover_url': p.coverUrl,
                      'task_id': p.taskId,
                      'status': p.status,
                      'status_label': p.statusLabel,
                      'progress_pct': p.progressPct,
                      'total_words': p.totalWords,
                      'remaining_words': p.remainingWords,
                      'current_chapter_idx': p.currentChapterIdx,
                      'chapter_count': p.chapterCount,
                      'words_per_hour': p.wordsPerHour,
                      'target_minutes': p.targetMinutes,
                      'eta_hours': p.etaHours,
                      'is_finished': p.isFinished,
                    })
                .toList(),
          }),
        );
      }
      if (books.isNotEmpty) {
        await prefs.setString(
          _kCacheBooks,
          jsonEncode(
            books
                .take(80)
                .map((b) => {
                      'book_id': b.bookId,
                      'title': b.title,
                      'author': b.author,
                      'cover_url': b.coverUrl,
                      'progress_pct': b.progressPct,
                      'total_words': b.totalWords,
                      'archives': b.archives,
                    })
                .toList(),
          ),
        );
      }
      if (tasks.isNotEmpty) {
        await prefs.setString(
          _kCacheTasks,
          jsonEncode(
            tasks
                .map((t) => {
                      'id': t.id,
                      'book_id': t.bookId,
                      'book_title': t.bookTitle,
                      'author': t.author,
                      'cover_url': t.coverUrl,
                      'target_minutes': t.targetMinutes,
                      'schedule_type': t.scheduleType,
                      'cron_expr': t.cronExpr,
                      'enabled': t.enabled,
                      'status': t.status,
                      'status_label': t.statusLabel,
                      'next_run_at': t.nextRunAt,
                      'words_per_hour': t.wordsPerHour,
                      'in_smart_plan': t.inSmartPlan,
                      'progress_pct': t.progressPct,
                      'total_words': t.totalWords,
                      'is_finished': t.isFinished,
                    })
                .toList(),
          ),
        );
      }
    } catch (_) {}
  }

  Future<void> rememberBookConfig(int targetMinutes, double wph) async {
    lastTargetMinutes = targetMinutes.clamp(10, 720);
    lastWordsPerHour = wph.clamp(0.3, 50.0);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_kLastTargetMinutes, lastTargetMinutes);
    await prefs.setDouble(_kLastWph, lastWordsPerHour);
  }

  Future<void> removeProfile(String url) async {
    final clean = url.trim().replaceAll(RegExp(r'/+$'), '');
    if (profiles.length <= 1) return;
    profiles = profiles.where((p) => p.url != clean).toList();
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kProfiles, jsonEncode(profiles.map((e) => e.toJson()).toList()));
  }

  Future<void> onAppResumed() async {
    await refreshPermissions();
    if (!isLoggedIn) return;
    if (!sseConnected) {
      _startLiveLoops();
    }
    unawaited(refreshAll().catchError((_) {}));
  }

  void _syncHomeWidget() {
    final d = dashboard;
    if (d == null) return;
    final active = d.runningTasks.isNotEmpty ? d.runningTasks.first : null;
    final statusText = d.guard.inDnd
        ? '免打扰时段（${d.guard.dndLabel}）'
        : (d.guard.phoneActive ? '手读冷却等待中' : '守护正常 · 自动避让');
    unawaited(
      NativeGuardBridge.updateHomeWidgetSnapshot(
        todaySec: liveTodaySeconds,
        goalMin: d.dailyGoalMinutes,
        bookTitle: active?.bookTitle ?? '',
        muted: d.guard.muted,
        running: active != null && active.status == 'running',
        cooldownMin: d.guard.cooldownMinutes,
        statusText: statusText,
      ),
    );
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    themeMode = mode;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kThemeMode, mode == ThemeMode.dark ? 'dark' : (mode == ThemeMode.light ? 'light' : 'system'));
  }

  Future<void> toggleLightDark(BuildContext context) async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    await setThemeMode(isDark ? ThemeMode.light : ThemeMode.dark);
  }

  Future<void> dismissPermissionOnboarding() async {
    _onboardingDismissed = true;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_kOnboardingSeen, true);
  }

  Future<void> login(
    String serverUrl,
    String password, {
    String profileName = '自定义节点',
    bool remember = true,
  }) async {
    loading = true;
    notifyListeners();
    try {
      api.baseUrl = serverUrl.trim().replaceAll(RegExp(r'/+$'), '');
      final tok = await api.login(password);
      rememberPassword = remember;
      savedPassword = remember ? password : '';
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kServerUrl, api.cleanBase);
      await prefs.setString(_kToken, tok);
      await prefs.setBool(_kRememberPwd, remember);
      if (remember) {
        await prefs.setString(_kSavedPwd, password);
      } else {
        await prefs.remove(_kSavedPwd);
      }
      if (!profiles.any((p) => p.url == api.cleanBase)) {
        profiles = [ServerProfile(name: profileName, url: api.cleanBase), ...profiles];
        await prefs.setString(_kProfiles, jsonEncode(profiles.map((e) => e.toJson()).toList()));
      }
      await NativeGuardBridge.syncCredentials(api.cleanBase, tok);
      await refreshPermissions();
      if (permStatus.allGranted && !permStatus.guardRunning) {
        await NativeGuardBridge.startGuard(api.cleanBase, tok);
        await refreshPermissions();
      }
      _startLiveLoops();
      await refreshAll();
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> logout() async {
    _sse.disconnect();
    _tickTimer?.cancel();
    _tickTimer = null;
    api.token = '';
    dashboard = null;
    dashboardError = null;
    books = const [];
    tasks = const [];
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_kToken);
    await prefs.remove(_kCacheDashboard);
    await prefs.remove(_kCacheBooks);
    await prefs.remove(_kCacheTasks);
    notifyListeners();
  }

  DashboardData _copyDashWithGuard(DashboardData d, GuardState g) => DashboardData(
        account: d.account,
        wrpaOk: d.wrpaOk,
        todaySeconds: d.todaySeconds,
        autoTodaySeconds: d.autoTodaySeconds,
        manualTodaySeconds: d.manualTodaySeconds,
        dailyGoalMinutes: d.dailyGoalMinutes,
        tasksCount: d.tasksCount,
        booksCount: d.booksCount,
        serverTimeMs: d.serverTimeMs,
        runningTasks: d.runningTasks,
        progressBooks: d.progressBooks,
        idleRandom: d.idleRandom,
        recentLogs: d.recentLogs,
        guard: g,
        smartPlanToday: d.smartPlanToday,
      );

  void _startLiveLoops() {
    _sse.connect(
      baseUrl: api.cleanBase,
      token: api.token,
      onStatus: (ok) {
        if (sseConnected != ok) {
          sseConnected = ok;
          notifyListeners();
        }
      },
      onUnauthorized: () {
        unawaited(logout());
      },
      onEvent: (ev) {
        if (ev.name == 'guard_state' && dashboard != null) {
          dashboard = _copyDashWithGuard(dashboard!, GuardState.fromJson(ev.data));
          notifyListeners();
        } else if (ev.name == 'shelf_updated') {
          refreshBooks().catchError((_) {});
        } else if (ev.name == 'book_updated') {
          refreshDashboard().catchError((_) {});
          refreshBooks().catchError((_) {});
          refreshTasksAndSmartPlan().catchError((_) {});
        } else if (ev.name == 'task_heartbeat' || ev.name == 'dashboard_tick' || ev.name == 'task_update' || ev.name == 'task_status' || ev.name == 'slice_update') {
          refreshDashboard().catchError((_) {});
          refreshTasksAndSmartPlan().catchError((_) {});
        }
      },
    );
    // Scoped 1s tick ONLY increments clockTick ValueNotifier -> zero full-tree rebuilds!
    _tickTimer?.cancel();
    _tickTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (dashboard != null && dashboard!.runningTasks.any((t) => t.status == 'running')) {
        clockTick.value = clockTick.value + 1;
      }
    });
  }

  int liveTaskSeconds(TaskItem t) {
    if (t.status != 'running' || t.lastRunAt.isEmpty) return t.elapsedSeconds;
    final parsed = DateTime.tryParse(t.lastRunAt);
    if (parsed == null) return t.elapsedSeconds;
    final serverNow = (dashboard?.serverTimeMs ?? DateTime.now().millisecondsSinceEpoch) +
        DateTime.now().difference(_dashFetchedAt).inMilliseconds;
    final wallSec = ((serverNow - parsed.millisecondsSinceEpoch) ~/ 1000).clamp(0, 86400);
    final pending = (wallSec - t.elapsedSeconds).clamp(0, 38);
    return (t.elapsedSeconds + pending).clamp(0, t.targetMinutes * 60);
  }

  int get liveTodaySeconds {
    final d = dashboard;
    if (d == null) return 0;
    int pending = 0;
    for (final t in d.runningTasks) {
      if (t.status == 'running') {
        pending += (liveTaskSeconds(t) - t.elapsedSeconds).clamp(0, 38);
      }
    }
    return d.todaySeconds + pending;
  }

  Future<void> refreshAll() async {
    await Future.wait([
      refreshDashboard().catchError((_) {}),
      refreshBooks().catchError((_) {}),
      refreshTasksAndSmartPlan().catchError((_) {}),
      refreshTelemetryAndSettings().catchError((_) {}),
    ]);
    unawaited(_persistSnapshot());
  }

  Future<void> refreshDashboard() async {
    try {
      final results = await Future.wait([
        api.fetchDashboard(),
        api.fetchWeeklyDaily().catchError((_) => <DailyPoint>[]),
      ]);
      dashboard = results[0] as DashboardData;
      dashboardError = null;
      weeklyDaily = results[1] as List<DailyPoint>;
      _dashFetchedAt = DateTime.now();
      notifyListeners();
      _syncHomeWidget();
      unawaited(_persistSnapshot());
    } on ApiException catch (e) {
      if (e.statusCode == 401) {
        await logout();
        return;
      }
      dashboardError = e.message;
      notifyListeners();
      rethrow;
    } catch (e) {
      dashboardError = e.toString();
      notifyListeners();
      rethrow;
    }
  }

  Future<void> refreshBooks() async {
    books = await api.fetchBooks();
    notifyListeners();
  }

  Future<void> syncShelf() async {
    books = await api.syncShelf();
    notifyListeners();
    await refreshDashboard();
  }

  Future<void> refreshTasksAndSmartPlan() async {
    final res = await Future.wait([
      api.fetchTasks(),
      api.fetchSmartPlan().catchError((_) => const SmartPlanData()),
    ]);
    tasks = res[0] as List<TaskItem>;
    smartPlan = res[1] as SmartPlanData;
    notifyListeners();
  }

  Future<void> refreshTelemetryAndSettings() async {
    final res = await Future.wait([
      api.fetchTelemetry().catchError((_) => <String, dynamic>{}),
      api.fetchSettings().catchError((_) => <String, dynamic>{}),
    ]);
    telemetry = res[0];
    settingsMap = res[1];
    notifyListeners();
  }

  // Optimistic Pause / Resume with rollback
  Future<void> pauseAutoReading({int minutes = 0}) async {
    final prev = dashboard;
    if (prev != null) {
      final g = prev.guard;
      dashboard = _copyDashWithGuard(
        prev,
        GuardState(
          guardEnabled: g.guardEnabled,
          cooldownMinutes: g.cooldownMinutes,
          autoResume: g.autoResume,
          countManualTowardGoal: g.countManualTowardGoal,
          muted: true,
          muteUntil: minutes > 0 ? DateTime.now().add(Duration(minutes: minutes)).toIso8601String() : '',
          muteSource: 'manual',
          inDnd: g.inDnd,
          dndLabel: g.dndLabel,
          phoneActive: g.phoneActive,
          cooldownRemainingSeconds: g.cooldownRemainingSeconds,
          lastPhoneBook: g.lastPhoneBook,
          dndSlots: g.dndSlots,
        ),
      );
      notifyListeners();
    }
    try {
      await api.muteGuard(minutes: minutes, source: 'manual');
      await refreshDashboard();
    } catch (e) {
      dashboard = prev;
      notifyListeners();
      rethrow;
    }
  }

  Future<void> resumeAutoReading() async {
    final prev = dashboard;
    if (prev != null) {
      final g = prev.guard;
      dashboard = _copyDashWithGuard(
        prev,
        GuardState(
          guardEnabled: g.guardEnabled,
          cooldownMinutes: g.cooldownMinutes,
          autoResume: g.autoResume,
          countManualTowardGoal: g.countManualTowardGoal,
          muted: false,
          muteUntil: '',
          muteSource: '',
          inDnd: g.inDnd,
          dndLabel: g.dndLabel,
          phoneActive: g.phoneActive,
          cooldownRemainingSeconds: g.cooldownRemainingSeconds,
          lastPhoneBook: g.lastPhoneBook,
          dndSlots: g.dndSlots,
        ),
      );
      notifyListeners();
    }
    try {
      await api.resumeGuard(source: 'manual');
      await refreshDashboard();
    } catch (e) {
      dashboard = prev;
      notifyListeners();
      rethrow;
    }
  }

  Future<void> toggleGuardMute() async {
    if (dashboard?.guard.muted == true) {
      await resumeAutoReading();
    } else {
      await pauseAutoReading(minutes: 0);
    }
  }

  Future<void> stopTaskOptimistic(int taskId) async {
    final prev = dashboard;
    if (prev != null) {
      dashboard = DashboardData(
        account: prev.account,
        wrpaOk: prev.wrpaOk,
        todaySeconds: prev.todaySeconds,
        autoTodaySeconds: prev.autoTodaySeconds,
        manualTodaySeconds: prev.manualTodaySeconds,
        dailyGoalMinutes: prev.dailyGoalMinutes,
        tasksCount: prev.tasksCount,
        booksCount: prev.booksCount,
        serverTimeMs: prev.serverTimeMs,
        runningTasks: prev.runningTasks.where((t) => t.id != taskId).toList(),
        progressBooks: prev.progressBooks,
        idleRandom: prev.idleRandom,
        recentLogs: prev.recentLogs,
        guard: prev.guard,
        smartPlanToday: prev.smartPlanToday,
      );
      notifyListeners();
    }
    try {
      await api.stopTask(taskId);
      await refreshAll();
    } catch (e) {
      dashboard = prev;
      notifyListeners();
      rethrow;
    }
  }

  Future<void> patchTaskInline(int taskId, Map<String, dynamic> body) async {
    await api.updateTask(taskId, body);
    await refreshTasksAndSmartPlan();
  }

  Future<void> quickStartBook(BookItem book) async {
    final existing = tasks.where((t) => t.bookId == book.bookId).toList();
    if (existing.isNotEmpty) {
      await api.startTask(existing.first.id);
    } else {
      final created = await api.createTask({
        'book_id': book.bookId,
        'book_title': book.title,
        'target_minutes': lastTargetMinutes,
        'schedule_type': 'manual',
        'cron_expr': '30 8 * * *',
        'words_per_hour': lastWordsPerHour,
        'progress_sync_mode': 'cloud_latest',
        'on_finish_action': 'mark_stop',
        'auto_mark_finish': true,
      });
      await api.startTask(created.id);
    }
    await refreshAll();
  }

  Future<void> quickResumeTask(TaskItem task) async {
    await api.startTask(task.id);
    await refreshAll();
  }

  Future<void> startTaskById(int taskId) async {
    await api.startTask(taskId);
    await refreshAll();
  }

  Future<Map<String, dynamic>> markBookFinished(String bookId, {required bool finished, bool syncOfficial = true}) async {
    final res = await api.markBookFinished(bookId, finished: finished, syncOfficial: syncOfficial);
    await refreshAll();
    return res;
  }

  Future<Map<String, dynamic>> updateIdleRandom({bool? enabled, double? dailyHours, bool reshuffle = false}) async {
    final res = await api.updateIdleRandom(enabled: enabled, dailyHours: dailyHours, reshuffle: reshuffle);
    await Future.wait([refreshDashboard(), refreshTasksAndSmartPlan()]);
    return res;
  }

  Future<BookDetailData> fetchBookDetail(String bookId) => api.fetchBookDetail(bookId);

  Future<void> refreshPermissions() async {
    permStatus = await NativeGuardBridge.getPermissionStatus();
    notifyListeners();
  }

  Future<void> refreshNativeGuardStatus() => refreshPermissions();

  Future<void> setAutoStartGuard(bool enabled) async {
    await NativeGuardBridge.setAutoStartGuard(enabled);
    await refreshPermissions();
  }

  Future<bool> toggleNativeGuard(bool enable) async {
    if (enable) {
      await refreshPermissions();
      if (!permStatus.usageAccess) {
        await NativeGuardBridge.openUsageSettings();
        return false;
      }
      final started = await NativeGuardBridge.startGuard(api.cleanBase, api.token);
      await refreshPermissions();
      return started;
    } else {
      await NativeGuardBridge.stopGuard();
      await refreshPermissions();
      return true;
    }
  }

  @override
  void dispose() {
    _sse.disconnect();
    _tickTimer?.cancel();
    clockTick.dispose();
    api.close();
    super.dispose();
  }
}
