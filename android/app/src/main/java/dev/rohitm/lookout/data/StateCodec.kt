package dev.rohitm.lookout.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement

object StateCodec {
    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    fun decode(text: String): LookoutState {
        val clean = json.parseToJsonElement(text).emptyTablesToNull()
        return json.decodeFromJsonElement(clean)
    }
}
