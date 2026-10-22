package io.github.danebuechler.claudeisland.widget

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import io.github.danebuechler.claudeisland.MainActivity
import io.github.danebuechler.claudeisland.Prefs
import io.github.danebuechler.claudeisland.Repo
import io.github.danebuechler.claudeisland.ui.Palette

/** "Your team": your Claude Code sessions on the home screen. */
class TeamWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        Repo.init(context)
        provideContent { Content(context) }
    }

    @Composable
    private fun Content(context: Context) {
        val ui by Repo.state.collectAsState()
        val s by Prefs.settings.collectAsState()
        val colours = listOf(
            Palette.robots.getOrElse(s.heroColour) { Palette.robots[0] }.color,
            Palette.robots.getOrElse(s.mateColour) { Palette.robots[1] }.color,
        )
        val white = ColorProvider(Color.White)
        val dim = ColorProvider(Color(0xFFA9ADC0))
        val open = actionStartActivity(Intent(context, MainActivity::class.java).setData(Uri.parse("claudeisland://open/home")))
        Column(
            GlanceModifier.fillMaxSize().background(Palette.night).cornerRadius(24.dp).padding(14.dp).clickable(open),
        ) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Your team", style = TextStyle(color = dim, fontSize = 13.sp), modifier = GlanceModifier.defaultWeight())
                Text(ui.pairing?.host ?: "", style = TextStyle(color = dim, fontSize = 11.sp))
            }
            Spacer(GlanceModifier.height(8.dp))
            val sessions = ui.snap?.sessions.orEmpty()
            when {
                ui.pairing == null -> Text("Open Claude Island to pair", style = TextStyle(color = white, fontSize = 14.sp))
                ui.snap == null -> Text("Open Claude Island to connect", style = TextStyle(color = white, fontSize = 14.sp))
                sessions.isEmpty() -> Text("No sessions in the last 30 minutes", style = TextStyle(color = white, fontSize = 14.sp))
                else -> sessions.take(4).forEachIndexed { i, sess ->
                    Row(GlanceModifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(GlanceModifier.size(22.dp, 18.dp).background(colours[i % 2]).cornerRadius(6.dp)) {}
                        Spacer(GlanceModifier.width(10.dp))
                        Column(GlanceModifier.defaultWeight()) {
                            Text(sess.name, style = TextStyle(color = white, fontSize = 14.sp, fontWeight = FontWeight.Medium), maxLines = 1)
                            Text(
                                when (sess.state) { "working" -> "Working"; "waiting" -> "Needs you"; "done" -> "Done"; else -> "Ready" },
                                style = TextStyle(
                                    color = ColorProvider(
                                        when (sess.state) { "working" -> Palette.orange; "waiting" -> Palette.amber; "done" -> Palette.green; else -> Color(0xFFA9ADC0) }
                                    ),
                                    fontSize = 12.sp,
                                ),
                            )
                        }
                    }
                }
            }
        }
    }

    companion object {
        suspend fun refresh(context: Context) = TeamWidget().updateAll(context)
    }
}

class TeamWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = TeamWidget()
}
