package io.github.danebuechler.claudeisland

import android.content.Context
import android.os.Build
import io.github.danebuechler.claudeisland.net.Api
import io.github.danebuechler.claudeisland.net.ApiException
import io.github.danebuechler.claudeisland.net.ChatMessage
import io.github.danebuechler.claudeisland.net.Relay
import io.github.danebuechler.claudeisland.net.Secrets
import io.github.danebuechler.claudeisland.net.Snapshot
import io.github.danebuechler.claudeisland.net.Week
import io.github.danebuechler.claudeisland.widget.IslandWidget
import io.github.danebuechler.claudeisland.widget.WidgetData
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

enum class Link { UNPAIRED, CONNECTING, ONLINE, OFFLINE }

data class UiState(
    val link: Link = Link.UNPAIRED,
    val problem: String? = null,
    val pairing: Secrets.Pairing? = null,          // the computer in use
    val computers: List<Secrets.Pairing> = emptyList(), // every paired computer
    val snap: Snapshot? = null,
    val week: Week? = null,
    val chat: List<ChatMessage> = emptyList(),
    val chatRunning: Boolean = false,
    val chatTitle: String? = null,
    val chatCopy: Boolean = false, // a copy of a chat from a terminal or the Claude app
)

/**
 * The live connection to the laptop, shared by the app, the background
 * service and the widget. It runs only while something holds it (the app
 * on screen, or the background connection) and long-polls the bridge, so
 * changes arrive within a second without constant traffic.
 */
object Repo {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val flow = MutableStateFlow(UiState())
    val state: StateFlow<UiState> get() = flow
    private lateinit var app: Context
    private var job: Job? = null
    private val holders = mutableSetOf<String>()
    private val listeners = mutableListOf<(Secrets.Pairing, Snapshot?, Snapshot) -> Unit>()
    private val watchers = mutableMapOf<String, Job>() // the other computers, by slot
    private var weekAt = 0L

    fun init(context: Context) {
        if (this::app.isInitialized) return
        app = context.applicationContext
        Prefs.load(app)
        val p = Secrets.load(app)
        flow.value = UiState(link = if (p == null) Link.UNPAIRED else Link.CONNECTING, pairing = p, computers = Secrets.all(app))
    }

    /** Every snapshot from every paired computer (for notifications). */
    fun onSnapshot(listener: (Secrets.Pairing, Snapshot?, Snapshot) -> Unit) = synchronized(listeners) { listeners.add(listener) }

    private fun emit(p: Secrets.Pairing, before: Snapshot?, now: Snapshot) =
        synchronized(listeners) { listeners.toList() }.forEach { it(p, before, now) }

    @Synchronized fun hold(who: String) {
        holders.add(who)
        ensureRunning()
    }

    @Synchronized fun release(who: String) {
        holders.remove(who)
        if (holders.isEmpty()) {
            job?.cancel()
            job = null
        }
        syncWatchers()
    }

    @Synchronized private fun ensureRunning() {
        syncWatchers()
        if (job?.isActive == true || holders.isEmpty() || flow.value.pairing == null) return
        job = scope.launch { loop() }
    }

    /**
     * Besides the computer in use, keep a light watch on every other paired
     * computer (one long poll each), so their requests and questions come
     * through as notifications too.
     */
    @Synchronized private fun syncWatchers() {
        val want = if (holders.isEmpty()) emptyList()
        else Secrets.all(app).filter { it.slot != flow.value.pairing?.slot }
        val slots = want.map { it.slot }.toSet()
        watchers.keys.filter { it !in slots }.forEach { watchers.remove(it)?.cancel() }
        for (p in want) if (watchers[p.slot]?.isActive != true) watchers[p.slot] = scope.launch { watch(p) }
    }

    private suspend fun watch(start: Secrets.Pairing) {
        var p = start
        var before: Snapshot? = null // kept across reconnects, so nothing new is missed
        var backoff = 5000L
        while (scope.isActive) {
            try {
                val api = Api(p.url, p.token)
                var snap = api.state()
                emit(p, before, snap)
                before = snap
                backoff = 5000L
                while (true) {
                    val v = api.waitForChange(snap.version)
                    if (v != snap.version) {
                        snap = api.state()
                        emit(p, before, snap)
                        before = snap
                    }
                }
            } catch (e: ApiException) {
                if (e.code == 401) return // unpaired on that computer
                if (e.code in setOf(502, 503, 530)) followRelay(p)?.let { p = it; continue }
            } catch (e: IOException) {
                followRelay(p)?.let { p = it; continue }
            }
            delay(backoff)
            backoff = (backoff * 2).coerceAtMost(120000L)
        }
    }

