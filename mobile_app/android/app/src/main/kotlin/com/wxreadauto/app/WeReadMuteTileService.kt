package com.wxreadauto.app

import android.content.Context
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

class WeReadMuteTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        refreshTileUi()
    }

    override fun onClick() {
        super.onClick()
        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        val currentlyMuted = prefs.getBoolean(MainActivity.KEY_TILE_MUTED, false)
        val nextMuted = !currentlyMuted
        prefs.edit().putBoolean(MainActivity.KEY_TILE_MUTED, nextMuted).apply()
        refreshTileUi()

        Thread {
            val path = if (nextMuted) "/api/guard/mute" else "/api/guard/resume"
            val body = if (nextMuted) {
                """{"minutes":0,"source":"tile","book_title":"快捷磁贴静音"}"""
            } else {
                """{"source":"tile"}"""
            }
            val ok = sendTileRequest(path, body)
            if (!ok) {
                prefs.edit().putBoolean(MainActivity.KEY_TILE_MUTED, currentlyMuted).apply()
            }
            refreshTileUi()
        }.start()
    }

    private fun refreshTileUi() {
        val tile = qsTile ?: return
        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        val muted = prefs.getBoolean(MainActivity.KEY_TILE_MUTED, false)
        tile.label = "wxread 避让"
        tile.state = if (muted) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.subtitle = if (muted) "静音避让中" else "点击避让"
        }
        tile.updateTile()
    }

    private fun sendTileRequest(path: String, jsonBody: String): Boolean {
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
            conn.responseCode in 200..299
        } catch (_: Throwable) {
            false
        } finally {
            conn?.disconnect()
        }
    }
}
