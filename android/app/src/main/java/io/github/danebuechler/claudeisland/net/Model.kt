package io.github.danebuechler.claudeisland.net

import org.json.JSONArray
import org.json.JSONObject

data class Edit(val file: String, val added: Int, val removed: Int) {
    val name: String get() = file.substringAfterLast('/')
}

data class Session(
    val sid: String,
    val state: String,
    val time: Long,
    val name: String,
    val folder: String,
    val prompt: String,
    val steps: List<String>,
    val stepCount: Int,
    val edits: List<Edit>,
)

data class Approval(
    val id: String,
    val origin: String,
    val tool: String,
    val input: JSONObject,
    val project: String,
    val suggestions: JSONArray,
) {
    val isQuestion: Boolean get() = tool == "AskUserQuestion"
}

data class Limit(val percent: Int, val resetsAt: Long?)
data class Usage(val session: Limit?, val week: Limit?)

data class Snapshot(
    val version: Long,
    val host: String,
    val status: String,
    val sessions: List<Session>,
    val approvals: List<Approval>,
    val usage: Usage?,
    val chatRunning: Boolean,
)

data class Week(
    val from: String,
    val to: String,
    val seconds: Long,
    val sessions: Int,
    val filesChanged: Int,
    val added: Int,
    val removed: Int,
    val commands: Int,
    val allowed: Int,
    val denied: Int,
    val mostUsedModel: String?,
)

data class ChatMessage(val role: String, val text: String, val error: Boolean, val time: Long)

data class Question(val question: String, val header: String, val multi: Boolean, val options: List<Pair<String, String>>)

private fun JSONArray.strings(): List<String> = (0 until length()).map { optString(it) }
private inline fun <T> JSONArray?.map(f: (JSONObject) -> T): List<T> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it)?.let(f) }

private fun JSONObject.str(k: String) = if (isNull(k)) "" else optString(k)

fun parseSnapshot(o: JSONObject) = Snapshot(
    version = o.optLong("version"),
    host = o.str("host"),
    status = o.str("status"),
    sessions = o.optJSONArray("sessions").map { s ->
        Session(
            sid = s.str("sid"), state = s.str("state"), time = s.optLong("time"), name = s.str("name"),
            folder = s.str("folder"), prompt = s.str("prompt"),
            steps = s.optJSONArray("steps")?.strings() ?: emptyList(), stepCount = s.optInt("stepCount"),
            edits = s.optJSONArray("edits").map { e -> Edit(e.str("file"), e.optInt("added"), e.optInt("removed")) },
        )
    },
    approvals = o.optJSONArray("approvals").map { a ->
        Approval(
            id = a.str("id"), origin = a.str("origin"), tool = a.str("tool"),
            input = a.optJSONObject("input") ?: JSONObject(), project = a.str("project"),
            suggestions = a.optJSONArray("suggestions") ?: JSONArray(),
        )
    },
    usage = o.optJSONObject("usage")?.let { u ->
        fun lim(k: String) = u.optJSONObject(k)?.let {
            Limit(it.optInt("percent"), if (it.isNull("resetsAt")) null else it.optLong("resetsAt"))
        }
        Usage(lim("session"), lim("week"))
    },
    chatRunning = o.optBoolean("chatRunning"),
)

fun parseWeek(o: JSONObject) = Week(
    from = o.str("from"), to = o.str("to"), seconds = o.optLong("seconds"), sessions = o.optInt("sessions"),
    filesChanged = o.optInt("filesChanged"), added = o.optInt("added"), removed = o.optInt("removed"),
    commands = o.optInt("commands"), allowed = o.optInt("allowed"), denied = o.optInt("denied"),
    mostUsedModel = if (o.isNull("mostUsedModel")) null else o.optString("mostUsedModel"),
)

data class ChatState(val messages: List<ChatMessage>, val running: Boolean, val title: String?, val copy: Boolean)

