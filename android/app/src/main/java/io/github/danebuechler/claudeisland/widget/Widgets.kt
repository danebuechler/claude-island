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
import kotlin.math.max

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
    GLASS(340 to 160, GlassWidgetReceiver::class.java),
    LOCK(110 to 170, LockWidgetReceiver::class.java),
    LOCK_SQUARE(120 to 120, LockSquareWidgetReceiver::class.java),
}

object IslandWidget {
    private val FRAME_IDS = intArrayOf(
        R.id.frame0, R.id.frame1, R.id.frame2, R.id.frame3, R.id.frame4, R.id.frame5,
        R.id.frame6, R.id.frame7, R.id.frame8, R.id.frame9, R.id.frame10, R.id.frame11,
    )

    /** Redraw every Claude Island widget (after the data or settings changed). */
    fun refreshAll(context: Context) = refresh(context, Kind.entries)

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
        Art.lockStyle = s.lockStyle
        Art.ring = when (s.lockRing) {
            "accent" -> Palette.accents.getOrElse(s.accent) { Palette.accents[0] }.color.toArgb()
            "white" -> 0xFFFFFFFF.toInt()
            else -> Art.LOCK_BLUE
        }
        // The launcher's reported size (portrait: min width × max height);
        // launchers that report none (Niagara) get the design size.
        val o: Bundle = mgr.getAppWidgetOptions(id)
        var wdp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
        var hdp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
        if (wdp < 60 || hdp < 48) {
            wdp = kind.design.first
            hdp = kind.design.second
        }
        val density = context.resources.displayMetrics.density.coerceAtMost(2.75f)
        val w = (wdp * density).toInt().coerceIn(1, 1800)
        val h = (hdp * density).toInt().coerceIn(1, 1800)
        val open = openApp(context, kind)
        if (kind == Kind.LOCK_SQUARE && s.holiday) {
            // The Christmas square: frames the widget flips through by itself,
            // kept to about 360 px a side so twelve of them stay small.
            val k = (360f / max(w, h)).coerceAtMost(1f)
            val fw = (w * k).toInt()
            val fh = (h * k).toInt()
            val views = RemoteViews(context.packageName, R.layout.widget_anim).apply {
                for (f in 0 until Art.FRAMES) {
                    setImageViewBitmap(FRAME_IDS[f], Art.lockXmas(fw, fh, density * k, data, hero, mate, f))
                }
                setContentDescription(R.id.widget_flipper, describe(kind, data))
                setOnClickPendingIntent(R.id.widget_root, open)
            }
            mgr.updateAppWidget(id, views)
            return
        }
        val bitmap: Bitmap = when (kind) {
            Kind.TEAM -> Art.team(w, h, density, data, hero, mate)
            Kind.STATUS -> Art.status(w, h, density, data, hero, mate)
            Kind.USAGE -> Art.usage(w, h, density, data)
            Kind.GLASS -> Art.glass(w, h, density, data, hero, mate)
            Kind.LOCK, Kind.LOCK_SQUARE -> Art.lock(w, h, density, data, hero, mate)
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

    private fun describe(kind: Kind, d: WidgetData): String {
        val summary = if (!d.paired) "Claude Island: not paired" else "Claude: ${Art.stateWord(d.mood)}"
        return when (kind) {
            Kind.USAGE, Kind.LOCK, Kind.LOCK_SQUARE -> "${if (kind != Kind.USAGE) "$summary. " else ""}Claude plan usage: 5 hours ${d.sessionPct ?: "unknown"} percent, week ${d.weekPct ?: "unknown"} percent"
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
class LockWidgetReceiver : IslandWidgetReceiver(Kind.LOCK)
class LockSquareWidgetReceiver : IslandWidgetReceiver(Kind.LOCK_SQUARE)
