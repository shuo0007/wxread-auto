package com.wxreadauto.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.RemoteViews
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

class WeReadHomeWidgetProvider : AppWidgetProvider() {
    companion object {
        const val ACTION_WIDGET_TOGGLE_PAUSE = "com.wxreadauto.app.WIDGET_TOGGLE_PAUSE"
        const val ACTION_WIDGET_REFRESH = "com.wxreadauto.app.WIDGET_REFRESH"

        const val KEY_WIDGET_TODAY_SEC = "widget_today_sec"
        const val KEY_WIDGET_GOAL_MIN = "widget_goal_min"
        const val KEY_WIDGET_BOOK_TITLE = "widget_book_title"
        const val KEY_WIDGET_MUTED = "widget_muted"
        const val KEY_WIDGET_RUNNING = "widget_running"
        const val KEY_WIDGET_STATUS_TEXT = "widget_status_text"

        fun refreshAllWidgets(context: Context) {
            try {
                val appCtx = context.applicationContext
                val mgr = AppWidgetManager.getInstance(appCtx)
                val ids = mgr.getAppWidgetIds(ComponentName(appCtx, WeReadHomeWidgetProvider::class.java))
                if (ids.isEmpty()) return
                for (id in ids) {
                    updateSingleWidget(appCtx, mgr, id)
                }
            } catch (_: Throwable) {
            }
        }

        private fun updateSingleWidget(context: Context, mgr: AppWidgetManager, widgetId: Int) {
            val prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            val todaySec = prefs.getInt(KEY_WIDGET_TODAY_SEC, 0)
            val goalMin = prefs.getInt(KEY_WIDGET_GOAL_MIN, 120).coerceAtLeast(30)
            val bookTitle = prefs.getString(KEY_WIDGET_BOOK_TITLE, "") ?: ""
            val muted = prefs.getBoolean(KEY_WIDGET_MUTED, false) || WeReadDetectorHub.inWeRead
            val running = prefs.getBoolean(KEY_WIDGET_RUNNING, false)
            val customStatus = prefs.getString(KEY_WIDGET_STATUS_TEXT, "") ?: ""

            val hoursStr = String.format(Locale.US, "%.1fh", todaySec / 3600.0)
            val goalPct = ((todaySec * 100.0) / (goalMin * 60.0)).toInt().coerceIn(0, 999)
            val statusLine = when {
                WeReadDetectorHub.inWeRead -> "手机看书中 · 云端挂机已暂停"
                muted -> "云端挂机已暂停 · 点右侧恢复"
                running && bookTitle.isNotEmpty() -> "正在挂机《$bookTitle》"
                customStatus.isNotEmpty() -> customStatus
                else -> "守护正常 · 打开微信读书自动避让"
            }

            val views = RemoteViews(context.packageName, R.layout.widget_wxread_home)
            views.setTextViewText(R.id.widget_today_text, "今日 $hoursStr")
            views.setTextViewText(R.id.widget_goal_pct, "$goalPct%")
            views.setTextViewText(R.id.widget_status_text, statusLine)
            views.setTextViewText(R.id.widget_toggle_btn, if (muted) "恢复挂机" else "暂停挂机")
            views.setInt(
                R.id.widget_toggle_btn,
                "setBackgroundResource",
                if (muted) R.drawable.widget_btn_warn_bg else R.drawable.widget_btn_bg
            )
            views.setTextColor(
                R.id.widget_toggle_btn,
                if (muted) 0xFFF59E0B.toInt() else 0xFFFFFFFF.toInt()
            )

            val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            val openPi = PendingIntent.getActivity(context, 301, launchIntent, piFlags)
            views.setOnClickPendingIntent(R.id.widget_info_area, openPi)

            val toggleIntent = Intent(context, WeReadHomeWidgetProvider::class.java).apply {
                action = ACTION_WIDGET_TOGGLE_PAUSE
            }
            val togglePi = PendingIntent.getBroadcast(context, 302, toggleIntent, piFlags)
            views.setOnClickPendingIntent(R.id.widget_toggle_btn, togglePi)

            mgr.updateAppWidget(widgetId, views)
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        refreshAllWidgets(context)
        fetchDashboardSnapshotAsync(context.applicationContext)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_WIDGET_TOGGLE_PAUSE -> handleTogglePause(context.applicationContext)
            ACTION_WIDGET_REFRESH -> fetchDashboardSnapshotAsync(context.applicationContext)
        }
    }