    private suspend fun loop() {
        var backoff = 2000L
        while (scope.isActive) {
            val p = flow.value.pairing ?: return
            val api = Api(p.url, p.token)
            // After switching computers, an answer still on its way from the
            // old one is dropped: this loop just ends.
            fun stale() = flow.value.pairing?.slot != p.slot
            try {
                var snap = api.state()
                if (stale()) return
                publish(snap)
                backoff = 2000L
                ensureRelay(api, p)
                refreshChat(api)
                while (true) {
                    val v = api.waitForChange(snap.version)
                    if (stale()) return
                    if (v != snap.version) {
                        val before = snap
                        snap = api.state()
                        if (stale()) return
                        publish(snap)
                        if (before.chatRunning != snap.chatRunning) refreshChat(api)
                    }
                }
            } catch (e: ApiException) {
                if (stale()) return
                if (e.code == 401) {
                    flow.update { it.copy(link = Link.OFFLINE, problem = "This phone isn't paired any more. Pair it again from Claude Island on your computer.") }
                    delay(60000)
                } else {
                    android.util.Log.w("ClaudeIsland", "laptop answered HTTP ${e.code}: ${e.message}")
                    // Cloudflare answers 530 for a tunnel that's gone: look for the new address.
                    if (e.code in setOf(502, 503, 530) && followRelay(p) != null) continue
                    offline(e.message)
                    delay(backoff)
                }
            } catch (e: IOException) {
                if (stale()) return
                android.util.Log.w("ClaudeIsland", "can't reach the laptop: ${e.javaClass.simpleName}: ${e.message}")
                if (followRelay(p) != null) continue
                offline(null)
                delay(backoff)
                backoff = (backoff * 2).coerceAtMost(30000L)
            }
        }
    }

    private val relayCheckedAt = java.util.concurrent.ConcurrentHashMap<String, Long>()

    /**
     * A computer's tunnel restarted with a new address? Read it from this
     * phone's encrypted board for it. The updated pairing if the address
     * changed, else null.
     */
    private fun followRelay(p: Secrets.Pairing): Secrets.Pairing? {
        val topic = p.relayTopic ?: return null
        val key = p.relayKey ?: return null
        if (System.currentTimeMillis() - (relayCheckedAt[p.slot] ?: 0L) < 15000) return null
        relayCheckedAt[p.slot] = System.currentTimeMillis()
        val (url, t) = runCatching { Relay.latest(topic, key, p.addressTime) }.getOrNull() ?: return null
        val moved = url != p.url
        val updated = p.copy(url = url, addressTime = t)
        if (Secrets.all(app).none { it.slot == p.slot }) return null // unpaired meanwhile
        Secrets.save(app, updated)
        flow.update {
            if (it.pairing?.slot == p.slot) it.copy(pairing = updated, computers = Secrets.all(app), link = if (moved) Link.CONNECTING else it.link)
            else it.copy(computers = Secrets.all(app))
        }
        if (moved) relayCheckedAt.remove(p.slot)
        return if (moved) updated else null
    }

    /** Phones paired before address updates existed get their board now. */
    private fun ensureRelay(api: Api, p: Secrets.Pairing) {
        if (p.relayTopic != null && p.relayKey != null) return
        runCatching { api.relay() }.onSuccess { (topic, key) ->
            val updated = p.copy(relayTopic = topic, relayKey = key)
            Secrets.save(app, updated)
            flow.update { if (it.pairing?.slot == p.slot) it.copy(pairing = updated, computers = Secrets.all(app)) else it }
        }
    }

    private var widgetKey = ""

    /** Save what the widgets show and redraw them, only when it changed. */
    private fun updateWidgets() {
        val s = flow.value
        val data = if (s.pairing == null) WidgetData() else WidgetData.from(s.pairing.host, s.link == Link.ONLINE, s.snap)
        if (data.key() == widgetKey) return
        widgetKey = data.key()
        data.save(app)
        runCatching { IslandWidget.refreshAll(app) }
    }

    private fun offline(message: String?) {
        flow.update {
            it.copy(
                link = Link.OFFLINE,
                problem = message ?: "Can't reach ${it.pairing?.host ?: "your computer"}. It may be asleep or offline; this reconnects by itself.",
            )
        }
        updateWidgets()
    }

    private fun publish(snap: Snapshot) {
        val before = flow.value.snap
        flow.update { it.copy(link = Link.ONLINE, problem = null, snap = snap, chatRunning = snap.chatRunning) }
        flow.value.pairing?.let { emit(it, before, snap) }
        updateWidgets()
    }

    private fun refreshChat(api: Api) {
        runCatching { api.chat() }.onSuccess { c ->
            flow.update { it.copy(chat = c.messages, chatRunning = c.running, chatTitle = c.title, chatCopy = c.copy) }
        }
    }

    private fun api(): Api? = flow.value.pairing?.let { Api(it.url, it.token) }

    /** Runs a call to the laptop; returns an error message or null. */
    private suspend fun <T> run(block: (Api) -> T): Result<T> = withContext(Dispatchers.IO) {
        val a = api() ?: return@withContext Result.failure(IOException("Not paired"))
        runCatching { block(a) }
    }

    suspend fun answer(id: String, choice: String) = run { it.answer(id, choice) }

