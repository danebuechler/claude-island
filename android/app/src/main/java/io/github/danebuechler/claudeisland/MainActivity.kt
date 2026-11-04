package io.github.danebuechler.claudeisland

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.danebuechler.claudeisland.ui.ChatScreen
import io.github.danebuechler.claudeisland.ui.HomeScreen
import io.github.danebuechler.claudeisland.ui.IslandTheme
import io.github.danebuechler.claudeisland.ui.PairScreen
import io.github.danebuechler.claudeisland.ui.SettingsScreen
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private var tab by mutableStateOf("home")
    private var pendingPair by mutableStateOf<Uri?>(null)

    private val askNotify = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        Prefs.load(this)
        if (savedInstanceState == null) tab = Prefs.settings.value.startTab
        handle(intent)
        setContent {
            val settings by Prefs.settings.collectAsStateWithLifecycle()
            val ui by Repo.state.collectAsStateWithLifecycle()
            val scope = rememberCoroutineScope()
            var pairError by rememberSaveable { mutableStateOf<String?>(null) }
            var pairing by rememberSaveable { mutableStateOf(false) }

            fun pair(link: Uri) {
                val url = link.getQueryParameter("url")
                val secret = link.getQueryParameter("secret")
                if (url == null || secret == null) {
                    pairError = "That isn't a Claude Island pairing link."
                    return
                }
                pairing = true
                pairError = null
                scope.launch {
                    Repo.pair(url, secret)
                        .onSuccess {
                            tab = "home"
                            askForNotifications()
                            LiveService.start(this@MainActivity)
                        }
                        .onFailure { pairError = it.message ?: "Pairing didn't work. Make a new code and try again." }
                    pairing = false
                }
            }

            IslandTheme(settings) {
                if (ui.pairing == null) {
                    Scaffold { pad ->
                        PairScreen(pairError, pairing, { pair(Uri.parse(it)) }, Modifier.padding(pad))
                    }
                } else {
                    Scaffold(
                        bottomBar = {
                            NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainerLow) {
                                val waiting = ui.snap?.approvals?.size ?: 0
                                NavigationBarItem(tab == "home", { tab = "home" }, {
                                    BadgedBox(badge = { if (waiting > 0) Badge { Text("$waiting") } }) { Icon(Icons.Filled.Home, null) }
                                }, label = { Text("Home") })
                                NavigationBarItem(tab == "chat", { tab = "chat" }, { Icon(Icons.Filled.Email, null) }, label = { Text("Chat") })
                                NavigationBarItem(tab == "settings", { tab = "settings" }, { Icon(Icons.Filled.Settings, null) }, label = { Text("Settings") })
                            }
                        },
                    ) { pad ->
                        // The bottom bar's space counts towards the keyboard's, so the
                        // chat box sits right on the keyboard rather than a bar higher.
                        val m = Modifier.padding(pad).consumeWindowInsets(pad).fillMaxSize()
                        when (tab) {
                            "chat" -> ChatScreen(ui, settings, m)
                            "settings" -> SettingsScreen(ui, settings, m)
                            else -> HomeScreen(ui, settings, m)
                        }
                    }
                }

                // Pairing from a scanned QR code: confirm first.
                pendingPair?.let { link ->
                    AlertDialog(
                        onDismissRequest = { pendingPair = null },
                        title = { Text("Pair with ${link.getQueryParameter("host") ?: "this computer"}?") },
                        text = {
                            Text(
                                when {
                                    ui.computers.any { it.host == link.getQueryParameter("host") } ->
                                        "This renews the pairing with ${link.getQueryParameter("host")}."
                                    ui.computers.isNotEmpty() ->
                                        "It's added to your computers; switch between them from the menu at the top of Home."
                                    else -> "The phone will see its Claude Code sessions and can answer its permission requests."
                                }
                            )
                        },
                        confirmButton = { TextButton(onClick = { pendingPair = null; pair(link) }) { Text("Pair") } },
                        dismissButton = { TextButton(onClick = { pendingPair = null }) { Text("Cancel") } },
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "claudeisland") return
        when (data.host) {
            "pair" -> pendingPair = data
            "open" -> {
                // From a notification about another computer: switch to it first.
                data.getQueryParameter("pc")?.let { Repo.switchTo(it) }
                tab = data.lastPathSegment?.takeIf { it in setOf("home", "chat", "settings") } ?: "home"
            }
        }
    }

    private fun askForNotifications() {
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askNotify.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    override fun onStart() {
        super.onStart()
        App.visible = true
        Repo.hold("app")
        LiveService.start(this)
    }

    override fun onStop() {
        App.visible = false
        Repo.release("app")
        super.onStop()
    }
}
