package io.github.danebuechler.claudeisland.net

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Each paired computer's address and this phone's device token for it. The token is
 * encrypted with a key that lives in the phone's hardware keystore and
 * never leaves it; app data isn't backed up (see data_extraction_rules).
 */
object Secrets {
    private const val KEY = "claude-island-pairing"
    private const val PREFS = "pairing"

    /** relayTopic/relayKey: this phone's encrypted address-update board (see Relay). */
    data class Pairing(
        val url: String,
        val token: String,
        val host: String,
        val relayTopic: String? = null,
        val relayKey: String? = null,
        val addressTime: Long = 0,
        val slot: String = "",
    )

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    // Each paired computer is a slot in PREFS: "<slot>.url", "<slot>.token" …,
    // with "slots" listing them in order and "active" the one in use.

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun slots(context: Context): List<String> =
        prefs(context).getString("slots", null)?.split(',')?.filter { it.isNotEmpty() } ?: emptyList()

    fun save(context: Context, p: Pairing) {
        migrate(context)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        // The token and the board key are sealed together.
        val secret = org.json.JSONObject().put("token", p.token).put("relayKey", p.relayKey ?: "").toString()
        val sealed = cipher.iv + cipher.doFinal(secret.toByteArray())
        val list = slots(context)
        val k = p.slot
        prefs(context).edit()
            .putString("$k.url", p.url)
            .putString("$k.host", p.host)
            .putString("$k.relayTopic", p.relayTopic)
            .putLong("$k.addressTime", p.addressTime)
            .putString("$k.token", Base64.encodeToString(sealed, Base64.NO_WRAP))
            .putString("slots", (if (k in list) list else list + k).joinToString(","))
            .apply()
    }

    private fun read(context: Context, k: String): Pairing? {
        val prefs = prefs(context)
        val pre = if (k.isEmpty()) "" else "$k."
        val url = prefs.getString("${pre}url", null) ?: return null
        val sealed = prefs.getString("${pre}token", null) ?: return null
        return try {
            val bytes = Base64.decode(sealed, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
            val plain = String(cipher.doFinal(bytes, 12, bytes.size - 12))
            // Pairings from version 1.0 hold just the token.
            val (token, relayKey) = if (plain.startsWith("{")) {
                val o = org.json.JSONObject(plain)
                o.getString("token") to o.optString("relayKey").ifEmpty { null }
            } else plain to null
            Pairing(
                url, token, prefs.getString("${pre}host", null) ?: "your computer",
                relayTopic = prefs.getString("${pre}relayTopic", null)?.takeIf { relayKey != null },
                relayKey = relayKey,
                addressTime = prefs.getLong("${pre}addressTime", 0),
                slot = k,
            )
        } catch (e: Exception) {
            null // key gone (e.g. restored onto another phone): pair again
        }
    }

    /** A phone paired before several computers were possible keeps its pairing, as the first slot. */
    private fun migrate(context: Context) {
        val prefs = prefs(context)
        if (prefs.contains("slots") || !prefs.contains("url")) return
        val old = read(context, "")
        prefs.edit().clear().apply()
        if (old != null) {
            save(context, old.copy(slot = "1"))
            prefs.edit().putString("active", "1").apply()
        }
    }

    /** Every paired computer, in the order they were paired. */
    fun all(context: Context): List<Pairing> {
        migrate(context)
        return slots(context).mapNotNull { read(context, it) }
    }

    /** The computer in use, or null if none is paired. */
    fun load(context: Context): Pairing? {
        val list = all(context)
        val active = prefs(context).getString("active", null)
        return list.firstOrNull { it.slot == active } ?: list.firstOrNull()
    }

    fun setActive(context: Context, slot: String) {
        prefs(context).edit().putString("active", slot).apply()
    }

    fun remove(context: Context, slot: String) {
        val e = prefs(context).edit()
        listOf("url", "host", "relayTopic", "addressTime", "token").forEach { e.remove("$slot.$it") }
        e.putString("slots", slots(context).filter { it != slot }.joinToString(","))
        e.apply()
    }

    fun newSlot(): String = java.util.UUID.randomUUID().toString().take(8)
}
