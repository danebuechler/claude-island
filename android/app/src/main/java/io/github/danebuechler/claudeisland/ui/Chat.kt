package io.github.danebuechler.claudeisland.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Slider
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.ui.text.style.TextAlign
import kotlin.math.roundToInt
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import io.github.danebuechler.claudeisland.Link
import io.github.danebuechler.claudeisland.Prefs
import io.github.danebuechler.claudeisland.Repo
import io.github.danebuechler.claudeisland.Settings
import io.github.danebuechler.claudeisland.UiState
import io.github.danebuechler.claudeisland.net.PastChat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

val MODELS = listOf("haiku" to "Haiku", "sonnet" to "Sonnet", "opus" to "Opus") // quickest to smartest
val EFFORTS = listOf("low" to "Low", "medium" to "Medium", "high" to "High")

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ChatScreen(ui: UiState, settings: Settings, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var text by rememberSaveable { mutableStateOf("") }
    var fresh by rememberSaveable { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val list = rememberLazyListState()
    val island = LocalIsland.current
    var showList by rememberSaveable { mutableStateOf(false) }
    var tune by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ui.chat.size, showList) { if (ui.chat.isNotEmpty() && !showList) list.scrollToItem(ui.chat.size) }
    val newChat = { scope.launch { Repo.clearChat() }; fresh = true }

    if (showList) {
        ChatList(
            host = ui.pairing?.host ?: "your computer",
            busy = ui.chatRunning,
            onClose = { showList = false },
            onNew = { newChat(); showList = false },
            onOpen = { c ->
                scope.launch {
                    Repo.openChat(c.id)
                        .onSuccess { fresh = false; error = null; showList = false }
                        .onFailure { error = it.message; showList = false }
                }
            },
            modifier = modifier,
        )
        return
    }

    Column(modifier.fillMaxSize().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 4.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Chat", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
            IconButton(onClick = { showList = true }) { Icon(Icons.AutoMirrored.Filled.List, "All chats") }
            TextButton(onClick = { newChat() }, enabled = !ui.chatRunning) {
                Icon(Icons.Filled.Add, null, Modifier.size(18.dp)); Spacer(Modifier.size(4.dp)); Text("New")
            }
        }
        // While typing, the keyboard needs the room: the title and the
        // model/effort controls step aside so the messages and your text show.
        val typing = WindowInsets.isImeVisible
        if (!typing) {
            // The open chat's full title, wrapped rather than cut short.
            Text(ui.chatTitle ?: "New chat", style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 2.dp))
            if (ui.chatCopy) {
                Text("Your phone's own copy of this chat: Claude remembers everything in it, but what you send here " +
                    "doesn't appear in the window it came from on ${ui.pairing?.host ?: "your computer"}.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 4.dp))
            }
            val model = MODELS.firstOrNull { it.first == settings.chatModel }?.second ?: settings.chatModel
            val effort = EFFORTS.firstOrNull { it.first == settings.chatEffort }?.second ?: settings.chatEffort
            Row(
                Modifier.fillMaxWidth().clickable { tune = !tune }.padding(horizontal = 20.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("$model · $effort effort", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.weight(1f))
                Icon(if (tune) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown, if (tune) "Hide" else "Change model and effort")
            }
            AnimatedVisibility(tune) {
                Column(Modifier.padding(horizontal = 20.dp)) {
                    Stepper("Model", MODELS, settings.chatModel) { k -> Prefs.update(context) { it.copy(chatModel = k) } }
                    Stepper("Effort", EFFORTS, settings.chatEffort) { k -> Prefs.update(context) { it.copy(chatEffort = k) } }
                }
            }
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (ui.chat.isEmpty()) {
                item {
                    Column(Modifier.fillMaxWidth().padding(top = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Row { Robot(island.mate, "idle", size = 56.dp); Robot(island.hero, "idle", size = 56.dp) }
                        Text("Ask Claude anything. It runs on ${ui.pairing?.host ?: "your computer"}.",
                            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 12.dp))
                    }
                }
            }
            items(ui.chat) { m ->
                val mine = m.role == "user"
                val r = island.corner
                val color = if (m.error) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
                if (mine) {
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                        SelectionContainer {
                            Text(m.text, style = MaterialTheme.typography.bodyMedium,
                                color = if (m.error) color else MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.widthIn(max = 320.dp).clip(RoundedCornerShape(r, r, 4.dp, r))
                                    .background(MaterialTheme.colorScheme.primaryContainer).padding(horizontal = 14.dp, vertical = 10.dp))
                        }
                    }
                } else {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                        if (island.chatRobots) {
                            Robot(island.hero, "idle", size = 30.dp, glow = false)
                            Spacer(Modifier.width(8.dp))
                        }
                        SelectionContainer(Modifier.weight(1f, fill = !island.bubbles)) {
                            Text(markdown(m.text), style = MaterialTheme.typography.bodyMedium, color = color,
                                modifier = if (island.bubbles) Modifier.clip(RoundedCornerShape(r, r, r, 4.dp))
                                    .background(MaterialTheme.colorScheme.surfaceContainer).padding(horizontal = 14.dp, vertical = 10.dp)
                                else Modifier.padding(top = 4.dp))
                        }
                    }
                }
            }
            if (ui.chatRunning) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Robot(island.hero, "working", size = 36.dp)
                        Text("thinking…", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp)) }
        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = text, onValueChange = { text = it }, modifier = Modifier.weight(1f).heightIn(min = 56.dp),
                placeholder = { Text("Ask Claude…") }, maxLines = 5, shape = RoundedCornerShape(22.dp),
                enabled = ui.link == Link.ONLINE,
            )
            Spacer(Modifier.size(8.dp))
            if (ui.chatRunning) {
                FilledIconButton(onClick = { scope.launch { Repo.stopChat() } }) { Icon(Icons.Filled.Close, "Stop") }
            } else {
                FilledIconButton(
                    onClick = {
                        val q = text.trim()
                        if (q.isEmpty()) return@FilledIconButton
                        text = ""
                        error = null
                        scope.launch {
                            Repo.sendChat(q, fresh).onFailure { error = it.message }.onSuccess { fresh = false }
                        }
                    },
                    enabled = text.isNotBlank() && ui.link == Link.ONLINE,
                ) { Icon(Icons.AutoMirrored.Filled.Send, "Send") }
            }
        }
    }
}

