package com.wxreadauto.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

object WeReadDetectorHub {
    const val WEREAD_PACKAGE = "com.tencent.weread"
    const val CHANNEL_ONGOING_ID = "wxread_guard_channel"
    const val CHANNEL_ALERT_ID = "wxread_guard_alerts_v2"
    const val ONGOING_NOTIF_ID = 26881
    const val ALERT_NOTIF_ID = 26883

    const val ACTION_RESUME_NOW = "com.wxreadauto.app.ACTION_RESUME_NOW"
    const val ACTION_PAUSE_1H = "com.wxreadauto.app.ACTION_PAUSE_1H"

    private const val DEFAULT_COOLDOWN_MIN = 10L
    private const val MUTE_BEAT_INTERVAL_MS = 55_000L

    private val IGNORED_PACKAGES = setOf(
        "android",
        "com.android.systemui",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.miui.securitycenter",
        "com.lbe.security.miui",
        "com.coloros.safecenter",
        "com.vivo.permissionmanager",
        "com.huawei.systemmanager",
        "com.tencent.wetype",
        "com.sohu.inputmethod.sogou",
        "com.sohu.inputmethod.sogou.xiaomi",
        "com.baidu.input",
        "com.baidu.input_mi",
        "com.iflytek.inputmethod",
        "com.iflytek.inputmethod.miui",
        "com.google.android.inputmethod.latin"
    )

    private val stateLock = Any()
    private val networkExecutor = Executors.newSingleThreadExecutor()
    private val timerExecutor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()

    @Volatile
    var inWeRead: Boolean = false
        private set

    @Volatile
    private var lastMuteBeatMs: Long = 0L

    @Volatile
    private var cooldownUntilMs: Long = 0L

    @Volatile
    private var manualPauseUntilMs: Long = 0L

