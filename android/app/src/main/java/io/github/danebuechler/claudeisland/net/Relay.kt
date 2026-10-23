package io.github.danebuechler.claudeisland.net

import android.util.Base64
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Finds the laptop's new address after its tunnel restarted (bridge.py,
 * "Address updates"). The laptop posts the address AES-256-GCM encrypted
 * to this phone's own board on ntfy.sh; only this phone has the key. The
 * board name is the associated data, so a message can't be moved between
 * boards, and older messages than the address we have are ignored.
 */
object Relay {
    private const val BASE = "https://ntfy.sh"
    private val TUNNEL = Regex("^https://[a-z0-9-]+\\.trycloudflare\\.com$")

    /** The newest address posted after [after] (ms), or null. Blocking. */
    fun latest(topic: String, key: String, after: Long): Pair<String, Long>? {
        require(Regex("^ci-[0-9a-f]{32}$").matches(topic))
        val conn = URL("$BASE/$topic/json?poll=1&since=all").openConnection() as HttpURLConnection
        val text = try {
            conn.connectTimeout = 10000
            conn.readTimeout = 15000
            if (conn.responseCode != 200) return null
            conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
        var best: Pair<String, Long>? = null
        for (line in text.lineSequence()) {
            val msg = runCatching { JSONObject(line) }.getOrNull() ?: continue
            if (msg.optString("event") != "message") continue
            val opened = open(topic, key, msg.optString("message")) ?: continue
            val url = opened.optString("url")
            val t = opened.optLong("t")
            if (TUNNEL.matches(url) && t > after && (best == null || t > best.second)) best = Pair(url, t)
        }
        return best
    }

    private fun open(topic: String, key: String, sealed: String): JSONObject? = runCatching {
        require(sealed.startsWith("v1."))
        val b = Base64.decode(sealed.substring(3), Base64.DEFAULT)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(Base64.decode(key, Base64.DEFAULT), "AES"), GCMParameterSpec(128, b, 0, 12))
        c.updateAAD(topic.toByteArray())
        JSONObject(String(c.doFinal(b, 12, b.size - 12)))
    }.getOrNull() // not ours, tampered or garbled: ignore
}