/** A slider that snaps to each option, with the options named under it. */
@Composable
private fun Stepper(label: String, options: List<Pair<String, String>>, selected: String, onPick: (String) -> Unit) {
    val at = options.indexOfFirst { it.first == selected }.coerceAtLeast(0)
    var v by remember(selected) { mutableFloatStateOf(at.toFloat()) }
    val shown = options[v.roundToInt().coerceIn(0, options.lastIndex)]
    Row(Modifier.fillMaxWidth().padding(top = 4.dp)) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Text(shown.second, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
    }
    Slider(
        value = v, onValueChange = { v = it },
        onValueChangeFinished = { onPick(options[v.roundToInt().coerceIn(0, options.lastIndex)].first) },
        valueRange = 0f..options.lastIndex.toFloat(), steps = options.size - 2,
    )
    Row(Modifier.fillMaxWidth()) {
        options.forEachIndexed { i, (_, name) ->
            Text(name, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = when (i) { 0 -> TextAlign.Start; options.lastIndex -> TextAlign.End; else -> TextAlign.Center },
                modifier = Modifier.weight(1f))
        }
    }
}

/** Every Claude Code chat on the laptop, newest first, searchable; tap one to carry on with it. */
@Composable
private fun ChatList(
    host: String, busy: Boolean, onClose: () -> Unit, onNew: () -> Unit, onOpen: (PastChat) -> Unit,
    modifier: Modifier = Modifier,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var chats by remember { mutableStateOf<List<PastChat>?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var opening by remember { mutableStateOf<String?>(null) }
    BackHandler(onBack = onClose)
    LaunchedEffect(query) {
        if (query.isNotEmpty()) delay(300) // wait for typing to pause
        // Keep trying while the laptop can't answer (asleep, or reconnecting).
        while (true) {
            val r = Repo.chats(query).onSuccess { chats = it; problem = null }.onFailure { problem = it.message }
            if (r.isSuccess) break
            delay(5000)
        }
    }
    Column(modifier.fillMaxSize().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
            Column(Modifier.weight(1f)) {
                Text("Chats", style = MaterialTheme.typography.headlineSmall)
                Text("on $host" + (chats?.let { " · ${it.size}" } ?: ""), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextButton(onClick = onNew, enabled = !busy) {
                Icon(Icons.Filled.Add, null, Modifier.size(18.dp)); Spacer(Modifier.size(4.dp)); Text("New")
            }
        }
        OutlinedTextField(
            value = query, onValueChange = { query = it }, singleLine = true,
            leadingIcon = { Icon(Icons.Filled.Search, null) }, placeholder = { Text("Search chats") },
            shape = RoundedCornerShape(22.dp), modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        if (busy) {
            Text("Claude is still answering. Switch chats when it's done.", style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        }
        val note = when {
            problem != null -> problem
            chats == null -> "Loading chats…"
            chats!!.isEmpty() -> if (query.isEmpty()) "No chats yet." else "No chats match \"$query\"."
            else -> null
        }
        note?.let {
            Text(it, color = if (problem != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(16.dp))
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(vertical = 8.dp)) {
            items(chats.orEmpty(), key = { it.id }) { c ->
                ListItem(
                    headlineContent = { Text(c.title) },
                    supportingContent = {
                        Text(listOf(c.place, ago(c.updated)).filter { it.isNotEmpty() }.joinToString(" · ") +
                            if (opening == c.id) " · opening…" else "")
                    },
                    trailingContent = if (c.active) {
                        { Text("open now", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.tertiary) }
                    } else null,
                    colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.clickable(enabled = !busy && opening == null) { opening = c.id; onOpen(c) },
                )
            }
        }
    }
}

/** "just now", "12 min ago", "3 h ago", "yesterday", "Oct 26". */
private fun ago(epoch: Long): String {
    val s = System.currentTimeMillis() / 1000 - epoch
    return when {
        epoch <= 0 -> ""
        s < 60 -> "just now"
        s < 3600 -> "${s / 60} min ago"
        s < 86400 -> "${s / 3600} h ago"
        s < 2 * 86400 -> "yesterday"
        else -> SimpleDateFormat("MMM d", Locale.getDefault()).format(Date(epoch * 1000))
    }
}

/** Light Markdown: **bold**, `code`, # headings and code fences. */
fun markdown(text: String): AnnotatedString = buildAnnotatedString {
    var inFence = false
    text.lines().forEachIndexed { i, raw ->
        if (i > 0) append('\n')
        if (raw.trimStart().startsWith("```")) { inFence = !inFence; return@forEachIndexed }
        if (inFence) { withStyle(SpanStyle(fontFamily = FontFamily.Monospace)) { append(raw) }; return@forEachIndexed }
        val heading = Regex("^#{1,6}\\s+").find(raw)
        val line = if (heading != null) raw.substring(heading.range.last + 1) else raw
        val start = length
        var j = 0
        while (j < line.length) {
            when {
                line.startsWith("**", j) && line.indexOf("**", j + 2) > 0 -> {
                    val end = line.indexOf("**", j + 2)
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(line.substring(j + 2, end)) }
                    j = end + 2
                }
                line[j] == '`' && line.indexOf('`', j + 1) > 0 -> {
                    val end = line.indexOf('`', j + 1)
                    withStyle(SpanStyle(fontFamily = FontFamily.Monospace)) { append(line.substring(j + 1, end)) }
                    j = end + 1
                }
                else -> { append(line[j]); j++ }
            }
        }
        if (heading != null) addStyle(SpanStyle(fontWeight = FontWeight.Bold), start, length)
    }
}

fun copy(context: Context, text: String) {
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Claude", text))
}
