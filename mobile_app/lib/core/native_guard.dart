import 'package:flutter/services.dart';
import '../models/models.dart';

class NativeGuardBridge {
  static const _channel = MethodChannel('com.wxreadauto/guard');

  static Future<PermissionSnapshot> getPermissionStatus() async {
    try {
      final raw = await _channel.invokeMethod<Map<dynamic, dynamic>>('getPermissionStatus');
      return PermissionSnapshot.fromMap(raw);
    } catch (_) {
      return const PermissionSnapshot();
    }
  }

  static Future<bool> requestNotificationPermission() async {
    try {
      return await _channel.invokeMethod<bool>('requestNotificationPermission') ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> requestIgnoreBatteryOptimizations() async {
    try {
      return await _channel.invokeMethod<bool>('requestIgnoreBatteryOptimizations') ?? false;
    } catch (_) {
      return false;
    }
  }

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

  static Future<void> openAccessibilitySettings() async {
    try {
      await _channel.invokeMethod('openAccessibilitySettings');
    } catch (_) {}
  }

  static Future<void> setAutoStartGuard(bool enabled) async {
    try {
      await _channel.invokeMethod('setAutoStartGuard', {'enabled': enabled});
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
