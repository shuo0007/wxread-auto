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

  final WxReadApiClient api = WxReadApiClient();
  final SseClient _sse = SseClient();
  Timer? _tickTimer;

  bool initialized = false;
  bool loading = false;
  bool sseConnected = false;
  bool rememberPassword = true;
  String savedPassword = '';
  bool _onboardingDismissed = false;
  PermissionSnapshot permStatus = const PermissionSnapshot();
  ThemeMode themeMode = ThemeMode.system;

  List<ServerProfile> profiles = const [
    ServerProfile(name: '默认云端节点', url: 'http://103.236.89.43:64505'),
  ];

  DashboardData? dashboard;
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
      await refreshAll();
    }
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
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_kToken);
    notifyListeners();
  }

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
      onEvent: (ev) {
        if (ev.name == 'guard_state' && dashboard != null) {
          final g = GuardState.fromJson(ev.data);
          dashboard = DashboardData(
            account: dashboard!.account,
            wrpaOk: dashboard!.wrpaOk,
            todaySeconds: dashboard!.todaySeconds,
            autoTodaySeconds: dashboard!.autoTodaySeconds,
            manualTodaySeconds: dashboard!.manualTodaySeconds,
            dailyGoalMinutes: dashboard!.dailyGoalMinutes,
            tasksCount: dashboard!.tasksCount,
            booksCount: dashboard!.booksCount,
            serverTimeMs: dashboard!.serverTimeMs,
            runningTasks: dashboard!.runningTasks,
            recentLogs: dashboard!.recentLogs,
            guard: g,
            smartPlanToday: dashboard!.smartPlanToday,
          );
          notifyListeners();
        } else if (ev.name == 'task_heartbeat' || ev.name == 'task_status' || ev.name == 'slice_update') {
          refreshDashboard().catchError((_) {});
          refreshTasksAndSmartPlan().catchError((_) {});
        }
      },
    );
    _tickTimer?.cancel();
    _tickTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (dashboard != null && dashboard!.runningTasks.any((t) => t.status == 'running')) {
        notifyListeners();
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
      refreshDashboard(),
      refreshBooks(),
      refreshTasksAndSmartPlan(),
      refreshTelemetryAndSettings(),
    ]);
  }

  Future<void> refreshDashboard() async {
    try {
      final results = await Future.wait([
        api.fetchDashboard(),
        api.fetchWeeklyDaily().catchError((_) => <DailyPoint>[]),
      ]);
      dashboard = results[0] as DashboardData;
      weeklyDaily = results[1] as List<DailyPoint>;
      _dashFetchedAt = DateTime.now();
      notifyListeners();
    } on ApiException catch (e) {
      if (e.statusCode == 401) await logout();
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

  Future<void> pauseAutoReading({int minutes = 0}) async {
    await api.muteGuard(minutes: minutes, source: 'manual');
    await refreshDashboard();
  }

  Future<void> resumeAutoReading() async {
    await api.resumeGuard(source: 'manual');
    await refreshDashboard();
  }

  Future<void> toggleGuardMute() async {
    if (dashboard?.guard.muted == true) {
      await resumeAutoReading();
    } else {
      await pauseAutoReading(minutes: 0);
    }
  }

  Future<void> quickStartBook(BookItem book) async {
    final existing = tasks.where((t) => t.bookId == book.bookId).toList();
    if (existing.isNotEmpty) {
      await api.startTask(existing.first.id);
    } else {
      final created = await api.createTask({
        'book_id': book.bookId,
        'book_title': book.title,
        'target_minutes': 45,
        'schedule_type': 'manual',
        'cron_expr': '30 8 * * *',
        'words_per_hour': 4.0,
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
    api.close();
    super.dispose();
  }
}
