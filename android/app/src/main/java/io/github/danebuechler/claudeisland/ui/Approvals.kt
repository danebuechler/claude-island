package io.github.danebuechler.claudeisland.ui

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.danebuechler.claudeisland.Repo
import io.github.danebuechler.claudeisland.net.Approval
import io.github.danebuechler.claudeisland.net.alwaysText
import io.github.danebuechler.claudeisland.net.describe
import io.github.danebuechler.claudeisland.net.questions
import io.github.danebuechler.claudeisland.net.tooLongToReview
import kotlinx.coroutines.launch

@Composable
fun ApprovalCard(a: Approval, modifier: Modifier = Modifier) {
    val (title, detail) = remember(a.id) { a.describe() }
    val tooLong = remember(detail) { tooLongToReview(detail) }
    val always = remember(a.id) { a.alwaysText() }
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    fun send(choice: String) {
        busy = true
        scope.launch {
            Repo.answer(a.id, choice).onFailure { error = it.message ?: "Couldn't send that." }
            busy = false
        }
    }
    Card(
        modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = Palette.amber.copy(alpha = 0.10f)),
        border = BorderStroke(1.5.dp, Palette.amber.copy(alpha = 0.55f)),
    ) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(9.dp).clip(RoundedCornerShape(2.dp)).background(Palette.amber))
                Spacer(Modifier.width(8.dp))
                Text(title, style = MaterialTheme.typography.titleSmall)
            }
            if (a.project.isNotEmpty()) {
                Text("From Claude Code in ${a.project}", style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
            }
            Box(
                Modifier.padding(top = 10.dp).fillMaxWidth().heightIn(max = 260.dp).clip(RoundedCornerShape(10.dp))
                    .background(Color(0x66000000)).verticalScroll(rememberScrollState()).padding(10.dp)
            ) {
                Text(
                    if (tooLong) detail.lines().take(30).joinToString("\n").take(1500) + "\n\n… more not shown. Too long to review here, so Allow is off."
                    else detail,
                    fontFamily = FontFamily.Monospace, fontSize = 13.sp, color = Color(0xFFECEDF3),
                )
            }
            if (always != null && !tooLong) {
                Text("Always: $always", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp))
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            Row(Modifier.fillMaxWidth().padding(top = 10.dp).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                if (a.origin == "session") TextButton(onClick = { send("terminal") }, enabled = !busy) { Text("In terminal") }
                FilledTonalButton(onClick = { send("deny") }, enabled = !busy) { Text("Deny") }
                if (!tooLong && always != null) FilledTonalButton(onClick = { send("always") }, enabled = !busy) { Text("Always") }
                if (!tooLong) Button(onClick = { send("allow") }, enabled = !busy) { Text("Allow") }
            }
        }
    }
}

@Composable
fun QuestionCard(a: Approval, modifier: Modifier = Modifier) {
    val questions = remember(a.id) { a.questions() }
    val picked = remember(a.id) { mutableStateMapOf<Int, List<String>>() }
    val other = remember(a.id) { mutableStateMapOf<Int, String>() }
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun answers(): Map<String, String>? {
        val out = mutableMapOf<String, String>()
        questions.forEachIndexed { i, q ->
            val parts = q.options.map { it.first }.filter { it in (picked[i] ?: emptyList()) }.toMutableList()
            other[i]?.trim()?.takeIf { it.isNotEmpty() }?.let { parts.add(it) }
            if (parts.isEmpty()) return null
            out[q.question] = parts.joinToString(", ")
        }
        return out
    }

    Card(
        modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = Palette.lavender.copy(alpha = 0.10f)),
        border = BorderStroke(1.5.dp, Palette.lavender.copy(alpha = 0.6f)),
    ) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(9.dp).clip(RoundedCornerShape(2.dp)).background(Palette.lavender))
                Spacer(Modifier.width(8.dp))
                Text(if (questions.size > 1) "Claude has ${questions.size} questions" else "Claude has a question",
                    style = MaterialTheme.typography.titleSmall)
            }
            if (a.project.isNotEmpty()) {
                Text("From Claude Code in ${a.project}", style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
            }
            questions.forEachIndexed { i, q ->
                Spacer(Modifier.height(14.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (q.header.isNotEmpty()) {
                        Text(q.header, style = MaterialTheme.typography.labelSmall, color = Color(0xFF16141E),
                            modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(Palette.lavender).padding(horizontal = 6.dp, vertical = 1.dp))
                        Spacer(Modifier.width(8.dp))
                    }
                    Text(q.question, style = MaterialTheme.typography.bodyLarge)
                }
                if (q.multi) Text("Pick any", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                q.options.forEach { (label, desc) ->
                    val on = label in (picked[i] ?: emptyList())
                    Row(
                        Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(10.dp))
                            .background(if (on) Palette.lavender.copy(alpha = 0.22f) else MaterialTheme.colorScheme.surfaceContainerHigh)
                            .clickable {
                                val cur = picked[i] ?: emptyList()
                                picked[i] = if (q.multi) (if (on) cur - label else cur + label) else listOf(label)
                                if (!q.multi) other[i] = ""
                            }
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (q.multi) Checkbox(on, onCheckedChange = null, modifier = Modifier.padding(8.dp))
                        else RadioButton(on, onClick = null, modifier = Modifier.padding(8.dp))
                        Column {
                            Text(label, style = MaterialTheme.typography.bodyMedium)
                            if (desc.isNotEmpty() && desc != label) Text(desc, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                OutlinedTextField(
                    value = other[i] ?: "", onValueChange = {
                        other[i] = it
                        if (it.isNotBlank() && !q.multi) picked[i] = emptyList()
                    },
                    placeholder = { Text("Other answer…") }, singleLine = true,
                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                )
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            val ready = answers() != null
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                if (a.origin == "session") TextButton(onClick = {
                    busy = true; scope.launch { Repo.answer(a.id, "terminal").onFailure { error = it.message }; busy = false }
                }, enabled = !busy) { Text("Reply in terminal") }
                FilledTonalButton(onClick = {
                    busy = true; scope.launch { Repo.answer(a.id, "skip").onFailure { error = it.message }; busy = false }
                }, enabled = !busy) { Text("Skip") }
                Button(
                    onClick = {
                        val ans = answers() ?: return@Button
                        busy = true
                        scope.launch { Repo.answerQuestions(a.id, ans).onFailure { error = it.message }; busy = false }
                    },
                    enabled = ready && !busy,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF9674CD)),
                ) { Text("Send") }
            }
        }
    }
}