    private var pendingExitTask: ScheduledFuture<*>? = null
    private var cooldownTickTask: ScheduledFuture<*>? = null

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ongoing = NotificationChannel(
                CHANNEL_ONGOING_ID,
                "手机阅读自动检测（常驻状态）",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "持续展示微信读书守护状态与冷却倒计时"
                setShowBadge(false)
            }
            val alert = NotificationChannel(
                CHANNEL_ALERT_ID,
                "微信读书状态切换提醒",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "进入或退出微信读书时即时弹出状态确认横幅"
                enableVibration(false)
                setSound(null, null)
                setShowBadge(false)
            }
            nm.createNotificationChannel(ongoing)
            nm.createNotificationChannel(alert)
        }
    }

    fun getCooldownMinutes(context: Context): Long {
        val prefs = context.applicationContext.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getInt(MainActivity.KEY_COOLDOWN_MIN, DEFAULT_COOLDOWN_MIN.toInt()).coerceIn(2, 60).toLong()
    }

    fun syncCooldownMinutes(context: Context, minutes: Int) {
        if (minutes <= 0) return
        val clamped = minutes.coerceIn(2, 60)
        context.applicationContext.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putInt(MainActivity.KEY_COOLDOWN_MIN, clamped)
            .apply()
    }

    fun isIgnoredOverlayPackage(pkg: String?): Boolean {
        if (pkg.isNullOrBlank()) return true
        if (pkg == WEREAD_PACKAGE) return false
        if (IGNORED_PACKAGES.contains(pkg)) return true
        val low = pkg.lowercase()
        return low.contains("inputmethod") || low.contains(".ime") || low.contains("keyboard") || low.contains("systemui")
    }

    fun onWeReadForeground(context: Context, sourceTag: String = "usage") {
        val appCtx = context.applicationContext
        val now = System.currentTimeMillis()
        var shouldSendMute = false
        var transitionedIn = false
        synchronized(stateLock) {
            pendingExitTask?.cancel(false)
            pendingExitTask = null
            cooldownUntilMs = 0L
            manualPauseUntilMs = 0L
            stopCooldownTickerLocked()
            if (!inWeRead) {
                inWeRead = true
                transitionedIn = true
                shouldSendMute = true
                lastMuteBeatMs = now
            } else if (now - lastMuteBeatMs >= MUTE_BEAT_INTERVAL_MS) {
                shouldSendMute = true
                lastMuteBeatMs = now
            }
        }
        if (shouldSendMute) {
            sendApiAsync(
                appCtx,
                "/api/guard/mute",
                """{"minutes":0,"source":"android_app","book_title":"微信读书App"}"""
            )
        }
        if (transitionedIn) {
            updateOngoingNotification(appCtx, "检测到正在看微信读书 · 云端挂机已暂停", showResumeAction = true)
            postTransientAlert(appCtx, "检测到打开微信读书", "云端自动刷读已立即暂停，请安心看书")
            WeReadHomeWidgetProvider.refreshAllWidgets(appCtx)
        }
    }

    fun onOtherForeground(context: Context, pkg: String, debounceMs: Long = 1500L) {
        if (isIgnoredOverlayPackage(pkg)) return
        val appCtx = context.applicationContext
        synchronized(stateLock) {
            if (!inWeRead) return
            if (pendingExitTask != null && !pendingExitTask!!.isDone) return
            pendingExitTask = timerExecutor.schedule({
                confirmWeReadExit(appCtx)
            }, debounceMs, TimeUnit.MILLISECONDS)
        }
    }

    fun onWeReadStopped(context: Context, debounceMs: Long = 2500L) {
        val appCtx = context.applicationContext
        synchronized(stateLock) {
            if (!inWeRead) return
            if (pendingExitTask != null && !pendingExitTask!!.isDone) return
            pendingExitTask = timerExecutor.schedule({
                confirmWeReadExit(appCtx)
            }, debounceMs, TimeUnit.MILLISECONDS)
        }
    }

    fun onScreenOff(context: Context) {
        val appCtx = context.applicationContext
        synchronized(stateLock) {
            if (!inWeRead) return
            pendingExitTask?.cancel(false)
            pendingExitTask = timerExecutor.schedule({
                confirmWeReadExit(appCtx, silentAlert = true)
            }, 25_000L, TimeUnit.MILLISECONDS)
        }
    }

    fun onAccessibilityPackage(context: Context, pkg: String?) {
        if (pkg.isNullOrBlank()) return
        if (pkg == WEREAD_PACKAGE) {
            onWeReadForeground(context, "accessibility")
        } else {
            onOtherForeground(context, pkg, debounceMs = 1200L)
        }
    }

    private fun confirmWeReadExit(appCtx: Context, silentAlert: Boolean = false) {
        val now = System.currentTimeMillis()
        val initialCd = getCooldownMinutes(appCtx)
        synchronized(stateLock) {
            if (!inWeRead) return
            inWeRead = false
            pendingExitTask = null
            cooldownUntilMs = now + initialCd * 60_000L
            startCooldownTickerLocked(appCtx)
        }
        sendApiAsync(appCtx, "/api/guard/resume", """{"source":"android_app_exit"}""") { ok, body ->
            if (ok && body.isNotBlank()) {
                try {
                    val serverCd = JSONObject(body).optInt("guard_cooldown_minutes", 0)
                    if (serverCd in 2..60 && serverCd.toLong() != initialCd) {
                        syncCooldownMinutes(appCtx, serverCd)
                        synchronized(stateLock) {
                            if (!inWeRead && cooldownUntilMs > 0L) {
                                cooldownUntilMs = now + serverCd * 60_000L
                            }
                        }
                        refreshCountdownNotification(appCtx)
                    }
                } catch (_: Throwable) {
                }
            }
        }
        updateOngoingNotification(appCtx, "已退出微信读书 · 约 ${initialCd} 分钟后自动续刷", showResumeAction = true)
        if (!silentAlert) {
            postTransientAlert(appCtx, "已退出微信读书", "静默冷却约 ${initialCd} 分钟后将自动继续挂机")
        }
        WeReadHomeWidgetProvider.refreshAllWidgets(appCtx)
    }

    fun handleManualResume(context: Context) {
        val appCtx = context.applicationContext
        synchronized(stateLock) {
            pendingExitTask?.cancel(false)
            pendingExitTask = null
            inWeRead = false
            cooldownUntilMs = 0L
            manualPauseUntilMs = 0L
            stopCooldownTickerLocked()
        }
        appCtx.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(WeReadHomeWidgetProvider.KEY_WIDGET_MUTED, false)
            .putBoolean(MainActivity.KEY_TILE_MUTED, false)
            .apply()
        sendApiAsync(appCtx, "/api/guard/resume", """{"source":"manual"}""")
        updateOngoingNotification(appCtx, "自动阅读守护中 · 打开微信读书自动暂停", showResumeAction = false)
        postTransientAlert(appCtx, "已恢复自动刷读", "云端挂机已切回待命与自动执行状态")
        WeReadHomeWidgetProvider.refreshAllWidgets(appCtx)
    }

    fun handleManualPause1h(context: Context) {
        val appCtx = context.applicationContext
        val now = System.currentTimeMillis()
        synchronized(stateLock) {
            pendingExitTask?.cancel(false)
            pendingExitTask = null
            inWeRead = false
            cooldownUntilMs = 0L
            manualPauseUntilMs = now + 60 * 60_000L
            startCooldownTickerLocked(appCtx)
        }
        appCtx.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(WeReadHomeWidgetProvider.KEY_WIDGET_MUTED, true)
            .putBoolean(MainActivity.KEY_TILE_MUTED, true)
            .apply()
        sendApiAsync(appCtx, "/api/guard/mute", """{"minutes":60,"source":"manual","book_title":""}""")
        updateOngoingNotification(appCtx, "已手动暂停挂机 · 约 60 分钟后自动恢复", showResumeAction = true)
        postTransientAlert(appCtx, "已暂停挂机 1 小时", "可随时在通知栏点击「立即恢复」")
        WeReadHomeWidgetProvider.refreshAllWidgets(appCtx)
    }

    fun onServiceDestroyed(context: Context) {
        val appCtx = context.applicationContext
        var wasIn = false
        synchronized(stateLock) {
            pendingExitTask?.cancel(false)
            pendingExitTask = null
            stopCooldownTickerLocked()
            cooldownUntilMs = 0L
            manualPauseUntilMs = 0L
            if (inWeRead) {
                inWeRead = false
                wasIn = true
            }
        }
        if (wasIn) {
            sendApiAsync(appCtx, "/api/guard/resume", """{"source":"android_app_exit"}""")
        }
    }

    private fun startCooldownTickerLocked(appCtx: Context) {
        stopCooldownTickerLocked()
        cooldownTickTask = timerExecutor.scheduleWithFixedDelay({
            refreshCountdownNotification(appCtx)
        }, 30L, 30L, TimeUnit.SECONDS)
    }

    private fun stopCooldownTickerLocked() {
        cooldownTickTask?.cancel(false)
        cooldownTickTask = null
    }

    private fun refreshCountdownNotification(appCtx: Context) {
        val now = System.currentTimeMillis()
        var text: String? = null
        var showResume = false
        synchronized(stateLock) {
            if (inWeRead) {
                stopCooldownTickerLocked()
                return
            }
            if (manualPauseUntilMs > 0L) {
                val remMin = ((manualPauseUntilMs - now) + 59_999L) / 60_000L
                if (remMin > 0L) {
                    text = "已手动暂停挂机 · 约 ${remMin} 分钟后自动恢复"
                    showResume = true
                } else {
                    manualPauseUntilMs = 0L
                    stopCooldownTickerLocked()
                    text = "自动阅读守护中 · 打开微信读书自动暂停"
                    showResume = false
                }
            } else if (cooldownUntilMs > 0L) {
                val remMin = ((cooldownUntilMs - now) + 59_999L) / 60_000L
                if (remMin > 0L) {
                    text = "已退出微信读书 · 约 ${remMin} 分钟后自动续刷"
                    showResume = true
                } else {
                    cooldownUntilMs = 0L
                    stopCooldownTickerLocked()
                    text = "自动阅读守护中 · 打开微信读书自动暂停"
                    showResume = false
                }
            } else {
                stopCooldownTickerLocked()
                return
            }
        }
        text?.let { updateOngoingNotification(appCtx, it, showResume) }
    }

    fun buildOngoingNotification(context: Context, text: String, showResumeAction: Boolean = false): Notification {
        ensureChannels(context)
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        val launchIntent = Intent(context, MainActivity::class.java)
        val contentPi = PendingIntent.getActivity(context, 0, launchIntent, piFlags)

        val actionIntent = Intent(context, WeReadGuardService::class.java).apply {
            action = if (showResumeAction) ACTION_RESUME_NOW else ACTION_PAUSE_1H
        }
        val actionCode = if (showResumeAction) 101 else 102
        val actionPi = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PendingIntent.getForegroundService(context, actionCode, actionIntent, piFlags)
        } else {
            PendingIntent.getService(context, actionCode, actionIntent, piFlags)
        }
        val actionTitle = if (showResumeAction) "立即恢复" else "暂停 1 小时"

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, CHANNEL_ONGOING_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }
        return builder
            .setContentTitle("wxread-auto 自动阅读守护")
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_tile_read)
            .setContentIntent(contentPi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(Notification.Action.Builder(null, actionTitle, actionPi).build())
            .build()
    }

    fun updateOngoingNotification(context: Context, text: String, showResumeAction: Boolean = false) {
        if (!WeReadGuardService.isRunning) return
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(ONGOING_NOTIF_ID, buildOngoingNotification(context, text, showResumeAction))
        } catch (_: Throwable) {
        }
    }

    fun postTransientAlert(context: Context, title: String, text: String) {
        try {
            ensureChannels(context)
            val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
            val launchIntent = Intent(context, MainActivity::class.java)
            val contentPi = PendingIntent.getActivity(context, 2, launchIntent, piFlags)
            val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Notification.Builder(context, CHANNEL_ALERT_ID).setTimeoutAfter(4500L)
            } else {
                @Suppress("DEPRECATION")
                Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH)
            }
            val notif = builder
                .setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(R.drawable.ic_tile_read)
                .setContentIntent(contentPi)
                .setAutoCancel(true)
                .build()
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(ALERT_NOTIF_ID, notif)
        } catch (_: Throwable) {
        }
    }

    private fun sendApiAsync(
        context: Context,
        path: String,
        jsonBody: String,
        onResponse: ((Boolean, String) -> Unit)? = null
    ) {
        networkExecutor.execute {
            var res = postGuardApi(context, path, jsonBody)
            if (!res.first) {
                try {
                    Thread.sleep(1200L)
                } catch (_: InterruptedException) {
                    return@execute
                }
                res = postGuardApi(context, path, jsonBody)
            }
            onResponse?.invoke(res.first, res.second)
        }
    }

    private fun postGuardApi(context: Context, path: String, jsonBody: String): Pair<Boolean, String> {
        val prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        val baseUrl = prefs.getString(MainActivity.KEY_SERVER_URL, "")?.trim()?.trimEnd('/') ?: ""
        val token = prefs.getString(MainActivity.KEY_TOKEN, "")?.trim() ?: ""
        if (baseUrl.isEmpty() || token.isEmpty()) return Pair(false, "")
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$baseUrl$path").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 4000
                readTimeout = 4000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Authorization", "Bearer $token")
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(jsonBody) }
            val ok = conn.responseCode in 200..299
            val body = if (ok) {
                try {
                    conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                } catch (_: Throwable) {
                    ""
                }
            } else {
                ""
            }
            Pair(ok, body)
        } catch (_: Throwable) {
            Pair(false, "")
        } finally {
            conn?.disconnect()
        }
    }
}
