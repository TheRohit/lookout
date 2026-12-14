package dev.rohitm.lookout.feature.settings

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import dev.rohitm.lookout.data.emptyTablesToNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** Parses the documented answers of `op=update` and `op=remote`; unknown keys are ignored. */
internal val SettingsJson = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }

/** One asynchronous read: the last value, whether a read runs, and why the last one failed. */
internal data class Async<out T>(
    val value: T? = null,
    val loading: Boolean = false,
    val error: String? = null,
    /** The router does not offer this endpoint (an older release). Not an error. */
    val absent: Boolean = false,
)

internal enum class NoticeTone { Success, Warning, Failure }

/** The result of one action, shown at the top of the section that ran it. */
internal data class SectionNotice(val section: String, val text: String, val tone: NoticeTone)

internal enum class SettingsSection(val key: String, val title: String, val summary: String) {
    Connection("connection", "Connection", "Access key, theme and signing out"),
    Router("router", "Router", "Model, internet and resources"),
    Updates("updates", "Updates", "The version lookout runs"),
    Adblock("adblock", "Ad blocker", "Blocking, lists and allowlist"),
    Recording("recording", "Recording and privacy", "DNS logging, site lists and sync"),
    Remote("remote", "Remote access", "Reaching this router from outside"),
    Blocked("blocked", "Blocked devices", "Devices the router blocks"),
    About("about", "About", "This app and its license"),
}

@Serializable
internal data class UpdateNote(
    val version: String = "",
    val title: String? = null,
    val intro: String? = null,
    val sections: List<UpdateNoteSection> = emptyList(),
    val more: Int = 0,
)

@Serializable
internal data class UpdateNoteSection(
    val h: String? = null,
    val p: String? = null,
    val items: List<String> = emptyList(),
)

@Serializable
internal data class UpdateInstall(
    val can: Boolean = false,
    val why: String? = null,
    val job: UpdateJob? = null,
)

@Serializable
internal data class UpdateJob(
    val id: String = "",
    val done: Boolean = false,
    val ok: Boolean? = null,
    val from: String? = null,
    val to: String? = null,
    @SerialName("t0") val started: Long? = null,
    @SerialName("t1") val ended: Long? = null,
    val error: String? = null,
    val reason: String? = null,
    @SerialName("rolled_back") val rolledBack: Boolean = false,
    val tail: List<String> = emptyList(),
    val steps: List<UpdateStep> = emptyList(),
)

@Serializable
internal data class UpdateStep(
    val id: String = "",
    val text: String = "",
    val status: String = "",
    val detail: String? = null,
)

@Serializable
internal data class UpdateInfo(
    val v: Int = 1,
    val current: String = "dev",
    val status: String = "never",
    val auto: Boolean = true,
    val tried: Long? = null,
    val checked: Long? = null,
    val error: String? = null,
    val latest: String? = null,
    val newer: Boolean = false,
    val notes: List<UpdateNote> = emptyList(),
    val more: Int = 0,
    @SerialName("notes_missing") val notesMissing: Boolean = false,
    val command: String? = null,
    val link: String? = null,
    val install: UpdateInstall? = null,
)

@Serializable
internal data class RemoteInfo(
    val managed: Boolean = false,
    val tailscale: RemoteService? = null,
    val cloudflare: RemoteService? = null,
)

@Serializable
internal data class RemoteService(
    val installed: Boolean = false,
    val running: Boolean = false,
    val state: String? = null,
    val name: String? = null,
    @SerialName("ip4") val ip4: String? = null,
    @SerialName("ip6") val ip6: String? = null,
    val version: String? = null,
    @SerialName("rss_kb") val rssKb: Long? = null,
    val connections: Int? = null,
)

internal fun JsonObject.toUpdateInfo(): UpdateInfo? =
    runCatching { SettingsJson.decodeFromJsonElement(UpdateInfo.serializer(), emptyTablesToNull()) }.getOrNull()

internal fun JsonObject.toRemoteInfo(): RemoteInfo? =
    runCatching { SettingsJson.decodeFromJsonElement(RemoteInfo.serializer(), emptyTablesToNull()) }.getOrNull()
