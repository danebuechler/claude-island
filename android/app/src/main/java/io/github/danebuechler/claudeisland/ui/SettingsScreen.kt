package io.github.danebuechler.claudeisland.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings as AndroidSettings
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.danebuechler.claudeisland.LiveService
import io.github.danebuechler.claudeisland.Prefs
import io.github.danebuechler.claudeisland.Repo
import io.github.danebuechler.claudeisland.Settings
import io.github.danebuechler.claudeisland.UiState
import io.github.danebuechler.claudeisland.widget.IslandWidget
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(ui: UiState, s: Settings, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var confirmUnpair by remember { mutableStateOf<io.github.danebuechler.claudeisland.net.Secrets.Pairing?>(null) }
    var adding by remember { mutableStateOf(false) }
    fun set(change: (Settings) -> Settings) = Prefs.update(context, change)
    fun refreshWidgets() = scope.launch(Dispatchers.Default) { runCatching { IslandWidget.refreshAll(context) } }

    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 32.dp)) {
        Text("Settings", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(start = 20.dp, top = 6.dp))

        Group("Computers") {
            ui.computers.forEachIndexed { i, c ->
                if (i > 0) HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.outlineVariant)
                val current = c.slot == ui.pairing?.slot
                Text(c.host, style = MaterialTheme.typography.titleMedium)
                Text(if (current) "In use · ${linkText(ui.link)}" else "Paired", style = MaterialTheme.typography.bodySmall,
                    color = if (current) linkColor(ui.link) else MaterialTheme.colorScheme.onSurfaceVariant)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                    if (!current) OutlinedButton(onClick = { Repo.switchTo(c.slot) }) { Text("Use this one") }
                    TextButton(onClick = { confirmUnpair = c }) { Text("Unpair") }
                }
            }
            Spacer(Modifier.height(6.dp))
            Button(onClick = { adding = true }) { Text("Add a computer") }
        }

        Group("Appearance") {
            Label("Theme")
            Choices(listOf("system" to "System", "light" to "Light", "dark" to "Dark"), s.themeMode) { k -> set { it.copy(themeMode = k) } }
            if (s.themeMode != "light") {
                Toggle("Pure black", "A black background in dark mode, easy on OLED screens", s.blackDark) { v -> set { it.copy(blackDark = v) } }
            }
            Toggle("Use my phone's colours", "Material You colours from your wallpaper", s.phoneColours) { v -> set { it.copy(phoneColours = v) } }
            if (!s.phoneColours) {
                Label("Accent colour · ${Palette.accents.getOrNull(s.accent)?.name ?: ""}")
                Swatches(Palette.accents.map { it.color }, s.accent) { i -> set { it.copy(accent = i) } }
            }
            Label("Text size")
            Choices(listOf(0.9f to "Small", 1f to "Default", 1.15f to "Large", 1.3f to "Largest"), s.textSize) { v -> set { it.copy(textSize = v) } }
            Label("Title font")
            Choices(listOf("classic" to "Classic", "modern" to "Modern", "typewriter" to "Typewriter"), s.font) { k -> set { it.copy(font = k) } }
            Label("Corners")
            Choices(listOf("round" to "Round", "soft" to "Soft", "square" to "Square"), s.corners) { k -> set { it.copy(corners = k) } }
        }

        Group("Robots and banner") {
            Label("His colour (the one who types) · ${Palette.robots.getOrNull(s.heroColour)?.name ?: ""}")
            Swatches(Palette.robots.map { it.color }, s.heroColour, robots = true) { i -> set { it.copy(heroColour = i) }; refreshWidgets() }
            Label("Her colour (the one who cooks) · ${Palette.robots.getOrNull(s.mateColour)?.name ?: ""}")
            Swatches(Palette.robots.map { it.color }, s.mateColour, robots = true) { i -> set { it.copy(mateColour = i) }; refreshWidgets() }
            Toggle("Meadow banner", "The sky, grass and robots at the top of Home", s.nightBanner) { v -> set { it.copy(nightBanner = v) } }
            if (s.nightBanner) {
                Label("Sky")
                Choices(listOf("auto" to "Follow theme", "night" to "Night", "day" to "Day"), s.sky) { k -> set { it.copy(sky = k) } }
            }
            Toggle("Holiday look", "Snow, Christmas lights and Santa hats in the app and widgets", s.holiday) { v -> set { it.copy(holiday = v) }; refreshWidgets() }
        }

        Group("Chat") {
            Label("Claude's replies")
            Choices(listOf("bubbles" to "In bubbles", "plain" to "Plain text"), s.bubbles) { k -> set { it.copy(bubbles = k) } }
            Toggle("Robot beside replies", null, s.chatRobots) { v -> set { it.copy(chatRobots = v) } }
            Label("Open the app on")
            Choices(listOf("home" to "Home", "chat" to "Chat"), s.startTab) { k -> set { it.copy(startTab = k) } }
        }

        Group("Home") {
            Toggle("Plan usage", "5-hour and weekly limits", s.showUsage) { v -> set { it.copy(showUsage = v) } }
            Toggle("Last week", "Time with Claude, files, lines, commands", s.showWeek) { v -> set { it.copy(showWeek = v) } }
        }

        Group("Widgets") {
            Label("Lock-screen widget background")
            Choices(listOf("dark" to "Dark", "glass" to "Glass", "clear" to "Clear"), s.lockStyle) { k -> set { it.copy(lockStyle = k) }; refreshWidgets() }
            Label("Usage rings")
            Choices(listOf("blue" to "Light blue", "accent" to "Accent", "white" to "White"), s.lockRing) { k -> set { it.copy(lockRing = k) }; refreshWidgets() }
            Text("The widgets update as Claude changes while Stay connected is on. Island Lock goes on the lock screen with Good Lock's LockStar.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp))
        }

        Group("Notifications") {
            Toggle("Stay connected", "So requests reach you when the app is closed (shows a quiet notification)", s.keepConnected) { v ->
                set { it.copy(keepConnected = v) }
                if (v) LiveService.start(context) else LiveService.stop(context)
            }
            Toggle("Permission requests", "With Allow and Deny right in the notification", s.notifyApprovals) { v -> set { it.copy(notifyApprovals = v) } }
            Toggle("Claude's questions", null, s.notifyQuestions) { v -> set { it.copy(notifyQuestions = v) } }
            Toggle("When Claude finishes", null, s.notifyDone) { v -> set { it.copy(notifyDone = v) } }
            val pm = context.getSystemService(PowerManager::class.java)
            if (!pm.isIgnoringBatteryOptimizations(context.packageName)) {
                Spacer(Modifier.height(6.dp))
                Text("Android may pause the connection to save battery.", style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                @SuppressLint("BatteryLife")
                val intent = Intent(AndroidSettings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
                TextButton(onClick = { runCatching { context.startActivity(intent) } }) { Text("Let it run in the background") }
            }
        }

        Group("About") {
            Text("Claude Island for Android 1.0", style = MaterialTheme.typography.bodyMedium)
            Text("Talks only to your own computer, through its Cloudflare tunnel. The pairing key is kept in this phone's secure hardware.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }

    confirmUnpair?.let { c ->
        AlertDialog(
            onDismissRequest = { confirmUnpair = null },
            title = { Text("Unpair ${c.host}?") },
            text = { Text("This phone stops seeing ${c.host} until you scan a new code from it.") },
            confirmButton = { TextButton(onClick = { confirmUnpair = null; scope.launch { Repo.unpair(c.slot) } }) { Text("Unpair") } },
            dismissButton = { TextButton(onClick = { confirmUnpair = null }) { Text("Cancel") } },
        )
    }
    if (adding) AddComputerDialog { adding = false }
}

@Composable
private fun Group(title: String, content: @Composable () -> Unit) {
    SectionLabel(title)
    Card(
        Modifier.padding(horizontal = 16.dp).fillMaxWidth(), shape = cardShape(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
    ) { Column(Modifier.padding(16.dp)) { content() } }
}

/** A row of choices that wraps onto more lines when the text is large, so no word is cut off. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun <T> Choices(options: List<Pair<T, String>>, selected: T, onPick: (T) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { (k, label) ->
            FilterChip(
                selected = selected == k, onClick = { onPick(k) }, label = { Text(label) },
                leadingIcon = if (selected == k) { { Icon(Icons.Filled.Check, null, Modifier.size(16.dp)) } } else null,
            )
        }
    }
}

@Composable
private fun Label(text: String) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(top = 12.dp, bottom = 8.dp))
}

@Composable
private fun Toggle(title: String, subtitle: String?, value: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { onChange(!value) }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            subtitle?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        Switch(value, onCheckedChange = onChange)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Swatches(colors: List<Color>, selected: Int, robots: Boolean = false, onPick: (Int) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        colors.forEachIndexed { i, c ->
            Box(
                Modifier.size(44.dp).clip(CircleShape)
                    .border(BorderStroke(if (i == selected) 3.dp else 1.dp, if (i == selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outline), CircleShape)
                    .clickable { onPick(i) },
                contentAlignment = Alignment.Center,
            ) {
                if (robots) Robot(c, "idle", size = 34.dp, glow = false)
                else {
                    Box(Modifier.size(32.dp).clip(CircleShape).background(c), contentAlignment = Alignment.Center) {
                        if (i == selected) Icon(Icons.Filled.Check, null, tint = Color.White, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }
}

/** Shown until the phone is paired. */
@Composable
fun PairScreen(error: String?, busy: Boolean, onPair: (String) -> Unit, modifier: Modifier = Modifier) {
    val island = LocalIsland.current
    var link by remember { mutableStateOf("") }
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        MeadowBanner(island.hero, island.mate, "idle", night = island.sky, height = 200.dp)
        Column(Modifier.padding(24.dp)) {
            Text("Claude Island", style = MaterialTheme.typography.headlineSmall)
            Text("Your robots, your Claude Code sessions and approvals, on your phone, from anywhere.",
                style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
            Spacer(Modifier.height(20.dp))
            Step(1, "On your computer, open the Claude Island dropdown and choose Phone → Pair a phone.")
            Step(2, "Scan the QR code with your phone's camera. It opens this app and pairs.")
            Step(3, "No camera? Copy the link shown under the code and paste it here.")
            OutlinedTextField(link, { link = it }, Modifier.fillMaxWidth().padding(top = 12.dp),
                placeholder = { Text("claudeisland://pair?…") }, singleLine = true)
            error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp)) }
            Button(onClick = { onPair(link.trim()) }, enabled = link.startsWith("claudeisland://pair") && !busy,
                modifier = Modifier.padding(top = 12.dp)) { Text(if (busy) "Pairing…" else "Pair") }
        }
    }
}

@Composable
private fun Step(n: Int, text: String) {
    Row(Modifier.padding(vertical = 6.dp)) {
        Box(Modifier.size(24.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
            Text("$n", color = MaterialTheme.colorScheme.onPrimary, style = MaterialTheme.typography.labelLarge)
        }
        Spacer(Modifier.width(12.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium)
    }
}
