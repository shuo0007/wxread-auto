import 'dart:convert';
import 'package:http/http.dart' as http;
import '../models/models.dart';

class ApiException implements Exception {
  final int statusCode;
  final String message;

  const ApiException(this.statusCode, this.message);

  @override
  String toString() => message;
}

class WxReadApiClient {
  String baseUrl;
  String token;
  final http.Client _http;

  WxReadApiClient({this.baseUrl = '', this.token = '', http.Client? client})
      : _http = client ?? http.Client();

  String get cleanBase => baseUrl.trim().replaceAll(RegExp(r'/+$'), '');

  Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        if (token.isNotEmpty) 'Authorization': 'Bearer $token',
      };

  Future<Map<String, dynamic>> _req(String method, String path, {Map<String, dynamic>? body}) async {
    if (cleanBase.isEmpty) throw const ApiException(0, '请先配置服务端地址');
    final uri = Uri.parse('$cleanBase/api$path');
    late http.Response res;
    if (method == 'GET') {
      res = await _http.get(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    } else if (method == 'POST') {
      res = await _http.post(uri, headers: _headers(), body: body != null ? jsonEncode(body) : null).timeout(const Duration(seconds: 15));
    } else if (method == 'PUT') {
      res = await _http.put(uri, headers: _headers(), body: body != null ? jsonEncode(body) : null).timeout(const Duration(seconds: 15));
    } else if (method == 'DELETE') {
      res = await _http.delete(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    } else {
      throw ApiException(0, 'Unsupported method $method');
    }
    Map<String, dynamic> data = {};
    if (res.bodyBytes.isNotEmpty) {
      try {
        final parsed = jsonDecode(utf8.decode(res.bodyBytes));
        if (parsed is Map<String, dynamic>) data = parsed;
      } catch (_) {}
    }
    if (res.statusCode >= 400) {
      throw ApiException(res.statusCode, (data['detail'] ?? '请求失败 (${res.statusCode})').toString());
    }
    return data;
  }

  Future<String> login(String password) async {
    final res = await _req('POST', '/panel/login', body: {'password': password});
    final tok = (res['token'] ?? '').toString();
    token = tok;
    return tok;
  }

  Future<DashboardData> fetchDashboard() async => DashboardData.fromJson(await _req('GET', '/dashboard'));

  Future<List<DailyPoint>> fetchWeeklyDaily() async {
    final res = await _req('GET', '/stats/overview');
    return (res['daily'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(DailyPoint.fromJson).toList();
  }

  Future<List<BookItem>> fetchBooks() async {
    final res = await _req('GET', '/shelf/books');
    return (res['books'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(BookItem.fromJson).toList();
  }

  Future<List<BookItem>> syncShelf() async {
    final res = await _req('POST', '/shelf/sync');
    return (res['books'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(BookItem.fromJson).toList();
  }

  Future<Map<String, dynamic>> analyzeBook(String bookId) => _req('POST', '/books/${Uri.encodeComponent(bookId)}/analyze');

  Future<BookDetailData> fetchBookDetail(String bookId, {int limit = 100}) async =>
      BookDetailData.fromJson(await _req('GET', '/books/${Uri.encodeComponent(bookId)}/detail?limit=$limit'));

  Future<Map<String, dynamic>> markBookFinished(String bookId, {required bool finished, bool syncOfficial = true}) =>
      _req('POST', '/books/${Uri.encodeComponent(bookId)}/mark-finish', body: {
        'finished': finished,
        'sync_official': syncOfficial,
      });

  Future<List<TaskItem>> fetchTasks() async {
    final res = await _req('GET', '/tasks');
    return (res['tasks'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(TaskItem.fromJson).toList();
  }

  Future<TaskItem> createTask(Map<String, dynamic> body) async {
    final res = await _req('POST', '/tasks', body: body);
    return TaskItem.fromJson(res['task'] as Map<String, dynamic>);
  }

  Future<void> updateTask(int id, Map<String, dynamic> body) => _req('PUT', '/tasks/$id', body: body);
  Future<void> deleteTask(int id) => _req('DELETE', '/tasks/$id');
  Future<void> startTask(int id) => _req('POST', '/tasks/$id/start');
  Future<void> stopTask(int id) => _req('POST', '/tasks/$id/stop');

  Future<SmartPlanData> fetchSmartPlan() async => SmartPlanData.fromJson(await _req('GET', '/smart-plan'));
  Future<void> updateSmartPlan(Map<String, dynamic> body) => _req('PUT', '/smart-plan', body: body);
  Future<void> rebuildSmartPlan() => _req('POST', '/smart-plan/rebuild');
  Future<Map<String, dynamic>> updateIdleRandom({bool? enabled, double? dailyHours, bool reshuffle = false}) =>
      _req('POST', '/smart-plan/idle-random', body: {
        if (enabled != null) 'enabled': enabled,
        if (dailyHours != null) 'daily_hours': dailyHours,
        'reshuffle': reshuffle,
      });
  Future<void> skipSlice(int id) => _req('POST', '/smart-plan/slices/$id/skip');

  Future<GuardState> muteGuard({int minutes = 0, String source = 'manual'}) async =>
      GuardState.fromJson(await _req('POST', '/guard/mute', body: {'minutes': minutes, 'source': source}));

  Future<GuardState> resumeGuard({String source = 'manual'}) async =>
      GuardState.fromJson(await _req('POST', '/guard/resume', body: {'source': source}));

  Future<Map<String, dynamic>> probeGuard() => _req('POST', '/guard/probe');
  Future<GuardState> updateGuard(Map<String, dynamic> body) async => GuardState.fromJson(await _req('PUT', '/guard', body: body));

  Future<Map<String, dynamic>> fetchTelemetry() => _req('GET', '/system/telemetry');
  Future<Map<String, dynamic>> fetchSettings() => _req('GET', '/settings');
  Future<void> updateSettings(Map<String, dynamic> body) => _req('PUT', '/settings', body: body);
  Future<Map<String, dynamic>> autoFetchApiKey() => _req('POST', '/settings/auto-apikey');
  Future<Map<String, dynamic>> testPush() => _req('POST', '/settings/test-push');
  Future<void> clearLogs() => _req('DELETE', '/logs');

  Future<List<RunLogItem>> fetchLogs({String status = 'all', int limit = 100}) async {
    final qs = status.isNotEmpty && status != 'all' ? '?status=${Uri.encodeComponent(status)}&limit=$limit' : '?limit=$limit';
    final res = await _req('GET', '/logs$qs');
    return (res['logs'] as List<dynamic>? ?? []).whereType<Map<String, dynamic>>().map(RunLogItem.fromJson).toList();
  }

  Future<Map<String, dynamic>> batchAddSmartPlan({
    required List<String> bookIds,
    int targetMinutes = 60,
    double wordsPerHour = 4.0,
    bool inSmartPlan = true,
  }) =>
      _req('POST', '/tasks/batch-add-smart', body: {
        'book_ids': bookIds,
        'target_minutes': targetMinutes,
        'words_per_hour': wordsPerHour,
        'in_smart_plan': inSmartPlan,
      });

  static Future<int?> pingServerMs(String serverUrl) async {
    final clean = serverUrl.trim().replaceAll(RegExp(r'/+$'), '');
    if (clean.isEmpty) return null;
    final sw = Stopwatch()..start();
    final client = http.Client();
    try {
      final r = await client.get(Uri.parse('$clean/api/health')).timeout(const Duration(seconds: 4));
      sw.stop();
      return r.statusCode == 200 ? sw.elapsedMilliseconds : null;
    } catch (_) {
      return null;
    } finally {
      client.close();
    }
  }

  Future<Map<String, dynamic>> fetchQr({bool reauth = false}) => _req('GET', '/weauth/qr?reauth=${reauth ? 'true' : 'false'}');
  Future<Map<String, dynamic>> pollQr(String uid) => _req('GET', '/weauth/poll?uid=${Uri.encodeComponent(uid)}');
  Future<Map<String, dynamic>> verifyQrOtp(String uid, String otp) => _req('POST', '/weauth/verify-code', body: {'uid': uid, 'otp': otp});

  void close() => _http.close();
}
