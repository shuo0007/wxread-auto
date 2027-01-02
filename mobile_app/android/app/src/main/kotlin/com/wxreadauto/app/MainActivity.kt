package com.wxreadauto.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AppOpsManager
import android.app.usage.UsageStatsManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.Process
import android.provider.MediaStore
import android.provider.Settings
import java.io.File
import java.io.FileOutputStream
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
        const val KEY_AUTO_START_GUARD = "auto_start_guard"
        const val KEY_COOLDOWN_MIN = "guard_cooldown_minutes"
        private const val REQ_POST_NOTIFICATIONS = 26882
    }

    private var pendingNotifResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getPermissionStatus" -> {
                        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        result.success(
                            mapOf(
                                "notification" to hasNotificationPermission(),
                                "batteryIgnored" to isIgnoringBatteryOptimizations(),
                                "usageAccess" to hasUsageAccessPermission(),
                                "accessibilityEnabled" to isAccessibilityServiceEnabled(),
                                "guardRunning" to WeReadGuardService.isRunning,
                                "autoStartEnabled" to prefs.getBoolean(KEY_AUTO_START_GUARD, true)
                            )
                        )
                    }
                    "requestNotificationPermission" -> {
                        if (hasNotificationPermission() || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                            result.success(true)
                        } else {
                            pendingNotifResult?.success(false)
                            pendingNotifResult = result
                            requestPermissions(
                                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                                REQ_POST_NOTIFICATIONS
                            )
                        }
                    }
                    "requestIgnoreBatteryOptimizations" -> {
                        if (isIgnoringBatteryOptimizations()) {
                            result.success(true)
                        } else {
                            openBatteryOptimizationRequest()
                            result.success(false)
                        }
                    }
                    "hasUsagePermission" -> result.success(hasUsageAccessPermission())
                    "openUsageSettings" -> {
                        openUsageAccessSettings()
                        result.success(true)
                    }
                    "openAccessibilitySettings" -> {
                        openAccessibilitySettings()
                        result.success(true)
                    }
                    "setAutoStartGuard" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: true
                        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        prefs.edit().putBoolean(KEY_AUTO_START_GUARD, enabled).apply()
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
                        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putBoolean(KEY_AUTO_START_GUARD, true)
                            .apply()
                        val svcIntent = Intent(this, WeReadGuardService::class.java)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(svcIntent)
                        } else {
                            startService(svcIntent)
                        }
                        result.success(true)
                    }
                    "stopGuard" -> {
                        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putBoolean(KEY_AUTO_START_GUARD, false)
                            .apply()
                        stopService(Intent(this, WeReadGuardService::class.java))
                        result.success(true)
                    }
                    "isGuardRunning" -> result.success(WeReadGuardService.isRunning)
                    "getCacheDir" -> result.success(cacheDir.absolutePath)
                    "saveQrAndOpenWeChat" -> {
                        val bytes = call.argument<ByteArray>("bytes")
                        if (bytes == null || bytes.isEmpty()) {
                            result.success(mapOf("saved" to false, "openedWeChat" to false))
                        } else {
                            val saved = savePngToGallery(bytes)
                            val opened = launchWeChat()
                            result.success(mapOf("saved" to saved, "openedWeChat" to opened))
                        }
                    }
                    "updateHomeWidgetSnapshot" -> {
                        val todaySec = (call.argument<Number>("todaySec"))?.toInt() ?: 0
                        val goalMin = (call.argument<Number>("goalMin"))?.toInt() ?: 120
                        val bookTitle = call.argument<String>("bookTitle") ?: ""
                        val muted = call.argument<Boolean>("muted") ?: false
                        val running = call.argument<Boolean>("running") ?: false
                        val cooldownMin = (call.argument<Number>("cooldownMin"))?.toInt() ?: 0
                        val statusText = call.argument<String>("statusText") ?: ""
                        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        val ed = prefs.edit()
                            .putInt(WeReadHomeWidgetProvider.KEY_WIDGET_TODAY_SEC, todaySec)
                            .putInt(WeReadHomeWidgetProvider.KEY_WIDGET_GOAL_MIN, goalMin)
                            .putString(WeReadHomeWidgetProvider.KEY_WIDGET_BOOK_TITLE, bookTitle)
                            .putBoolean(WeReadHomeWidgetProvider.KEY_WIDGET_MUTED, muted)
                            .putBoolean(KEY_TILE_MUTED, muted)
                            .putBoolean(WeReadHomeWidgetProvider.KEY_WIDGET_RUNNING, running)
                            .putString(WeReadHomeWidgetProvider.KEY_WIDGET_STATUS_TEXT, statusText)
                        if (cooldownMin in 2..60) {
                            ed.putInt(KEY_COOLDOWN_MIN, cooldownMin)
                        }
                        ed.apply()
                        WeReadHomeWidgetProvider.refreshAllWidgets(this)
                        result.success(true)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_POST_NOTIFICATIONS) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            pendingNotifResult?.success(granted)
            pendingNotifResult = null
        }
    }

    private fun saveCredentials(url: String, token: String) {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_SERVER_URL, url.trim().trimEnd('/'))
            .putString(KEY_TOKEN, token.trim())
            .apply()
    }

    private fun hasNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        return try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            pm.isIgnoringBatteryOptimizations(packageName)
        } catch (_: Throwable) {
            false
        }
    }

    @SuppressLint("BatteryLife")
    private fun openBatteryOptimizationRequest() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Throwable) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Throwable) {
            }
        }
    }

    private fun openUsageAccessSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val scoped = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                    data = Uri.parse("package:$packageName")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(scoped)
                return
            } catch (_: Throwable) {
            }
        }
        try {
            val fallback = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(fallback)
        } catch (_: Throwable) {
        }
    }

    private fun isAccessibilityServiceEnabled(): Boolean {
        return try {
            val enabled = Settings.Secure.getString(
                contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: return false
            val target = "$packageName/${WeReadAccessibilityService::class.java.name}"
            val shortTarget = "$packageName/.WeReadAccessibilityService"
            enabled.split(':').any { it.equals(target, ignoreCase = true) || it.equals(shortTarget, ignoreCase = true) }
        } catch (_: Throwable) {
            false
        }
    }

    private fun openAccessibilitySettings() {
        try {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: Throwable) {
        }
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

    private fun savePngToGallery(bytes: ByteArray): Boolean {
        val fileName = "wxread_login_${System.currentTimeMillis()}.png"
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/wxread-auto")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
                val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return false
                contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return false
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                contentResolver.update(uri, values, null, null)
                true
            } else {
                @Suppress("DEPRECATION")
                val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "wxread-auto")
                if (!dir.exists()) dir.mkdirs()
                val outFile = File(dir, fileName)
                FileOutputStream(outFile).use { it.write(bytes) }
                @Suppress("DEPRECATION")
                sendBroadcast(Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE, Uri.fromFile(outFile)))
                true
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun launchWeChat(): Boolean {
        return try {
            val launch = packageManager.getLaunchIntentForPackage("com.tencent.mm") ?: return false
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(launch)
            true
        } catch (_: Throwable) {
            false
        }
    }
}
