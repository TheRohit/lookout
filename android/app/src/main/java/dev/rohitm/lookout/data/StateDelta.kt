package dev.rohitm.lookout.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

/** The document's identity in the router's delta protocol: `<ts>-<router.uptime_s>`. */
fun stateDocumentId(doc: JsonObject): String? {
    val ts = (doc["ts"] as? JsonPrimitive)?.longOrNull ?: return null
    val router = doc["router"] as? JsonObject ?: return null
    val uptime = (router["uptime_s"] as? JsonPrimitive)?.longOrNull ?: return null
    return "$ts-$uptime"
}

private fun JsonObject.rules(): List<Pair<String, JsonElement>> = entries.map { it.key to it.value }

private fun JsonObject.without(key: String): JsonObject =
    JsonObject(entries.filter { it.key != key }.associate { it.key to it.value })

private fun mergeMembers(base: JsonObject, patch: JsonObject): JsonObject {
    val out = LinkedHashMap<String, JsonElement>(base.size + patch.size)
    base.forEach { (k, v) -> out[k] = v }
    patch.forEach { (k, v) -> out[k] = v }
    return JsonObject(out)
}

private fun replaceTop(base: JsonObject, set: JsonObject): JsonObject = mergeMembers(base, set)

private fun mergeTop(base: JsonObject, merge: JsonObject): JsonObject {
    val out = LinkedHashMap<String, JsonElement>(base.size)
    base.forEach { (k, v) -> out[k] = v }
    for ((k, patch) in merge) {
        val old = out[k] as? JsonObject
        val p = patch as? JsonObject
        out[k] = if (old != null && p != null) mergeMembers(old, p) else patch
    }
    return JsonObject(out)
}

private fun applySubField(field: JsonElement, patch: JsonObject): JsonElement {
    return when (field) {
        is JsonObject -> mergeMembers(field, patch)
        is JsonArray -> {
            val list = field.toMutableList()
            for ((index, value) in patch) {
                val i = index.toIntOrNull() ?: continue
                if (i in list.indices) list[i] = value
            }
            JsonArray(list)
        }
        else -> field
    }
}

private fun applyDeltaList(base: JsonArray?, spec: JsonObject): JsonArray {
    val members = LinkedHashMap<String, JsonObject>()
    val initialOrder = mutableListOf<String>()
    base?.forEach { element ->
        val obj = element as? JsonObject ?: return@forEach
        val mac = (obj["mac"] as? JsonPrimitive)?.contentOrNull ?: return@forEach
        members[mac] = obj
        initialOrder.add(mac)
    }

    // A whole member replaces the old one.
    (spec["set"] as? JsonObject)?.forEach { (mac, value) ->
        val obj = value as? JsonObject ?: return@forEach
        // Items are keyed by their own mac when present; the delta names them by mac.
        members[mac] = if (obj.containsKey("mac")) obj else JsonObject(obj + ("mac" to JsonPrimitive(mac)))
        if (mac !in initialOrder) initialOrder.add(mac)
    }

    // Changed fields replace the old fields.
    (spec["merge"] as? JsonObject)?.forEach { (mac, value) ->
        val old = members[mac] ?: return@forEach
        val patch = value as? JsonObject ?: return@forEach
        members[mac] = mergeMembers(old, patch)
    }

    // Nested changes: an object's members replace one by one; a list's elements replace by index.
    (spec["sub"] as? JsonObject)?.forEach { (mac, value) ->
        val old = members[mac] ?: return@forEach
        val fields = value as? JsonObject ?: return@forEach
        val updated = LinkedHashMap<String, JsonElement>(old.size)
        old.forEach { (k, v) -> updated[k] = v }
        for ((fieldName, fieldPatch) in fields) {
            val patch = fieldPatch as? JsonObject ?: continue
            val current = updated[fieldName] ?: continue
            updated[fieldName] = applySubField(current, patch)
        }
        members[mac] = JsonObject(updated)
    }

    val order = (spec["order"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull } ?: initialOrder
    return JsonArray(order.mapNotNull { members[it] })
}

/**
 * Apply `GET op=state&since=<id>`'s delta to a full document (docs/schema.md "Only what changed").
 * Returns null when the result cannot be trusted; the caller then asks for a full document.
 */
fun applyStateDelta(base: JsonObject, delta: JsonObject): JsonObject? {
    val from = (delta["from"] as? JsonPrimitive)?.contentOrNull
    val to = (delta["to"] as? JsonPrimitive)?.contentOrNull
    if (from != null && stateDocumentId(base) != from) return null
    var out = base
    (delta["set"] as? JsonObject)?.let { out = replaceTop(out, it) }
    (delta["merge"] as? JsonObject)?.let { out = mergeTop(out, it) }
    (delta["lists"] as? JsonObject)?.forEach { (listName, value) ->
        val spec = value as? JsonObject ?: return@forEach
        val next = applyDeltaList(out[listName] as? JsonArray, spec)
        out = JsonObject(out.toMutableMap().also { it[listName] = next })
    }
    (delta["del"] as? JsonArray)?.forEach { element ->
        val key = (element as? JsonPrimitive)?.contentOrNull ?: return@forEach
        out = out.without(key)
    }
    if (to != null && stateDocumentId(out) != to) return null
    return out
}
