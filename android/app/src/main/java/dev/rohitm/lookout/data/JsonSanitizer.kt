package dev.rohitm.lookout.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject

/**
 * Lua has no null inside tables, so lookout encodes an empty object and an empty list the same
 * way: []. State objects that are usually tables (link, conntrack, vpn) arrive as [] on a router
 * that has no value for them. Turn every empty array into null; coerceInputValues maps that back
 * to the DTO's empty/null default.
 */
fun JsonElement.emptyTablesToNull(): JsonElement = when (this) {
    is JsonObject -> JsonObject(entries.associate { (k, v) -> k to v.emptyTablesToNull() })
    is JsonArray -> if (isEmpty()) JsonNull else JsonArray(map { it.emptyTablesToNull() })
    else -> this
}
