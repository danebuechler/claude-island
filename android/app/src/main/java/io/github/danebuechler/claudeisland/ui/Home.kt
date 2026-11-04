package io.github.danebuechler.claudeisland.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.danebuechler.claudeisland.Link
import io.github.danebuechler.claudeisland.Repo
import io.github.danebuechler.claudeisland.Settings
import io.github.danebuechler.claudeisland.UiState
import io.github.danebuechler.claudeisland.net.Edit
import io.github.danebuechler.claudeisland.net.Limit
import io.github.danebuechler.claudeisland.net.Session
import io.github.danebuechler.claudeisland.net.Week

val stateText = mapOf("working" to "Working", "waiting" to "Needs you", "done" to "Done", "idle" to "Ready")

@Composable
fun stateColor(state: String): Color = when (state) {
    "working" -> MaterialTheme.colorScheme.primary
    "waiting" -> Palette.amber
    "done" -> Palette.green
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}

@Composable
fun HomeScreen(ui: UiState, settings: Settings, modifier: Modifier = Modifier) {
    val island = LocalIsland.current
    val snap = ui.snap
    val sessions = snap?.sessions ?: emptyList()
    val lead = sessions.firstOrNull()
    var diff by remember { mutableStateOf<Pair<Session, Edit>?>(null) }

    LaunchedEffect(settings.showWeek, ui.link) {
        if (settings.showWeek && ui.link == Link.ONLINE) Repo.loadWeek()
    }

    LazyColumn(modifier, contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 24.dp)) {
        item { StatusLine(ui) }
        item {
            HeroCard(lead, snap?.status ?: "idle", island, onDiff = { s, e -> diff = s to e })
        }
        if (snap != null && snap.approvals.isNotEmpty()) {
            item { SectionLabel(if (snap.approvals.size == 1) "Waiting for you" else "Waiting for you · ${snap.approvals.size}") }
            items(snap.approvals, key = { it.id }) { a ->
                if (a.isQuestion) QuestionCard(a, Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
                else ApprovalCard(a, Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
            }
        }
        if (sessions.size > 1) {
            item { SectionLabel("Your team") }
            item {
                Card(
                    Modifier.padding(horizontal = 16.dp).fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
                    shape = cardShape(),
                ) {
                    sessions.drop(1).forEachIndexed { i, s ->
                        if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        TeamRow(s, if (i % 2 == 0) island.mate else island.hero, onDiff = { e -> diff = s to e })
                    }
                }
            }
        }
        if (settings.showWeek && ui.week != null) {
            item { SectionLabel("Last week · ${weekRange(ui.week)}") }
            item { WeekCard(ui.week) }
        }
        if (settings.showUsage) {
            item { SectionLabel("Plan usage") }
            item { UsageCard(snap?.usage?.session, snap?.usage?.week) }
        }
    }

    diff?.let { (s, e) -> DiffSheet(s, e) { diff = null } }
}

@Composable
private fun StatusLine(ui: UiState) {
    val running = ui.snap?.sessions?.count { it.state == "working" || it.state == "waiting" } ?: 0
    val (dot, text) = when (ui.link) {
        Link.ONLINE -> Palette.teal to "Connected to ${ui.snap?.host ?: ui.pairing?.host}"
        Link.CONNECTING -> Palette.amber to "Connecting…"
        Link.OFFLINE -> MaterialTheme.colorScheme.error to "Offline"
        Link.UNPAIRED -> MaterialTheme.colorScheme.error to "Not paired"
    }
    Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(8.dp).clip(CircleShape).background(dot))
            Spacer(Modifier.width(8.dp))
            Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f))
            if (ui.link == Link.ONLINE) Text("$running running", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ui.problem?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 6.dp))
        }
    }
}