fun parseChat(o: JSONObject) = ChatState(
    o.optJSONArray("messages").map { m ->
        ChatMessage(m.str("role"), m.str("text"), m.optBoolean("error"), m.optLong("time"))
    },
    o.optBoolean("running"),
    o.str("title").ifEmpty { null },
    o.optBoolean("copy"),
)

/** One Claude Code chat on the laptop, for the chat list. */
data class PastChat(val id: String, val title: String, val place: String, val updated: Long, val active: Boolean, val turns: Int)

fun parseChats(o: JSONObject): List<PastChat> = o.optJSONArray("chats").map { c ->
    PastChat(c.str("id"), c.str("title"), c.str("place"), c.optLong("updated"), c.optBoolean("active"), c.optInt("turns"))
}

fun Approval.questions(): List<Question> = input.optJSONArray("questions").map { q ->
    Question(
        question = q.str("question"), header = q.str("header"), multi = q.optBoolean("multiSelect"),
        options = q.optJSONArray("options").map { Pair(it.str("label"), it.str("description")) },
    )
}.take(4)

/** Plain-English title and the full detail of a permission request (never cut silently). */
fun Approval.describe(): Pair<String, String> {
    val titles = mapOf(
        "Bash" to "Claude wants to run a command",
        "Edit" to "Claude wants to edit a file",
        "MultiEdit" to "Claude wants to edit a file",
        "Write" to "Claude wants to write a file",
        "NotebookEdit" to "Claude wants to edit a notebook",
        "Read" to "Claude wants to read a file",
        "WebFetch" to "Claude wants to open a web page",
        "WebSearch" to "Claude wants to search the web",
    )
    val main = listOf("command", "file_path", "notebook_path", "url", "query")
        .firstOrNull { input.has(it) }?.let { input.optString(it) } ?: input.toString(1)
    val sb = StringBuilder(main)
    for ((key, label) in listOf("content" to "content", "new_string" to "replace with", "new_source" to "new source")) {
        if (input.has(key)) sb.append("\n\n").append(label).append(":\n").append(input.optString(key))
    }
    input.optJSONArray("edits")?.let { sb.append("\n\n").append(it.length()).append(" edit(s):\n").append(it.toString(1)) }
    // Make runs of blank lines visible: they could push the dangerous part out of view.
    val detail = sb.toString().replace("\r", "").replace(Regex("\n(?:[ \t]*\n){2,}")) { m ->
        "\n⋮ ${m.value.count { it == '\n' } - 1} blank lines ⋮\n"
    }
    return Pair(titles[tool] ?: "Claude wants to use $tool", detail)
}

/** What Always would save, in plain words. */
fun Approval.alwaysText(): String? {
    if (suggestions.length() == 0) return null
    return (0 until suggestions.length()).mapNotNull { suggestions.optJSONObject(it) }.joinToString("; ") { s ->
        val where = when (s.optString("destination")) {
            "localSettings" -> "this project"
            "projectSettings" -> "this project (shared)"
            "userSettings" -> "all projects"
            else -> "this session"
        }
        when (s.optString("type")) {
            "addRules" -> {
                val rules = s.optJSONArray("rules").map { r ->
                    if (r.has("ruleContent")) "${r.optString("toolName")}(${r.optString("ruleContent")})" else r.optString("toolName")
                }
                "allow ${rules.joinToString(", ")} in $where"
            }
            "addDirectories" -> "allow access to ${s.optJSONArray("directories")?.strings()?.joinToString(", ")} in $where"
            "setMode" -> if (s.optString("mode") == "acceptEdits") "accept all edits in $where" else "switch to ${s.optString("mode")} mode"
            else -> "${s.optString("type")} in $where"
        }
    }
}

const val MAX_REVIEW_CHARS = 1500
const val MAX_REVIEW_LINES = 30
fun tooLongToReview(detail: String) = detail.length > MAX_REVIEW_CHARS || detail.count { it == '\n' } + 1 > MAX_REVIEW_LINES
