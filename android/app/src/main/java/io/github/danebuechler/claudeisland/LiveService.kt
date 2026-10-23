package io.github.danebuechler.claudeisland

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import android.content.IntentFilter
import io.github.danebuechler.claudeisland.widget.IslandWidget
import io.github.danebuechler.claudeisland.widget.Weather
import kotlinx.coroutines.runBlocking

/**
 * Keeps the connection to the laptop open while the app is in the
 * background, so permission requests and questions arrive as
 * notifications right away. Off in Settings → "Stay connected".
 */
class LiveService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var watching = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val host = Repo.state.value.pairing?.host
        if (host == null || !Prefs.settings.value.keepConnected) {
            stopSelf()
            return START_NOT_STICKY
        }
        val n = NotificationCompat.Builder(this, Notify.CH_LIVE)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle("Connected to $host")
            .setContentText("Claude's requests will show up here")
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(Notify.openApp(this))
            .build()
        ServiceCompat.startForeground(this, 1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        Repo.hold("service")
        if (watching) return START_STICKY
        watching = true
        scope.launch {
            // Stop when unpaired or when the setting is turned off.
            Prefs.settings.collect { if (!it.keepConnected) stopSelf() }
        }
        scope.launch {
            Repo.state.collect { if (it.pairing == null) stopSelf() }
        }
        // Island Glass: battery as it changes, temperature every 30 minutes.
        registerReceiver(battery, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        scope.launch {
            while (isActive) {
                val changed = withContext(Dispatchers.IO) { Weather.refresh(this@LiveService) }
                if (changed) IslandWidget.refreshGlass(this@LiveService)
                delay(5 * 60 * 1000L) // refresh() itself waits 30 minutes between fetches
            }
        }
        return START_STICKY
    }

    private var lastBattery = -1
    private val battery = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val level = Weather.battery(context) ?: return
            if (level != lastBattery) {
                lastBattery = level
                IslandWidget.refreshGlass(context)
            }
        }
    }

    override fun onDestroy() {
        if (watching) runCatching { unregisterReceiver(battery) }
        Repo.release("service")
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        fun start(context: Context) {
            if (Repo.state.value.pairing == null || !Prefs.settings.value.keepConnected) return
            runCatching { context.startForegroundService(Intent(context, LiveService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, LiveService::class.java))
        }
    }
}

/** Allow / Deny straight from a notification. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val choice = intent.getStringExtra("choice")?.takeIf { it == "allow" || it == "deny" } ?: return
        Notify.cancel(context, id)
        val pending = goAsync()
        Thread {
            try {
                runBlocking { Repo.answer(id, choice) }
            } finally {
                pending.finish()
            }
        }.start()
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) LiveService.start(context)
    }
}
