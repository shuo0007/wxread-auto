package com.wxreadauto.app

import android.app.AppOpsManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        const val CHANNEL = "com.wxreadauto/guard"
        const val PREFS_NAME = "wxread_guard_prefs"
        const val KEY_SERVER_URL = "server_url"
        const val KEY_TOKEN = "token"
        const val KEY_TILE_MUTED = "tile_muted"
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "hasUsagePermission" -> result.success(hasUsageAccessPermission())
                    "openUsageSettings" -> {
                        val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                        result.success(true)
                    }
                    "syncGuardCredentials" -> {
                        val url = call.argument<String>("serverUrl") ?: ""
                        val token = call.argument<String>("token") ?: ""
                        saveCredentials(url, token)
                        result.success(true)
                    }
                    "startGuard" -> {
                        val url = call.argument<String>("serverUrl")
                        val token = call.argument<String>("token")
                        if (!url.isNullOrBlank() && !token.isNullOrBlank()) {
                            saveCredentials(url, token)
                        }
                        if (!hasUsageAccessPermission()) {
                            result.success(false)
                            return@setMethodCallHandler
                        }
                        val svcIntent = Intent(this, WeReadGuardService::class.java)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(svcIntent)
                        } else {
                            startService(svcIntent)
                        }
                        result.success(true)
                    }
                    "stopGuard" -> {
                        stopService(Intent(this, WeReadGuardService::class.java))
                        result.success(true)
                    }
                    "isGuardRunning" -> result.success(WeReadGuardService.isRunning)
                    else -> result.notImplemented()
                }
            }
    }

    private fun saveCredentials(url: String, token: String) {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_SERVER_URL, url.trim().trimEnd('/'))
            .putString(KEY_TOKEN, token.trim())
            .apply()
    }

    private fun hasUsageAccessPermission(): Boolean {
        return try {
            val appOps = getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    packageName
                )
            }
            if (mode == AppOpsManager.MODE_ALLOWED) return true
            val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val now = System.currentTimeMillis()
            val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, now - 60_000, now)
            stats != null && stats.isNotEmpty()
        } catch (_: Throwable) {
            false
        }
    }
}