    /** Answer a request from a notification, on whichever computer it came from. */
    suspend fun answerOn(slot: String?, id: String, choice: String): Result<Boolean> = withContext(Dispatchers.IO) {
        val p = Secrets.all(app).firstOrNull { it.slot == slot } ?: flow.value.pairing
            ?: return@withContext Result.failure(IOException("Not paired"))
        runCatching { Api(p.url, p.token).answer(id, choice) }
    }
    suspend fun answerQuestions(id: String, answers: Map<String, String>) = run { it.answerQuestions(id, answers) }
    suspend fun diff(sid: String, file: String) = run { it.diff(sid, file) }

    suspend fun sendChat(text: String, fresh: Boolean): Result<Boolean> {
        val s = Prefs.settings.value
        flow.update { it.copy(chat = it.chat + ChatMessage("user", text, false, System.currentTimeMillis() / 1000), chatRunning = true) }
        return run { it.sendChat(text, s.chatModel, s.chatEffort, fresh) }
    }

    suspend fun stopChat() = run { it.stopChat() }
    suspend fun clearChat(): Result<Unit> {
        flow.update { it.copy(chat = emptyList(), chatTitle = null, chatCopy = false) }
        return run { it.clearChat() }
    }

    /** Every Claude Code chat on the laptop, newest first. */
    suspend fun chats(query: String = "") = run { it.chats(query) }

    /** Switch to an earlier chat and load where it left off. */
    suspend fun openChat(id: String): Result<Unit> = run { a ->
        a.openChat(id)
        refreshChat(a)
    }

    suspend fun loadWeek(force: Boolean = false) {
        if (!force && System.currentTimeMillis() - weekAt < 10 * 60 * 1000 && flow.value.week != null) return
        run { it.week() }.onSuccess { w ->
            weekAt = System.currentTimeMillis()
            flow.update { it.copy(week = w) }
        }
    }

    /** Pair with the laptop using the link from its QR code. */
    suspend fun pair(url: String, secret: String): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            require(url.startsWith("https://") || url.startsWith("http://127.0.0.1") || url.startsWith("http://10.0.2.2")) {
                "That pairing link isn't from Claude Island."
            }
            // A new tunnel address can take a few seconds to exist everywhere:
            // keep trying "host not found" and "tunnel not ready" for ~30 s.
            val name = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
            var attempt = 0
            var o: org.json.JSONObject
            while (true) {
                try {
                    o = Api.pair(url, secret, name)
                    break
                } catch (e: Exception) {
                    val settling = e is java.net.UnknownHostException || e is java.net.ConnectException ||
                        e is java.net.SocketTimeoutException || (e is ApiException && e.code in setOf(502, 503, 530))
                    if (!settling || ++attempt >= 10) {
                        if (e is java.net.UnknownHostException)
                            throw IOException("Couldn't find your computer's tunnel. Check the phone is online, then make a new code in Claude Island and scan it again.")
                        throw e
                    }
                    Thread.sleep(3000)
                }
            }
            val relay = o.optJSONObject("relay")
            val host = o.optString("host").ifEmpty { "your computer" }
            // Pairing a computer again replaces its old pairing; a new one is added.
            val slot = Secrets.all(app).firstOrNull { it.host == host }?.slot ?: Secrets.newSlot()
            val p = Secrets.Pairing(
                url, o.getString("token"), host,
                relayTopic = relay?.optString("topic"), relayKey = relay?.optString("key"),
                addressTime = System.currentTimeMillis(), slot = slot,
            )
            Secrets.save(app, p)
            use(p)
            p.host
        }
    }

    /** Make [p] the computer in use: the app, widgets and notifications follow it. */
    private fun use(p: Secrets.Pairing?) {
        synchronized(this) {
            job?.cancel()
            job = null
        }
        if (p != null) Secrets.setActive(app, p.slot)
        flow.value = UiState(link = if (p == null) Link.UNPAIRED else Link.CONNECTING, pairing = p, computers = Secrets.all(app))
        weekAt = 0
        relayCheckedAt.clear()
        updateWidgets()
        ensureRunning()
    }

    /** Switch to another paired computer. */
    fun switchTo(slot: String) {
        if (slot == flow.value.pairing?.slot) return
        Secrets.all(app).firstOrNull { it.slot == slot }?.let { use(it) }
    }

    /** Unpair one computer (the one in use if [slot] is null); the next one, if any, takes over. */
    suspend fun unpair(slot: String? = null) {
        val p = Secrets.all(app).firstOrNull { it.slot == (slot ?: flow.value.pairing?.slot) } ?: return
        withContext(Dispatchers.IO) { runCatching { Api(p.url, p.token).unpair() } }
        Secrets.remove(app, p.slot)
        if (p.slot == flow.value.pairing?.slot) use(Secrets.load(app))
        else flow.update { it.copy(computers = Secrets.all(app)) }
        syncWatchers()
    }
}
