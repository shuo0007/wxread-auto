package com.wxreadauto.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class WeReadGuardService : Service() {
    companion object {
        @Volatile
        var isRunning: Boolean = false
            private set

        private const val WEREAD_PACKAGE = "com.tencent.weread"
        private const val CHANNEL_ID = "wxread_guard_channel"
        private const val NOTIF_ID = 26881
    }

    private var executor: ScheduledExecutorService? = null
    private var lastForegroundWeRead: Boolean = false
    private var lastMuteBeatMs: Long = 0L

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        isRunning = true
        val notif = buildNotification("手机在读零冲突守卫运行中 · 正在监听微信读书前台状态")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIF_ID, notif)
        }
        startPolling()
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        executor?.shutdownNow()
        executor = null
        if (lastForegroundWeRead) {
            lastForegroundWeRead = false
            Thread { postGuardApi("/api/guard/resume", """{"source":"android_app_exit"}""") }.start()
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startPolling() {
        executor?.shutdownNow()
        executor = Executors.newSingleThreadScheduledExecutor()
        executor?.scheduleWithFixedDelay({
            try {
                checkForegroundWeRead()
            } catch (_: Throwable) {
            }
        }, 0L, 2L, TimeUnit.SECONDS)
    }

    private fun checkForegroundWeRead() {
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val now = System.currentTimeMillis()
        val events = usm.queryEvents(now - 90_000L, now)
        val event = UsageEvents.Event()
        var latestPkg: String? = null
        var latestEventType = -1
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val et = event.eventType
            if (et == UsageEvents.Event.ACTIVITY_RESUMED ||
                et == UsageEvents.Event.MOVE_TO_FOREGROUND ||
                et == UsageEvents.Event.ACTIVITY_PAUSED ||
                et == UsageEvents.Event.MOVE_TO_BACKGROUND
            ) {
                if (et == UsageEvents.Event.ACTIVITY_RESUMED || et == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    latestPkg = event.packageName
                    latestEventType = et
                } else if (event.packageName == WEREAD_PACKAGE && latestPkg == WEREAD_PACKAGE) {
                    latestPkg = null
                    latestEventType = et
                }
            }
        }
        val inWeRead = if (latestPkg != null) {
            latestPkg == WEREAD_PACKAGE
        } else if (latestEventType == UsageEvents.Event.ACTIVITY_PAUSED || latestEventType == UsageEvents.Event.MOVE_TO_BACKGROUND) {
            false
        } else {
            lastForegroundWeRead
        }

        if (inWeRead && (!lastForegroundWeRead || now - lastMuteBeatMs > 60_000L)) {
            lastForegroundWeRead = true
            lastMuteBeatMs = now
            postGuardApi(
                "/api/guard/mute",
                """{"minutes":0,"source":"android_app","book_title":"微信读书App"}"""
            )
            updateNotification("检测到微信读书运行中 · 服务端已零冲突静默避让")
        } else if (!inWeRead && lastForegroundWeRead) {
            lastForegroundWeRead = false
            postGuardApi("/api/guard/resume", """{"source":"android_app_exit"}""")
            updateNotification("手机在读零冲突守卫运行中 · 退出微信读书后按冷却期自动续刷")
        }
    }

    private fun postGuardApi(path: String, jsonBody: String): Boolean {
        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        val baseUrl = prefs.getString(MainActivity.KEY_SERVER_URL, "")?.trim()?.trimEnd('/') ?: ""
        val token = prefs.getString(MainActivity.KEY_TOKEN, "")?.trim() ?: ""
        if (baseUrl.isEmpty() || token.isEmpty()) return false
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
            val code = conn.responseCode
            code in 200..299
        } catch (_: Throwable) {
            false
        } finally {
            conn?.disconnect()
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "微信读书在读避让守卫",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "检测微信读书 App 前台状态并实时通知 wxread-auto 服务端静默避让"
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(text: String): Notification {
        val launchIntent = Intent(this, MainActivity::class.java)
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        val pending = PendingIntent.getActivity(this, 0, launchIntent, piFlags)
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("wxread-auto 零冲突守卫")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentIntent(pending)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification(text))
    }
}
