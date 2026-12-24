package dev.rohitm.lookout.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class AuthException(message: String = "Signed out") : IOException(message)

class ApiException(
    val code: String,
    val status: Int,
    message: String = code,
    val detail: String? = null,
) : IOException(message)

data class ApiReply(val code: Int, val body: String?, val etag: String?, val delta: Boolean = false)

class LookoutClient {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }
    private val http = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()

    private fun apiUrl(baseUrl: String, op: String, params: Map<String, String>): HttpUrl? {
        val root = (baseUrl.trimEnd('/') + "/api/x").toHttpUrlOrNull() ?: return null
        val b = root.newBuilder().addQueryParameter("op", op)
        params.forEach { (k, v) -> b.addQueryParameter(k, v) }
        return b.build()
    }

    private fun errorFields(body: String?): Pair<String?, String?> = runCatching {
        val obj = json.parseToJsonElement(body ?: "") as JsonObject
        val code = obj["error"]?.jsonPrimitive?.content
        val detail = obj["detail"]?.jsonPrimitive?.content
        code to detail
    }.getOrDefault(null to null)

    private fun failure(response: okhttp3.Response, body: String?): Nothing {
        val (serverCode, detail) = errorFields(body)
        val code = serverCode ?: when (response.code) {
            401 -> "key"
            403 -> "forbidden"
            404 -> "not found"
            503 -> "collector not running"
            else -> "HTTP ${response.code}"
        }
        if (response.code == 401) throw AuthException(code)
        throw ApiException(code, response.code, message = detail ?: code, detail = detail)
    }

    suspend fun login(baseUrl: String, key: String): String = withContext(Dispatchers.IO) {
        val url = apiUrl(baseUrl, "login", emptyMap()) ?: throw ApiException("address", 0, "That address could not be read.")
        val body = buildJsonObject { put("key", key) }.toString()
            .toRequestBody("application/json; charset=utf-8".toMediaType())
        val req = Request.Builder()
            .url(url)
            .post(body)
            .header("X-Lookout", "1")
            .header("User-Agent", "lookout-android/${dev.rohitm.lookout.BuildConfig.VERSION_NAME}")
            .build()
        http.newCall(req).execute().use { response ->
            val text = response.body?.string()
            if (response.code == 401) throw ApiException("key", 401, "That access key was not accepted.")
            if (!response.isSuccessful) {
                val (serverCode, detail) = errorFields(text)
                val code = serverCode ?: "HTTP ${response.code}"
                throw ApiException(code, response.code, message = detail ?: code, detail = detail)
            }
            val cookie = response.headers.values("Set-Cookie")
                .firstNotNullOfOrNull { Regex("(?:^|;\\s*)lookout_key=([^;]*)").find(it)?.groupValues?.get(1) }
                ?.takeIf { it.isNotBlank() }
            if (cookie == null) throw ApiException("session", response.code, "The router accepted the key but did not set a session.")
            cookie
        }
    }

    suspend fun get(
        session: Session,
        op: String,
        params: Map<String, String> = emptyMap(),
        etag: String? = null,
    ): ApiReply = withContext(Dispatchers.IO) {
        val url = apiUrl(session.baseUrl, op, params) ?: throw ApiException("address", 0)
        val builder = Request.Builder()
            .url(url)
            .get()
            .header("Cookie", "lookout_key=${session.cookie}")
            .header("Accept", "application/json")
            .header("Cache-Control", "no-cache")
            .header("User-Agent", "lookout-android/${dev.rohitm.lookout.BuildConfig.VERSION_NAME}")
        if (etag != null) builder.header("If-None-Match", etag)
        http.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string()
            val newEtag = response.header("ETag")
            val isDelta = response.header("X-Lookout-Delta") == "1"
            when {
                response.code == 304 -> return@withContext ApiReply(304, null, newEtag)
                response.code == 204 -> return@withContext ApiReply(204, null, newEtag)
                response.isSuccessful -> {
                    val ct = response.header("Content-Type").orEmpty().lowercase()
                    if (ct.contains("text/html")) throw AuthException()
                    return@withContext ApiReply(response.code, text, newEtag, isDelta)
                }
                else -> failure(response, text)
            }
        }
    }

    suspend fun post(session: Session, op: String, payload: JsonObject, params: Map<String, String> = emptyMap()): ApiReply =
        withContext(Dispatchers.IO) {
            val url = apiUrl(session.baseUrl, op, params) ?: throw ApiException("address", 0)
            val req = Request.Builder()
                .url(url)
                .post(payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
                .header("Cookie", "lookout_key=${session.cookie}")
                .header("X-Lookout", "1")
                .header("Content-Type", "application/json; charset=utf-8")
                .header("Accept", "application/json")
                .header("User-Agent", "lookout-android/${dev.rohitm.lookout.BuildConfig.VERSION_NAME}")
                .build()
            http.newCall(req).execute().use { response ->
                val text = response.body?.string()
                if (response.code == 401) throw AuthException()
                if (!response.isSuccessful) failure(response, text)
                ApiReply(response.code, text, response.header("ETag"))
            }
        }

    suspend fun download(session: Session, op: String, params: Map<String, String> = emptyMap()): ByteArray =
        withContext(Dispatchers.IO) {
            val url = apiUrl(session.baseUrl, op, params) ?: throw ApiException("address", 0)
            val req = Request.Builder()
                .url(url)
                .get()
                .header("Cookie", "lookout_key=${session.cookie}")
                .header("User-Agent", "lookout-android/${dev.rohitm.lookout.BuildConfig.VERSION_NAME}")
                .build()
            http.newCall(req).execute().use { response ->
                if (response.code == 401) throw AuthException()
                if (!response.isSuccessful) failure(response, response.body?.string())
                response.body?.bytes() ?: ByteArray(0)
            }
        }
}