package dev.rohitm.lookout.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Session(
    val baseUrl: String,
    val cookie: String,
    val routerName: String? = null,
)

/** Access key and address, encrypted with a key held by the Android keystore. */
class SecureStore(context: Context) {
    private val prefs = context.getSharedPreferences("lookout_secure", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    fun put(name: String, value: String) {
        runCatching {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val iv = cipher.iv
            val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            prefs.edit().putString(name, Base64.encodeToString(iv + encrypted, Base64.NO_WRAP)).apply()
        }
    }

    fun get(name: String): String? {
        val raw = prefs.getString(name, null) ?: return null
        return runCatching {
            val all = Base64.decode(raw, Base64.NO_WRAP)
            val iv = all.copyOfRange(0, 12)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(all.copyOfRange(12, all.size)), Charsets.UTF_8)
        }.getOrNull()
    }

    fun remove(name: String) = prefs.edit().remove(name).apply()

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "lookout.session.v1"
    }
}

class SessionStore(private val secure: SecureStore) {
    private val _session = MutableStateFlow(load())
    val session: StateFlow<Session?> = _session.asStateFlow()

    val current: Session? get() = _session.value

    private fun load(): Session? {
        val base = secure.get(KEY_BASE) ?: return null
        val cookie = secure.get(KEY_COOKIE) ?: return null
        return Session(base, cookie, secure.get(KEY_NAME))
    }

    fun save(session: Session) {
        secure.put(KEY_BASE, session.baseUrl)
        secure.put(KEY_COOKIE, session.cookie)
        session.routerName?.let { secure.put(KEY_NAME, it) }
        _session.value = session
    }

    fun setRouterName(name: String?) {
        val s = _session.value ?: return
        if (name.isNullOrBlank() || name == s.routerName) return
        secure.put(KEY_NAME, name)
        _session.value = s.copy(routerName = name)
    }

    fun clear() {
        secure.remove(KEY_BASE)
        secure.remove(KEY_COOKIE)
        secure.remove(KEY_NAME)
        _session.value = null
    }

    private companion object {
        const val KEY_BASE = "base_url"
        const val KEY_COOKIE = "cookie"
        const val KEY_NAME = "router_name"
    }
}

/** UI preferences that are not secret. */
class UiPrefs(private val prefs: SharedPreferences) {
    private val _theme = MutableStateFlow(prefs.getString("theme", "dark") ?: "dark")
    val theme: StateFlow<String> = _theme.asStateFlow()

    var range: String
        get() = prefs.getString("range", "d1") ?: "d1"
        set(value) { prefs.edit().putString("range", value).apply() }

    var devicesSort: String
        get() = prefs.getString("devices_sort", "traffic") ?: "traffic"
        set(value) { prefs.edit().putString("devices_sort", value).apply() }

    var lastView: String?
        get() = prefs.getString("last_view", null)
        set(value) { prefs.edit().putString("last_view", value).apply() }

    /** Map home country chosen on this device, or "" for automatic (the router's country). */
    var mapHome: String
        get() = prefs.getString("map_home", "") ?: ""
        set(value) {
            if (value.isBlank()) prefs.edit().remove("map_home").apply()
            else prefs.edit().putString("map_home", value).apply()
        }

    fun setTheme(value: String) {
        prefs.edit().putString("theme", value).apply()
        _theme.value = value
    }
}

object Address {
    /** Accept "192.168.1.1:8080", "router.lan", or a full URL with a path. */
    fun normalize(raw: String): String? {
        var s = raw.trim()
        if (s.isEmpty()) return null
        if (!s.startsWith("http://", true) && !s.startsWith("https://", true)) s = "http://$s"
        s = s.trimEnd('/')
        val url = s.toHttpUrlOrNull() ?: return null
        if (url.host.isBlank()) return null
        val path = url.encodedPath
            .replace(Regex("/(devices|settings|insights|map|wifi|performance|topology|radios|access-points|vpn|live|logs|sync|remote)(/.*)?$"), "")
            .trimEnd('/')
        return url.newBuilder().encodedPath(path.ifBlank { "/" }).build().toString().trimEnd('/')
    }

    /** Candidate addresses to try when the user did not type a port. */
    fun candidates(raw: String): List<String> {
        val trimmed = raw.trim().let { if (it.startsWith("http://", true) || it.startsWith("https://", true)) it else "http://$it" }
        val url = trimmed.toHttpUrlOrNull() ?: return listOfNotNull(normalize(raw))
        if (url.port != 80 && url.port != 443) return listOfNotNull(normalize(raw))
        val host = url.host
        val path = url.encodedPath.trimEnd('/')
        val suffix = if (path.isBlank() || path == "/") "" else path
        return listOf(
            "http://$host:8080$suffix",
            "http://$host$suffix",
            "https://$host$suffix",
        )
    }
}