    private fun handleTogglePause(appCtx: Context) {
        val prefs = appCtx.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        val currentlyMuted = prefs.getBoolean(KEY_WIDGET_MUTED, false) || WeReadDetectorHub.inWeRead
        val nextMuted = !currentlyMuted
        prefs.edit()
            .putBoolean(KEY_WIDGET_MUTED, nextMuted)
            .putBoolean(MainActivity.KEY_TILE_MUTED, nextMuted)
            .apply()
        refreshAllWidgets(appCtx)

        Thread {
            val baseUrl = prefs.getString(MainActivity.KEY_SERVER_URL, "")?.trim()?.trimEnd('/') ?: ""
            val token = prefs.getString(MainActivity.KEY_TOKEN, "")?.trim() ?: ""
            if (baseUrl.isEmpty() || token.isEmpty()) return@Thread
            val path = if (nextMuted) "/api/guard/mute" else "/api/guard/resume"
            val body = if (nextMuted) """{"minutes":0,"source":"widget","book_title":""}""" else """{"source":"widget"}"""
            var conn: HttpURLConnection? = null
            try {
                conn = (URL("$baseUrl$path").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 4000
                    readTimeout = 4000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    setRequestProperty("Authorization", "Bearer $token")
                }
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body) }
                val ok = conn.responseCode in 200..299
                if (!ok) {
                    prefs.edit()
                        .putBoolean(KEY_WIDGET_MUTED, currentlyMuted)
                        .putBoolean(MainActivity.KEY_TILE_MUTED, currentlyMuted)
                        .apply()
                }
            } catch (_: Throwable) {
                prefs.edit()
                    .putBoolean(KEY_WIDGET_MUTED, currentlyMuted)
                    .putBoolean(MainActivity.KEY_TILE_MUTED, currentlyMuted)
                    .apply()
            } finally {
                conn?.disconnect()
                refreshAllWidgets(appCtx)
            }
        }.start()
    }

    private fun fetchDashboardSnapshotAsync(appCtx: Context) {
        Thread {
            val prefs = appCtx.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            val baseUrl = prefs.getString(MainActivity.KEY_SERVER_URL, "")?.trim()?.trimEnd('/') ?: ""
            val token = prefs.getString(MainActivity.KEY_TOKEN, "")?.trim() ?: ""
            if (baseUrl.isEmpty() || token.isEmpty()) return@Thread
            var conn: HttpURLConnection? = null
            try {
                conn = (URL("$baseUrl/api/dashboard").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 4000
                    readTimeout = 4000
                    setRequestProperty("Authorization", "Bearer $token")
                }
                if (conn.responseCode in 200..299) {
                    val raw = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                    val j = JSONObject(raw)
                    val todaySec = j.optInt("today_seconds", 0)
                    val goalMin = j.optInt("daily_goal_minutes", 120)
                    val guard = j.optJSONObject("guard")
                    val muted = guard?.optBoolean("muted", false) ?: false
                    val cooldown = guard?.optInt("guard_cooldown_minutes", 10) ?: 10
                    val runningArr = j.optJSONArray("running_tasks")
                    val hasRunning = runningArr != null && runningArr.length() > 0
                    val bookTitle = if (hasRunning) runningArr.optJSONObject(0)?.optString("book_title", "") ?: "" else ""
                    prefs.edit()
                        .putInt(KEY_WIDGET_TODAY_SEC, todaySec)
                        .putInt(KEY_WIDGET_GOAL_MIN, goalMin)
                        .putString(KEY_WIDGET_BOOK_TITLE, bookTitle)
                        .putBoolean(KEY_WIDGET_MUTED, muted)
                        .putBoolean(MainActivity.KEY_TILE_MUTED, muted)
                        .putBoolean(KEY_WIDGET_RUNNING, hasRunning)
                        .putInt(MainActivity.KEY_COOLDOWN_MIN, cooldown.coerceIn(2, 60))
                        .apply()
                    refreshAllWidgets(appCtx)
                }
            } catch (_: Throwable) {
            } finally {
                conn?.disconnect()
            }
        }.start()
    }
}