@Composable
private fun HeroCard(lead: Session?, status: String, island: IslandColors, onDiff: (Session, Edit) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val state = lead?.state ?: status
    Card(
        Modifier.padding(horizontal = 12.dp).fillMaxWidth(),
        shape = cardShape(8.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
    ) {
        Box {
            if (island.nightBanner) {
                MeadowBanner(island.hero, island.mate, state, night = island.sky, height = 150.dp)
            }
            Row(Modifier.padding(20.dp).heightIn(min = 110.dp), verticalAlignment = Alignment.CenterVertically) {
                if (!island.nightBanner) {
                    Robot(island.hero, state, size = 72.dp)
                    Spacer(Modifier.width(16.dp))
                }
                Column {
                    val onBanner = when {
                        !island.nightBanner -> MaterialTheme.colorScheme.onSurface
                        island.sky -> Color.White
                        else -> Color(0xFF1B1C22) // dark text on the day sky
                    }
                    Text(lead?.name ?: "Claude Code", style = MaterialTheme.typography.titleLarge, color = onBanner, maxLines = 2)
                    Text(if (lead?.name == "Quick ask") "From Claude Island" else "Claude Code",
                        style = MaterialTheme.typography.bodySmall, color = onBanner.copy(alpha = 0.7f))
                    Text(stateText[state] ?: state, style = MaterialTheme.typography.titleMedium, color = onBanner)
                }
            }
        }
        if (lead != null) {
            Row(Modifier.padding(start = 14.dp, bottom = 12.dp, top = if (island.nightBanner) 8.dp else 0.dp)) {
                FilledTonalButton(onClick = { open = !open }) {
                    Icon(if (open) Icons.Filled.KeyboardArrowDown else Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Details")
                }
            }
            AnimatedVisibility(open) { SessionDetails(lead, onDiff) }
        } else {
            Text("No Claude Code sessions in the last 30 minutes.", style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 16.dp))
        }
    }
}

@Composable
private fun SessionDetails(s: Session, onDiff: (Session, Edit) -> Unit) {
    Column(Modifier.padding(start = 20.dp, end = 20.dp, bottom = 16.dp)) {
        Text(s.folder, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (s.prompt.isNotEmpty()) {
            Text("“${s.prompt}”", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 6.dp, bottom = 4.dp),
                color = MaterialTheme.colorScheme.onSurface)
        }
        if (s.stepCount > s.steps.size) {
            Text("… ${s.stepCount - s.steps.size} earlier steps", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        s.steps.forEachIndexed { i, step ->
            val current = i == s.steps.lastIndex && s.state == "working"
            Text("${if (current) "▸" else "·"} $step", style = MaterialTheme.typography.bodySmall,
                color = if (current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(vertical = 1.dp))
        }
        if (s.edits.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            s.edits.forEach { e -> EditRow(e) { onDiff(s, e) } }
        }
    }
}

@Composable
fun EditRow(e: Edit, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 2.dp).clip(RoundedCornerShape(8.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh).clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(e.name, fontFamily = FontFamily.Monospace, fontSize = 13.sp, modifier = Modifier.weight(1f),
            maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
        Text("+${e.added}", fontFamily = FontFamily.Monospace, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color(0xFF4CB860))
        Spacer(Modifier.width(8.dp))
        Text("−${e.removed}", fontFamily = FontFamily.Monospace, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color(0xFFE8685D))
    }
}

@Composable
private fun TeamRow(s: Session, color: Color, onDiff: (Edit) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column(Modifier.clickable { open = !open }.padding(horizontal = 16.dp, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Robot(color, s.state, size = 34.dp, glow = false)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(s.name, style = MaterialTheme.typography.titleSmall)
                Text(stateText[s.state] ?: s.state, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Box(Modifier.size(8.dp).clip(CircleShape).background(stateColor(s.state)))
        }
        AnimatedVisibility(open) {
            Column(Modifier.padding(top = 8.dp, start = 46.dp)) {
                if (s.prompt.isNotEmpty()) Text("“${s.prompt}”", style = MaterialTheme.typography.bodySmall)
                s.steps.takeLast(4).forEach { Text("· $it", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis) }
                s.edits.forEach { e -> EditRow(e) { onDiff(e) } }
            }
        }
    }
}

@Composable
fun SectionLabel(text: String) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 22.dp, bottom = 8.dp))
}

@Composable
private fun UsageCard(session: Limit?, week: Limit?) {
    Card(
        Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = cardShape(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
    ) {
        Column(Modifier.padding(18.dp)) {
            Text("Claude", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(10.dp))
            UsageBar("5 hours", session, Palette.teal)
            Spacer(Modifier.height(14.dp))
            UsageBar("Week", week, MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun UsageBar(label: String, limit: Limit?, color: Color) {
    Row {
        Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Text(limit?.let { "${it.percent}%" } ?: "–", style = MaterialTheme.typography.bodyMedium)
    }
    Spacer(Modifier.height(6.dp))
    LinearProgressIndicator(
        progress = { (limit?.percent ?: 0) / 100f },
        modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape),
        color = color, trackColor = MaterialTheme.colorScheme.surfaceContainerHighest, drawStopIndicator = {},
        gapSize = 0.dp,
    )
    limit?.resetsAt?.let {
        Text("resets ${resetIn(it)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp))
    }
}

fun resetIn(ms: Long): String {
    val s = (ms - System.currentTimeMillis()) / 1000
    return when {
        s <= 0 -> "now"
        s < 3600 -> "in ${s / 60} min"
        s < 86400 -> "in ${s / 3600} h ${(s % 3600) / 60} min"
        else -> "in ${s / 86400} d ${(s % 86400) / 3600} h"
    }
}

private fun weekRange(w: Week): String {
    val months = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    fun d(iso: String) = iso.split("-").let { if (it.size == 3) "${months[it[1].toInt() - 1]} ${it[2].toInt()}" else iso }
    val a = d(w.from)
    val b = d(w.to)
    return if (a.substringBefore(' ') == b.substringBefore(' ')) "$a–${b.substringAfter(' ')}" else "$a – $b"
}

@Composable
private fun WeekCard(w: Week) {
    Card(
        Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = cardShape(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
    ) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 12.dp)) {
            WeekRow("Time with Claude", "${w.seconds / 3600} h ${(w.seconds % 3600) / 60} min")
            WeekRow("Sessions", "${w.sessions}")
            WeekRow("Files changed", "${w.filesChanged}")
            WeekRow("Lines", "+%,d / −%,d".format(w.added, w.removed))
            WeekRow("Commands run", "${w.commands}")
            WeekRow("Permissions", "${w.allowed} allowed, ${w.denied} denied")
            w.mostUsedModel?.let { WeekRow("Most used", it) }
        }
    }
}

@Composable
private fun WeekRow(label: String, value: String) {
    Row(Modifier.padding(vertical = 4.dp)) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(12.dp))
        Text(value, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold,
            textAlign = androidx.compose.ui.text.style.TextAlign.End, modifier = Modifier.widthIn(max = 190.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DiffSheet(s: Session, e: Edit, onDismiss: () -> Unit) {
    var lines by remember { mutableStateOf<List<String>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(s.sid, e.file) {
        Repo.diff(s.sid, e.file).onSuccess { lines = it }.onFailure { error = it.message ?: "Couldn't load the change." }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp)) {
            Text(e.name, style = MaterialTheme.typography.titleMedium)
            Text("${s.name} · +${e.added} −${e.removed}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(12.dp))
            Box(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFF0D0F17))
                    .horizontalScroll(rememberScrollState()).padding(10.dp)
            ) {
                when {
                    error != null -> Text(error!!, color = Color(0xFFFF8A80))
                    lines == null -> Text("Loading…", color = Color(0xFFB8BCCC))
                    else -> Text(diffText(lines!!), fontFamily = FontFamily.Monospace, fontSize = 12.sp, lineHeight = 16.sp)
                }
            }
        }
    }
}

private fun diffText(lines: List<String>): AnnotatedString = buildAnnotatedString {
    lines.take(600).forEachIndexed { i, l ->
        val c = when {
            l.startsWith("@@") -> Color(0xFF8A93B8)
            l.startsWith("+") -> Color(0xFF7EE08A)
            l.startsWith("-") -> Color(0xFFFF8A80)
            else -> Color(0xFFB8BCCC)
        }
        withStyle(SpanStyle(color = c)) { append(l) }
        if (i < lines.lastIndex) append('\n')
    }
}
