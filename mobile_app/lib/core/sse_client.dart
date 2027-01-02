import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;

class SseEvent {
  final String name;
  final Map<String, dynamic> data;

  const SseEvent(this.name, this.data);
}

class SseClient {
  http.Client? _client;
  StreamSubscription<String>? _sub;
  Timer? _retryTimer;
  bool _disposed = false;
  int _retrySec = 2;

  void connect({
    required String baseUrl,
    required String token,
    required void Function(bool connected) onStatus,
    required void Function(SseEvent event) onEvent,
    void Function()? onUnauthorized,
  }) {
    disconnect();
    _disposed = false;
    _open(
      baseUrl: baseUrl,
      token: token,
      onStatus: onStatus,
      onEvent: onEvent,
      onUnauthorized: onUnauthorized,
    );
  }

  Future<void> _open({
    required String baseUrl,
    required String token,
    required void Function(bool connected) onStatus,
    required void Function(SseEvent event) onEvent,
    void Function()? onUnauthorized,
  }) async {
    if (_disposed || baseUrl.isEmpty || token.isEmpty) return;
    final clean = baseUrl.trim().replaceAll(RegExp(r'/+$'), '');
    final uri = Uri.parse('$clean/api/events?token=${Uri.encodeComponent(token)}');
    final client = http.Client();
    _client = client;
    try {
      final req = http.Request('GET', uri);
      req.headers['Accept'] = 'text/event-stream';
      final resp = await client.send(req).timeout(const Duration(seconds: 15));
      if (resp.statusCode == 401) {
        disconnect();
        onStatus(false);
        onUnauthorized?.call();
        return;
      }
      if (resp.statusCode != 200) {
        onStatus(false);
        _scheduleRetry(
          baseUrl: baseUrl,
          token: token,
          onStatus: onStatus,
          onEvent: onEvent,
          onUnauthorized: onUnauthorized,
        );
        return;
      }
      _retrySec = 2;
      onStatus(true);
      String curEvent = 'message';
      final dataBuf = StringBuffer();
      _sub = resp.stream.transform(utf8.decoder).transform(const LineSplitter()).listen(
        (line) {
          if (line.isEmpty) {
            if (dataBuf.isNotEmpty) {
              try {
                final decoded = jsonDecode(dataBuf.toString());
                if (decoded is Map<String, dynamic>) {
                  onEvent(SseEvent(curEvent, decoded));
                }
              } catch (_) {}
              dataBuf.clear();
            }
            curEvent = 'message';
          } else if (line.startsWith('event:')) {
            curEvent = line.substring(6).trim();
          } else if (line.startsWith('data:')) {
            dataBuf.write(line.substring(5).trim());
          }
        },
        onError: (_) {
          onStatus(false);
          _scheduleRetry(
            baseUrl: baseUrl,
            token: token,
            onStatus: onStatus,
            onEvent: onEvent,
            onUnauthorized: onUnauthorized,
          );
        },
        onDone: () {
          onStatus(false);
          _scheduleRetry(
            baseUrl: baseUrl,
            token: token,
            onStatus: onStatus,
            onEvent: onEvent,
            onUnauthorized: onUnauthorized,
          );
        },
      );
    } catch (_) {
      onStatus(false);
      _scheduleRetry(
        baseUrl: baseUrl,
        token: token,
        onStatus: onStatus,
        onEvent: onEvent,
        onUnauthorized: onUnauthorized,
      );
    }
  }

  void _scheduleRetry({
    required String baseUrl,
    required String token,
    required void Function(bool connected) onStatus,
    required void Function(SseEvent event) onEvent,
    void Function()? onUnauthorized,
  }) {
    if (_disposed) return;
    _retryTimer?.cancel();
    final wait = _retrySec;
    _retrySec = (_retrySec * 2).clamp(2, 16);
    _retryTimer = Timer(Duration(seconds: wait), () {
      _open(
        baseUrl: baseUrl,
        token: token,
        onStatus: onStatus,
        onEvent: onEvent,
        onUnauthorized: onUnauthorized,
      );
    });
  }

  void disconnect() {
    _disposed = true;
    _retryTimer?.cancel();
    _retryTimer = null;
    _sub?.cancel();
    _sub = null;
    _client?.close();
    _client = null;
  }
}
