package io.github.danebuechler.claudeisland.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.danebuechler.claudeisland.Link
import io.github.danebuechler.claudeisland.Repo
import io.github.danebuechler.claudeisland.UiState

@Composable
fun linkColor(link: Link): Color = when (link) {
    Link.ONLINE -> Palette.teal
    Link.CONNECTING -> Palette.amber
    else -> MaterialTheme.colorScheme.error
}

fun linkText(link: Link) = when (link) {
    Link.ONLINE -> "Connected"
    Link.CONNECTING -> "Connecting…"
    Link.OFFLINE -> "Offline"
    Link.UNPAIRED -> "Not paired"
}

/**
 * The computer in use, as a button that drops down every paired computer:
 * pick one to switch the whole app (and the widgets) to it, or add another.
 */
@Composable
fun ComputerPicker(ui: UiState, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    Box(modifier) {
        Row(
            Modifier.clip(RoundedCornerShape(50)).clickable { open = true }.padding(start = 4.dp, end = 2.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(8.dp).clip(CircleShape).background(linkColor(ui.link)))
            Spacer(Modifier.width(8.dp))
            Column {
                Text(ui.pairing?.host ?: "No computer", style = MaterialTheme.typography.titleSmall)
                Text(linkText(ui.link), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Icon(Icons.Filled.ArrowDropDown, "Switch computer")
        }
        DropdownMenu(open, { open = false }) {
            ui.computers.forEach { c ->
                val current = c.slot == ui.pairing?.slot
                DropdownMenuItem(
                    text = { Text(c.host) },
                    leadingIcon = { if (current) Icon(Icons.Filled.Check, null) else Spacer(Modifier.size(24.dp)) },
                    onClick = { open = false; Repo.switchTo(c.slot) },
                )
            }
            if (ui.computers.isNotEmpty()) HorizontalDivider()
            DropdownMenuItem(
                text = { Text("Add a computer…") },
                leadingIcon = { Icon(Icons.Filled.Add, null) },
                onClick = { open = false; adding = true },
            )
        }
    }
    if (adding) AddComputerDialog { adding = false }
}

/** How to pair another computer: scan its code, or paste its link here. */
@Composable
fun AddComputerDialog(onDismiss: () -> Unit) {
    val context = LocalContext.current
    var link by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add a computer") },
        text = {
            Column {
                Text("On the other computer, open the Claude Island dropdown and choose Phone → Pair a phone. " +
                    "Scan its QR code with this phone's camera, or paste the link shown under the code:")
                OutlinedTextField(link, { link = it }, Modifier.fillMaxWidth().padding(top = 12.dp),
                    placeholder = { Text("claudeisland://pair?…") }, singleLine = true)
            }
        },
        confirmButton = {
            TextButton(
                enabled = link.trim().startsWith("claudeisland://pair"),
                onClick = {
                    onDismiss()
                    // The same path as a scanned code: the app asks before pairing.
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link.trim())).setPackage(context.packageName))
                },
            ) { Text("Pair") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
