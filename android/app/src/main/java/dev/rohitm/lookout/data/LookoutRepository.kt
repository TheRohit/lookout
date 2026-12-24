package dev.rohitm.lookout.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.serialization.decodeFromString
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import java.io.IOException
import java.net.UnknownHostException
import java.net.SocketTimeoutException

data class DashboardState(
    val state: LookoutState? = null,
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val error: String? = null,
    val lastUpdated: Long = 0L,
)

data class LoginOutcome(val ok: Boolean, val message: String? = null)

class LookoutRepository(
    private val client: LookoutClient,
    val sessionStore: SessionStore,
    val uiPrefs: UiPrefs,
) {
    private val _dashboard = MutableStateFlow(DashboardState())
    val dashboard: StateFlow<DashboardState> = _dashboard.asStateFlow()

    val session: StateFlow<Session?> = sessionStore.session
    private val _deviceIcons = MutableStateFlow<Map<String, String>>(emptyMap())
    /** Custom device icons from `op=device_icons`, keyed by MAC, URL-safe base64 PNG. */
    val deviceIcons: StateFlow<Map<String, String>> = _deviceIcons.asStateFlow()
    private var etag: String? = null
    private var rawState: JsonObject? = null
    private var stateId: String? = null
    private var pollJob: Job? = null
    private val refreshMutex = Mutex()

    fun startPolling(scope: CoroutineScope) {
        if (pollJob?.isActive == true) return
        pollJob = scope.launch {
            while (isActive) {
                if (sessionStore.current != null) refresh()
                delay(2_000)
            }
        }
    }

    fun stopPolling() {
        pollJob?.cancel()
        pollJob = null
    }

    /**
     * Fetch the state once. [showIndicator] is true only for a person's explicit refresh; the
     * background poll must not blink the refresh icon every two seconds.
     */
    suspend fun refresh(showIndicator: Boolean = false) = refreshMutex.withLock {
        val current = sessionStore.current ?: return@withLock
        _dashboard.update { it.copy(refreshing = showIndicator, loading = it.state == null) }
        try {
            val haveRaw = rawState != null && stateId != null
            // The first visit may take the router's cached state (up to ten minutes old) so the
            // dashboard opens immediately; the next poll, two seconds later, has the fresh one.
            // After that, newer routers answer with only what changed since our document.
            val params = when {
                !haveRaw -> mapOf("fast" to "1")
                stateId != null -> mapOf("since" to stateId!!)
                else -> emptyMap()
            }
            val reply = client.get(current, "state", params, etag)
            if (reply.code == 304 || reply.code == 204) {
                _dashboard.update { it.copy(loading = false, refreshing = false, error = null) }
                return@withLock
            }
            var doc = parseObject(reply.body, reply.code)
            val base = rawState
            if (haveRaw && reply.delta && base != null) {
                val applied = applyStateDelta(base, doc)
                if (applied != null) {
                    doc = applied
                    reply.etag?.let { etag = it }
                } else {
                    // The delta did not fit our document: ask for the whole one.
                    val fullReply = client.get(current, "state")
                    doc = parseObject(fullReply.body, fullReply.code)
                    fullReply.etag?.let { etag = it }
                }
            } else if (reply.delta && base == null) {
                // A delta without a base is unusable; the next poll starts with a full document.
                val fullReply = client.get(current, "state")
                doc = parseObject(fullReply.body, fullReply.code)
                fullReply.etag?.let { etag = it }
            } else {
                reply.etag?.let { etag = it }
            }
            rawState = doc
            stateId = stateDocumentId(doc)
            val state = StateCodec.decode(doc.toString())
            val name = state.router?.hostname?.takeIf { it.isNotBlank() }
                ?: state.router?.model?.takeIf { it.isNotBlank() }
            sessionStore.setRouterName(name)
            _dashboard.value = DashboardState(
                state = state,
                loading = false,
                refreshing = false,
                error = null,
                lastUpdated = System.currentTimeMillis(),
            )
        } catch (e: AuthException) {
            sessionStore.clear()
            etag = null
            rawState = null
            stateId = null
            _deviceIcons.value = emptyMap()
            _dashboard.value = DashboardState(loading = false, error = "Your session ended. Sign in again.")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (dev.rohitm.lookout.BuildConfig.DEBUG) android.util.Log.e("LookoutRepo", "Could not read state", e)
            _dashboard.update { it.copy(loading = false, refreshing = false, error = messageFor(e)) }
        }
    }

    fun clearRefreshState() {
        _dashboard.update { it.copy(refreshing = false) }
    }

    suspend fun login(rawAddress: String, rawKey: String): LoginOutcome {
        val key = rawKey.trim()
        if (key.isBlank()) return LoginOutcome(false, "Enter the access key.")
        if (rawAddress.isBlank()) return LoginOutcome(false, "Enter the router's address.")
        var last: Exception? = null
        for (candidate in Address.candidates(rawAddress)) {
            val base = Address.normalize(candidate) ?: continue
            try {
                val cookie = client.login(base, key)
                val provisional = Session(base, cookie)
                val name = runCatching {
                    val reply = client.get(provisional, "state")
                    val doc = StateCodec.decode(reply.body ?: "")
                    doc.router?.hostname?.takeIf { it.isNotBlank() } ?: doc.router?.model
                }.getOrNull()
                sessionStore.save(Session(base, cookie, name))
                etag = null
                rawState = null
                stateId = null
                _deviceIcons.value = emptyMap()
                _dashboard.value = DashboardState()
                // The activity's poll loads the state; calling refresh() from this screen's scope
                // would be cancelled the moment the login screen leaves composition.
                return LoginOutcome(true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (e.code == "key" || e.status == 401) return LoginOutcome(false, "That access key was not accepted.")
                if (e.code == "setup") return LoginOutcome(false, "Finish lookout's setup on the router first.")
                last = e
            } catch (e: AuthException) {
                return LoginOutcome(false, "That access key was not accepted.")
            } catch (e: Exception) {
                last = e
            }
        }
        return LoginOutcome(false, friendlyLoginError(last))
    }

    private fun friendlyLoginError(e: Exception?): String = when (e) {
        is UnknownHostException -> "That address could not be found. Check the router's address."
        is SocketTimeoutException -> "The router did not answer in time. Check that it is reachable."
        is IOException -> "No lookout answered at that address. Check the address and that you are on the router's network."
        is ApiException -> when (e.code) {
            "collector not running" -> "lookout is installed but stopped on the router."
            else -> "The router answered, but not with a lookout dashboard."
        }
        else -> "Could not connect. Check the address, the access key, and the network."
    }

    suspend fun logout() {
        val current = sessionStore.current
        if (current != null) {
            runCatching { client.post(current, "logout", buildJsonObject { }) }
        }
        sessionStore.clear()
        etag = null
        rawState = null
        stateId = null
        _deviceIcons.value = emptyMap()
        _dashboard.value = DashboardState()
    }

    /** Reload the router's private device icons. Safe to call when signed out or offline. */
    suspend fun loadDeviceIcons() {
        if (sessionStore.current == null) return
        try {
            val doc = apiGet("device_icons")
            val icons = doc["icons"] as? JsonObject ?: return
            val parsed = icons.mapNotNull { (mac, value) ->
                val text = (value as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
                if (text.isNullOrBlank()) null else mac.lowercase() to text
            }.toMap()
            _deviceIcons.value = parsed
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Older routers do not serve this op; keep the last snapshot.
        }
    }

    private fun parseObject(text: String?, status: Int = 0): JsonObject {
        if (text.isNullOrBlank()) {
            throw ApiException("bad_response", status, "The router sent an answer that couldn't be read.")
        }
        val element = try {
            StateCodec.json.parseToJsonElement(text)
        } catch (_: Exception) {
            throw ApiException("bad_response", status, "The router sent an answer that couldn't be read.")
        }
        return element as? JsonObject
            ?: throw ApiException("bad_response", status, "The router sent an answer that couldn't be read.")
    }

    private fun JsonObject.stringField(name: String): String? =
        (this[name] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }

    suspend fun apiGet(op: String, params: Map<String, String> = emptyMap()): JsonObject {
        val current = sessionStore.current ?: throw AuthException()
        val reply = client.get(current, op, params)
        return parseObject(reply.body, reply.code)
    }

    /**
     * Submit a write. The router may answer 202 { queued } while its collector runs the action;
     * poll result until it finishes. A missing final result is a failure, never a success:
     * the web waits 60 s for normal actions and up to six minutes for installs.
     */
    suspend fun apiAction(op: String, body: JsonObject = buildJsonObject { }, long: Boolean = false): JsonObject {
        val current = sessionStore.current ?: throw AuthException()
        val reply = client.post(current, op, body)
        var obj = parseObject(reply.body, reply.code)
        val limit = if (long) 360 else 60
        var tries = 0
        while (true) {
            val queued = obj.stringField("queued") ?: break
            if (tries++ >= limit) {
                throw ApiException("timeout", 0, "lookout didn't finish that in time. Check the router and try again.")
            }
            delay(1_000)
            val result = try {
                client.get(current, "result", mapOf("id" to queued))
            } catch (e: ApiException) {
                // A result can be a moment behind the 202; keep waiting until the limit.
                if (e.status == 404) continue else throw e
            }
            obj = parseObject(result.body, result.code)
        }
        val error = obj.stringField("error")
        if (error != null) {
            val detail = obj.stringField("detail")
            throw ApiException(error, 400, detail ?: error, detail)
        }
        return obj
    }

    suspend fun download(op: String, params: Map<String, String> = emptyMap()): ByteArray {
        val current = sessionStore.current ?: throw AuthException()
        return client.download(current, op, params)
    }

    fun messageFor(e: Throwable): String = when (e) {
        is AuthException -> "Your session ended. Sign in again."
        is UnknownHostException -> "The router isn't answering. Check that this device is on its network."
        is SocketTimeoutException -> "The router is taking too long to answer."
        is ApiException -> {
            if (!e.detail.isNullOrBlank()) e.detail!!
            else Say.table[e.code] ?: when (e.code) {
                "setup" -> "Finish lookout's setup on the router first."
                "collector not running", "collector not reachable" -> "lookout is stopped on the router."
                "storage_read" -> "The router could not read its saved data."
                "network" -> "The router isn't answering. You're seeing the last reading."
                else -> if (e.message != e.code && !e.message.isNullOrBlank()) e.message!! else "The router refused that request."
            }
        }
        else -> "Something went wrong talking to the router."
    }
}