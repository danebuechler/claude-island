package io.github.danebuechler.claudeisland.widget

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.BatteryManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Battery and temperature for Island Glass.
 *
 * Temperature comes from Open-Meteo (open-meteo.com: free, no account). Only
 * an approximate position is used: Android's "approximate location", saved
 * rounded to two decimals (about 1 km) when the app is open, and those
 * rounded coordinates are all that's sent. Nothing else leaves the phone.
 */
object Weather {
    private const val PREFS = "weather"
    private const val STALE_MS = 30 * 60 * 1000L

    fun enabled(context: Context) = prefs(context).getBoolean("enabled", true)
    fun fahrenheit(context: Context) = prefs(context).getBoolean("fahrenheit", Locale.getDefault().country in setOf("US", "LR", "MM"))

    fun setEnabled(context: Context, on: Boolean) = prefs(context).edit().putBoolean("enabled", on).apply()
    fun setFahrenheit(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean("fahrenheit", on).putLong("at", 0).apply()
    }

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun hasPermission(context: Context) =
        context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** "47°F", or null when off, not allowed, or not known yet. */
    fun label(context: Context): String? {
        val p = prefs(context)
        if (!enabled(context) || !p.contains("temp")) return null
        // Older than 3 hours is no use.
        if (System.currentTimeMillis() - p.getLong("at", 0) > 3 * 3600 * 1000L) return null
        return "${p.getFloat("temp", 0f).roundToInt()}°${if (fahrenheit(context)) "F" else "C"}"
    }

    /** Battery level in percent (the system's last broadcast; no receiver needed). */
    fun battery(context: Context): Int? {
        val i = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return null
        val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        return if (level < 0 || scale <= 0) null else (level * 100f / scale).roundToInt()
    }

    /** Save the approximate position (call while the app is open). */
    fun rememberPlace(context: Context) {
        if (!enabled(context) || !hasPermission(context)) return
        val lm = context.getSystemService(LocationManager::class.java) ?: return
        val best: Location? = listOf("fused", LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
            .mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }
            .maxByOrNull { it.time }
        if (best != null) {
            save(context, best)
        } else {
            runCatching {
                lm.getCurrentLocation(LocationManager.NETWORK_PROVIDER, null, context.mainExecutor) { loc ->
                    if (loc != null) save(context, loc)
                }
            }
        }
    }

    private fun save(context: Context, loc: Location) {
        fun round(v: Double) = (v * 100).roundToInt() / 100.0
        prefs(context).edit().putString("lat", round(loc.latitude).toString()).putString("lon", round(loc.longitude).toString()).apply()
    }

    /** Fetch the temperature if it's older than 30 minutes. Blocking; true if it changed. */
    fun refresh(context: Context, force: Boolean = false): Boolean {
        val p = prefs(context)
        if (!enabled(context)) return false
        val lat = p.getString("lat", null) ?: return false
        val lon = p.getString("lon", null) ?: return false
        if (!force && System.currentTimeMillis() - p.getLong("at", 0) < STALE_MS) return false
        val unit = if (fahrenheit(context)) "fahrenheit" else "celsius"
        return runCatching {
            val conn = URL("https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&current=temperature_2m&temperature_unit=$unit")
                .openConnection() as HttpURLConnection
            val text = try {
                conn.connectTimeout = 10000
                conn.readTimeout = 15000
                if (conn.responseCode != 200) return false
                conn.inputStream.bufferedReader().use { it.readText() }
            } finally {
                conn.disconnect()
            }
            val t = JSONObject(text).getJSONObject("current").getDouble("temperature_2m").toFloat()
            val old = p.getFloat("temp", Float.NaN)
            p.edit().putFloat("temp", t).putLong("at", System.currentTimeMillis()).apply()
            old.roundToInt() != t.roundToInt() || old.isNaN()
        }.getOrDefault(false)
    }
}
