package io.github.danebuechler.claudeisland.widget

import android.content.Context
import io.github.danebuechler.claudeisland.net.Snapshot
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the widgets show, saved on the phone so they can draw the last-known
 * state even when the app isn't running (the background connection keeps
 * it fresh).
 */
data class WidgetData(
    val host: String = "",
    val online: Boolean = false,
    val paired: Boolean = false,
    val sessions: List<Pair<String, String>> = emptyList(), // name, state
    val waiting: Int = 0,
    val sessionPct: Int? = null,
    val weekPct: Int? = null,
    val sessionReset: Long? = null,
    val updated: Long = 0,
) {
    /** The state Claude is in overall: needs you > working > done > idle. */
    val mood: String
        get() = when {
            waiting > 0 || sessions.any { it.second == "waiting" } -> "waiting"
            sessions.any { it.second == "working" } -> "working"
            sessions.firstOrNull()?.second == "done" -> "done"
            else -> "idle"
        }

    fun key() = listOf(host, online, paired, sessions, waiting, sessionPct, weekPct).toString()

    fun save(context: Context) {
        val o = JSONObject()
            .put("host", host).put("online", online).put("paired", paired).put("waiting", waiting)
            .put("sessions", JSONArray(sessions.map { JSONArray(listOf(it.first, it.second)) }))
            .put("sessionPct", sessionPct ?: JSONObject.NULL).put("weekPct", weekPct ?: JSONObject.NULL)
            .put("sessionReset", sessionReset ?: JSONObject.NULL).put("updated", updated)
        context.getSharedPreferences("widget", Context.MODE_PRIVATE).edit().putString("data", o.toString()).apply()
    }

    companion object {
        fun load(context: Context): WidgetData {
            val s = context.getSharedPreferences("widget", Context.MODE_PRIVATE).getString("data", null) ?: return WidgetData()
            return runCatching {
                val o = JSONObject(s)
                val arr = o.optJSONArray("sessions") ?: JSONArray()
                WidgetData(
                    host = o.optString("host"), online = o.optBoolean("online"), paired = o.optBoolean("paired"),
                    sessions = (0 until arr.length()).map { arr.getJSONArray(it).let { a -> a.getString(0) to a.getString(1) } },
                    waiting = o.optInt("waiting"),
                    sessionPct = if (o.isNull("sessionPct")) null else o.optInt("sessionPct"),
                    weekPct = if (o.isNull("weekPct")) null else o.optInt("weekPct"),
                    sessionReset = if (o.isNull("sessionReset")) null else o.optLong("sessionReset"),
                    updated = o.optLong("updated"),
                )
            }.getOrDefault(WidgetData())
        }

        fun from(host: String, online: Boolean, snap: Snapshot?) = WidgetData(
            host = host, online = online, paired = true,
            sessions = snap?.sessions?.map { it.name to it.state } ?: emptyList(),
            waiting = snap?.approvals?.size ?: 0,
            sessionPct = snap?.usage?.session?.percent, weekPct = snap?.usage?.week?.percent,
            sessionReset = snap?.usage?.session?.resetsAt,
            updated = System.currentTimeMillis(),
        )
    }
}
