package com.wxreadauto.app

import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class WeReadGuardService : Service() {
    companion object {
        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private var executor: ScheduledExecutorService? = null
    @Volatile
    private var screenInteractive: Boolean = true

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    screenInteractive = false
                    WeReadDetectorHub.onScreenOff(this@WeReadGuardService)
                }
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
                    screenInteractive = true
                    executor?.execute {
                        try {
                            checkForegroundWeRead()
                        } catch (_: Throwable) {
                        }
                    }
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        WeReadDetectorHub.ensureChannels(this)
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        screenInteractive = pm?.isInteractive ?: true
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(screenReceiver, filter)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        isRunning = true
        val initialNotif = WeReadDetectorHub.buildOngoingNotification(
            this,
            if (WeReadDetectorHub.inWeRead) "检测到正在看微信读书 · 云端挂机已暂停" else "自动阅读守护中 · 打开微信读书自动暂停",
            showResumeAction = WeReadDetectorHub.inWeRead
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                WeReadDetectorHub.ONGOING_NOTIF_ID,
                initialNotif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(WeReadDetectorHub.ONGOING_NOTIF_ID, initialNotif)
        }

        when (intent?.action) {
            WeReadDetectorHub.ACTION_RESUME_NOW -> WeReadDetectorHub.handleManualResume(this)
            WeReadDetectorHub.ACTION_PAUSE_1H -> WeReadDetectorHub.handleManualPause1h(this)
        }

        if (executor == null || executor?.isShutdown == true) {
            startPolling()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        try {
            unregisterReceiver(screenReceiver)
        } catch (_: Throwable) {
        }
        executor?.shutdownNow()
        executor = null
        WeReadDetectorHub.onServiceDestroyed(this)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startPolling() {
        executor?.shutdownNow()
        executor = Executors.newSingleThreadScheduledExecutor()
        executor?.scheduleWithFixedDelay({
            try {
                if (screenInteractive) {
                    checkForegroundWeRead()
                }
            } catch (_: Throwable) {
            }
        }, 0L, 800L, TimeUnit.MILLISECONDS)
    }

    private fun checkForegroundWeRead() {
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val now = System.currentTimeMillis()
        val events = usm.queryEvents(now - 120_000L, now)
        val event = UsageEvents.Event()
        var latestResumedPkg: String? = null
        var latestResumedTs = 0L
        var latestWeReadStopTs = 0L

        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val et = event.eventType
            val pkg = event.packageName ?: continue
            if (et == UsageEvents.Event.ACTIVITY_RESUMED || et == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                if (!WeReadDetectorHub.isIgnoredOverlayPackage(pkg)) {
                    latestResumedPkg = pkg
                    latestResumedTs = event.timeStamp
                }
            } else if (et == UsageEvents.Event.ACTIVITY_STOPPED && pkg == WeReadDetectorHub.WEREAD_PACKAGE) {
                latestWeReadStopTs = event.timeStamp
            }
        }

        if (latestResumedPkg == WeReadDetectorHub.WEREAD_PACKAGE) {
            if (latestWeReadStopTs > latestResumedTs + 500L) {
                WeReadDetectorHub.onWeReadStopped(this, debounceMs = 2500L)
            } else {
                WeReadDetectorHub.onWeReadForeground(this, "usage")
            }
            return
        }

        if (latestResumedPkg != null) {
            WeReadDetectorHub.onOtherForeground(this, latestResumedPkg, debounceMs = 1500L)
            return
        }

        // No recent events in last 120s while screen is ON (long uninterrupted page reading):
        // Preserve inWeRead state; if not inWeRead, fallback check daily stats lastTimeUsed.
        if (!WeReadDetectorHub.inWeRead) {
            val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, now - 300_000L, now)
            val top = stats?.maxByOrNull { it.lastTimeUsed }
            if (top != null && top.packageName == WeReadDetectorHub.WEREAD_PACKAGE && now - top.lastTimeUsed < 15_000L) {
                WeReadDetectorHub.onWeReadForeground(this, "usage_fallback")
            }
        } else {
            // Keep heartbeating mute while user reads a single page > 60s
            WeReadDetectorHub.onWeReadForeground(this, "usage_steady")
        }
    }
}
