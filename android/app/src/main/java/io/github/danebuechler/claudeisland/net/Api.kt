package io.github.danebuechler.claudeisland.net

import android.net.Uri
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class ApiException(val code: Int, message: String) : IOException(message)

/** The laptop's bridge (bridge/bridge.py). Blocking calls: use from Dispatchers.IO. */
class Api(private val base: String, private val token: String?) {

    private fun call(method: String, path: String, body: JSONObject? = null, timeoutMs: Int = 15000): JSONObject {
        val conn = URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 10000
            conn.readTimeout = timeoutMs
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", "application/json")
            token?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
            if (code !in 200..299) {
                throw ApiException(code, json.optString("error").ifEmpty {
                    if (code in 500..599) "Your computer isn't answering (HTTP $code)." else "HTTP $code"
                })
            }
            return json
        } finally {
            conn.disconnect()
        }
    }

    fun state() = parseSnapshot(call("GET", "/v1/state"))
    fun waitForChange(since: Long): Long = call("GET", "/v1/wait?since=$since", timeoutMs = 40000).optLong("version")
    fun week() = parseWeek(call("GET", "/v1/week", timeoutMs = 60000))
    fun chat() = parseChat(call("GET", "/v1/chat"))

    fun diff(sid: String, file: String): List<String> {
        val o = call("GET", "/v1/diff?sid=${Uri.encode(sid)}&file=${Uri.encode(file)}")
        val lines = o.optJSONArray("lines") ?: return emptyList()
        return (0 until lines.length()).map { lines.optString(it) }
    }

    fun answer(id: String, choice: String) =
        call("POST", "/v1/answer", JSONObject().put("id", id).put("choice", choice)).optBoolean("ok")

    fun answerQuestions(id: String, answers: Map<String, String>) =
        call("POST", "/v1/answer", JSONObject().put("id", id).put("answers", JSONObject(answers))).optBoolean("ok")

    fun sendChat(text: String, model: String, effort: String, fresh: Boolean) =
        call("POST", "/v1/chat", JSONObject().put("text", text).put("model", model).put("effort", effort).put("new", fresh)).optBoolean("ok")

    fun stopChat() { call("POST", "/v1/chat/stop", JSONObject()) }
    fun clearChat() { call("POST", "/v1/chat/clear", JSONObject()) }
    fun unpair() { call("POST", "/v1/unpair", JSONObject()) }

    /** This phone's address-update board: (topic, key). */
    fun relay(): Pair<String, String> = call("GET", "/v1/relay").let { Pair(it.getString("topic"), it.getString("key")) }

    companion object {
        /** Exchange the one-time secret from the QR code for this phone's token. */
        fun pair(url: String, secret: String, name: String): JSONObject =
            Api(url, null).call("POST", "/v1/pair", JSONObject().put("secret", secret).put("name", name))
    }
}
