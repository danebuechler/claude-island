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
 * The laptop's address and this phone's device token. The token is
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

    fun save(context: Context, p: Pairing) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        // The token and the board key are sealed together.
        val secret = org.json.JSONObject().put("token", p.token).put("relayKey", p.relayKey ?: "").toString()
        val sealed = cipher.iv + cipher.doFinal(secret.toByteArray())
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("url", p.url)
            .putString("host", p.host)
            .putString("relayTopic", p.relayTopic)
            .putLong("addressTime", p.addressTime)
            .putString("token", Base64.encodeToString(sealed, Base64.NO_WRAP))
            .apply()
    }

    fun load(context: Context): Pairing? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val url = prefs.getString("url", null) ?: return null
        val sealed = prefs.getString("token", null) ?: return null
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
                url, token, prefs.getString("host", null) ?: "your computer",
                relayTopic = prefs.getString("relayTopic", null)?.takeIf { relayKey != null },
                relayKey = relayKey,
                addressTime = prefs.getLong("addressTime", 0),
            )
        } catch (e: Exception) {
            null // key gone (e.g. restored onto another phone): pair again
        }
    }

    fun clear(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }
}
