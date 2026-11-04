package io.github.danebuechler.claudeisland

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import io.github.danebuechler.claudeisland.net.Secrets
import io.github.danebuechler.claudeisland.net.Snapshot
import io.github.danebuechler.claudeisland.net.describe
import io.github.danebuechler.claudeisland.net.questions
import io.github.danebuechler.claudeisland.net.tooLongToReview
import io.github.danebuechler.claudeisland.widget.IslandWidget
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        Repo.init(this)
        Notify.channels(this)
        Repo.onSnapshot { pc, before, now -> Notify.update(this, pc, before, now) }
        // Robot colours and the like show in the widgets too.
        runCatching { IslandWidget.refreshAll(this) } // e.g. after an update
        kotlinx.coroutines.MainScope().launch {
            Prefs.settings.drop(1).collect { runCatching { IslandWidget.refreshAll(this@App) } }
        }
    }

    companion object {
        @Volatile var visible = false // the app is on screen: no need to notify
    }
}

object Notify {
    const val CH_ASK = "ask"
    const val CH_DONE = "done"
    const val CH_LIVE = "live"
    private const val DONE_BASE = 50000

    fun channels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_ASK, "Claude needs you", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Permission requests and Claude's questions"
        })
        nm.createNotificationChannel(NotificationChannel(CH_DONE, "Claude finished", NotificationManager.IMPORTANCE_DEFAULT))
        nm.createNotificationChannel(NotificationChannel(CH_LIVE, "Connection", NotificationManager.IMPORTANCE_MIN).apply {
            description = "Shown while Claude Island stays connected in the background"
            setShowBadge(false)
        })
    }

    private fun idFor(requestId: String) = requestId.hashCode() and 0x3fffffff

    /** Opens the app on [page], switched to the computer in [slot] if given. */
    fun openApp(context: Context, page: String = "home", slot: String? = null): PendingIntent = PendingIntent.getActivity(
        context, (page + slot).hashCode(),
        Intent(context, MainActivity::class.java)
            .setData(Uri.parse("claudeisland://open/$page" + if (slot != null) "?pc=${Uri.encode(slot)}" else ""))
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun action(context: Context, slot: String, id: String, choice: String): PendingIntent = PendingIntent.getBroadcast(
        context, (id + choice).hashCode(),
        Intent(context, ActionReceiver::class.java).putExtra("id", id).putExtra("choice", choice).putExtra("pc", slot),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    fun update(context: Context, pc: Secrets.Pairing, before: Snapshot?, now: Snapshot) {
        val nm = NotificationManagerCompat.from(context)
        if (!nm.areNotificationsEnabled()) return
        val s = Prefs.settings.value
        // With several computers, say which one is asking; the app already
        // shows the one in use, so only that one's are skipped while it's open.
        val many = Repo.state.value.computers.size > 1
        val from = if (many) " · ${pc.host}" else ""
        val onScreen = App.visible && Repo.state.value.pairing?.slot == pc.slot
        val old = before?.approvals?.map { it.id }?.toSet() ?: emptySet()
        val current = now.approvals.map { it.id }.toSet()
        // Answered (here, on the computer or in the terminal): take it away.
        for (id in old - current) nm.cancel(idFor(id))
        if (before == null) return // just connected: don't replay what was already there

        for (a in now.approvals) {
            if (a.id in old || onScreen) continue
            val n = NotificationCompat.Builder(context, CH_ASK)
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(0xFFD97757.toInt())
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(openApp(context, slot = pc.slot))
            if (many) n.setSubText(pc.host)
            if (a.isQuestion) {
                if (!s.notifyQuestions) continue
                val q = a.questions()
                n.setContentTitle((if (q.size > 1) "Claude has ${q.size} questions" else "Claude has a question") + from)
                    .setContentText(q.firstOrNull()?.question ?: "")
                    .setStyle(NotificationCompat.BigTextStyle().bigText(q.joinToString("\n") { "• ${it.question}" }))
            } else {
                if (!s.notifyApprovals) continue
                val (title, detail) = a.describe()
                n.setContentTitle(title + if (a.project.isNotEmpty()) " · ${a.project}" else "")
                    .setContentText(detail.lineSequence().first())
                    .setStyle(NotificationCompat.BigTextStyle().bigText(detail.take(600)))
                    .addAction(0, "Deny", action(context, pc.slot, a.id, "deny"))
                // Approving needs the full text in view: long requests open the app.
                if (!tooLongToReview(detail)) n.addAction(0, "Allow", action(context, pc.slot, a.id, "allow"))
            }
            try {
                nm.notify(idFor(a.id), n.build())
            } catch (e: SecurityException) {
                return // notifications not allowed
            }
        }

        if (s.notifyDone && !onScreen) {
            for (sess in now.sessions) {
                val prev = before.sessions.firstOrNull { it.sid == sess.sid } ?: continue
                if (prev.state == "working" && sess.state == "done") {
                    val n = NotificationCompat.Builder(context, CH_DONE)
                        .setSmallIcon(R.drawable.ic_notify)
                        .setColor(0xFFD97757.toInt())
                        .setContentTitle("Claude finished · ${sess.name}$from")
                        .setContentText(sess.prompt.ifEmpty { "Ready for you" })
                        .setAutoCancel(true)
                        .setContentIntent(openApp(context, slot = pc.slot))
                    try { nm.notify(DONE_BASE + (sess.sid.hashCode() and 0xffff), n.build()) } catch (e: SecurityException) { return }
                }
            }
        }
    }

    fun cancel(context: Context, requestId: String) = NotificationManagerCompat.from(context).cancel(idFor(requestId))
}
