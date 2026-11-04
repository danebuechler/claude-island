package io.github.danebuechler.claudeisland.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.widget.RemoteViews
import androidx.compose.ui.graphics.toArgb
import io.github.danebuechler.claudeisland.MainActivity
import io.github.danebuechler.claudeisland.Prefs
import io.github.danebuechler.claudeisland.R
import io.github.danebuechler.claudeisland.ui.Palette

/**
 * Claude Island's home-screen widgets. Each is one picture drawn by Art from
 * the saved WidgetData (so it works while the app is closed) and opens the
 * app when tapped. Plain RemoteViews: they redraw at once, with no
 * background jobs for Android to postpone.
 */
enum class Kind(val design: Pair<Int, Int>, val receiver: Class<out AppWidgetProvider>) {
    TEAM(340 to 190, TeamWidgetReceiver::class.java),
    STATUS(170 to 170, StatusWidgetReceiver::class.java),
    USAGE(300 to 140, UsageWidgetReceiver::class.java),
    GLASS(340 to 200, GlassWidgetReceiver::class.java),
}

object IslandWidget {
    /** Redraw every Claude Island widget (after the data or settings changed). */
    fun refreshAll(context: Context) = refresh(context, Kind.entries)

    /** Redraw just Island Glass (battery or temperature changed). */
    fun refreshGlass(context: Context) = refresh(context, listOf(Kind.GLASS))

    private fun refresh(context: Context, kinds: List<Kind>) {
        val mgr = AppWidgetManager.getInstance(context)
        for (kind in kinds) {
            for (id in mgr.getAppWidgetIds(ComponentName(context, kind.receiver))) render(context, mgr, id, kind)
        }
    }

    fun render(context: Context, mgr: AppWidgetManager, id: Int, kind: Kind) {
        Prefs.load(context)
        val data = WidgetData.load(context)
        val s = Prefs.settings.value
        val hero = Palette.robots.getOrElse(s.heroColour) { Palette.robots[0] }.color.toArgb()
        val mate = Palette.robots.getOrElse(s.mateColour) { Palette.robots[1] }.color.toArgb()
        Art.holiday = s.holiday
        // The launcher's reported size (portrait: min width × max height);
        // launchers that report none (Niagara) get the design size.
        val o: Bundle = mgr.getAppWidgetOptions(id)
        var wdp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
        var hdp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
        if (wdp < 100 || hdp < 48) {
            wdp = kind.design.first
            hdp = kind.design.second
        }
        val density = context.resources.displayMetrics.density.coerceAtMost(2.75f)
        val w = (wdp * density).toInt().coerceIn(1, 1800)
        val h = (hdp * density).toInt().coerceIn(1, 1800)
        val open = openApp(context, kind)
        if (kind == Kind.GLASS) {
            mgr.updateAppWidget(id, glass(context, w, (hdp * density).toInt(), density, data, hero, mate, open))
            return
        }
        val bitmap: Bitmap = when (kind) {
            Kind.TEAM -> Art.team(w, h, density, data, hero, mate)
            Kind.STATUS -> Art.status(w, h, density, data, hero, mate)
            Kind.USAGE -> Art.usage(w, h, density, data)
            Kind.GLASS -> Art.glass(w, h, density, data, hero, mate)
        }
        val views = RemoteViews(context.packageName, R.layout.widget_image).apply {
            setImageViewBitmap(R.id.widget_image, bitmap)
            setContentDescription(R.id.widget_image, describe(kind, data))
            setOnClickPendingIntent(R.id.widget_root, open)
        }
        mgr.updateAppWidget(id, views)
    }

    private fun openApp(context: Context, kind: Kind) = PendingIntent.getActivity(
        context, kind.ordinal,
        Intent(context, MainActivity::class.java).setData(Uri.parse("claudeisland://open/home"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Island Glass, clock edition: live time and date, battery, temperature, Claude. */
    private fun glass(context: Context, w: Int, h: Int, density: Float, data: WidgetData, hero: Int, mate: Int, open: PendingIntent): RemoteViews {
        val battery = Weather.battery(context)
        val temp = Weather.label(context)
        // The strokes and row take 90dp (see widget_glass.xml); the Claude section gets the rest.
        val strip = (24 * density).toInt()
        val panelH = (h - (90 * density).toInt()).coerceAtLeast((60 * density).toInt())
        return RemoteViews(context.packageName, R.layout.widget_glass).apply {
            setImageViewBitmap(R.id.glass_top, Art.glassTop(w, strip, density, battery))
            setImageViewBitmap(R.id.glass_bottom, Art.glassBottom(w, strip, density, data.mood == "waiting"))
            setImageViewBitmap(R.id.glass_panel, Art.glassPanel(w, panelH, density, data, hero, mate))
            setTextViewText(R.id.glass_battery, battery?.let { "$it%" } ?: "–")
            setTextViewText(R.id.glass_temp, temp ?: "–")
            setContentDescription(R.id.glass_panel, describe(Kind.GLASS, data))
            setOnClickPendingIntent(R.id.widget_root, open)
        }
    }

    private fun describe(kind: Kind, d: WidgetData): String {
        val summary = if (!d.paired) "Claude Island: not paired" else "Claude: ${Art.stateWord(d.mood)}"
        return when (kind) {
            Kind.USAGE -> "Claude plan usage: 5 hours ${d.sessionPct ?: "unknown"} percent, week ${d.weekPct ?: "unknown"} percent"
            Kind.TEAM -> summary + d.sessions.joinToString("") { ". ${it.first}: ${Art.stateWord(it.second)}" }
            else -> summary
        }
    }
}

abstract class IslandWidgetReceiver(private val kind: Kind) : AppWidgetProvider() {
    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) IslandWidget.render(context, mgr, id, kind)
    }

    override fun onAppWidgetOptionsChanged(context: Context, mgr: AppWidgetManager, id: Int, options: Bundle) {
        IslandWidget.render(context, mgr, id, kind) // resized
    }
}

class TeamWidgetReceiver : IslandWidgetReceiver(Kind.TEAM)
class StatusWidgetReceiver : IslandWidgetReceiver(Kind.STATUS)
class UsageWidgetReceiver : IslandWidgetReceiver(Kind.USAGE)
class GlassWidgetReceiver : IslandWidgetReceiver(Kind.GLASS)
