import 'package:flutter/services.dart';

class NativeGuardBridge {
  static const _channel = MethodChannel('com.wxreadauto/guard');

  static Future<bool> hasUsagePermission() async {
    try {
      return await _channel.invokeMethod<bool>('hasUsagePermission') ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<void> openUsageSettings() async {
    try {
      await _channel.invokeMethod('openUsageSettings');
    } catch (_) {}
  }

  static Future<void> syncCredentials(String serverUrl, String token) async {
    try {
      await _channel.invokeMethod('syncGuardCredentials', {
        'serverUrl': serverUrl,
        'token': token,
      });
    } catch (_) {}
  }

  static Future<bool> startGuard(String serverUrl, String token) async {
    try {
      return await _channel.invokeMethod<bool>('startGuard', {
            'serverUrl': serverUrl,
            'token': token,
          }) ??
          false;
    } catch (_) {
      return false;
    }
  }

  static Future<void> stopGuard() async {
    try {
      await _channel.invokeMethod('stopGuard');
    } catch (_) {}
  }

  static Future<bool> isGuardRunning() async {
    try {
      return await _channel.invokeMethod<bool>('isGuardRunning') ?? false;
    } catch (_) {
      return false;
    }
  }
}
