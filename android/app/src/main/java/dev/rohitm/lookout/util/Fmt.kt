package dev.rohitm.lookout.util

import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.roundToLong

object Fmt {
    private fun one(v: Double, digits: Int = 1): String {
        val s = String.format(Locale.US, "%.${digits}f", v)
        return if (s.contains('.')) s.trimEnd('0').trimEnd('.') else s
    }

    fun rateParts(bps: Long?): Pair<String, String> {
        if (bps == null) return "—" to ""
        val v = bps.toDouble()
        return when {
            v >= 1_000_000_000 -> one(v / 1_000_000_000, 2) to "Gbps"
            v >= 1_000_000 -> one(v / 1_000_000, if (v >= 100_000_000) 0 else 1) to "Mbps"
            v >= 1_000 -> one(v / 1_000, 1) to "kbps"
            else -> v.roundToLong().toString() to "bps"
        }
    }

    fun rate(bps: Long?): String {
        val (v, u) = rateParts(bps)
        return if (u.isEmpty()) v else "$v $u"
    }

    fun mbps(v: Double?): String {
        if (v == null) return "—"
        return rate((v * 1_000_000).roundToLong())
    }

    fun bytesParts(bytes: Long?): Pair<String, String> {
        if (bytes == null) return "—" to ""
        val b = bytes.toDouble()
        return when {
            b >= 1_000_000_000_000 -> one(b / 1_000_000_000_000, 2) to "TB"
            b >= 1_000_000_000 -> one(b / 1_000_000_000, 1) to "GB"
            b >= 1_000_000 -> one(b / 1_000_000, 1) to "MB"
            b >= 1_000 -> one(b / 1_000, 0) to "KB"
            else -> bytes.toString() to "B"
        }
    }

    fun bytes(bytes: Long?): String {
        val (v, u) = bytesParts(bytes)
        return if (u.isEmpty()) v else "$v $u"
    }

    fun count(value: Long?): String = if (value == null) "—" else NumberFormat.getIntegerInstance(Locale.getDefault()).format(value)

    fun count(value: Int?): String = count(value?.toLong())

    fun percent(value: Double?, digits: Int = 0): String =
        if (value == null || value.isNaN()) "—" else "${one(value, digits)}%"

    fun signal(dbm: Int?): String = if (dbm == null) "—" else "$dbm dBm"

    fun signalText(dbm: Int?): String = when {
        dbm == null -> "—"
        dbm >= -50 -> "Excellent"
        dbm >= -60 -> "Good"
        dbm >= -70 -> "Fair"
        dbm >= -80 -> "Weak"
        else -> "Very weak"
    }

    fun uptime(seconds: Long?): String {
        if (seconds == null || seconds <= 0) return "—"
        val d = seconds / 86400
        val h = (seconds % 86400) / 3600
        val m = (seconds % 3600) / 60
        return when {
            d > 0 -> "${d}d ${h}h"
            h > 0 -> "${h}h ${m}m"
            else -> "${m}m"
        }
    }

    fun duration(seconds: Long?): String {
        if (seconds == null) return "—"
        val s = max(0, seconds)
        val d = s / 86400
        val h = (s % 86400) / 3600
        val m = (s % 3600) / 60
        return if (d > 0) "${d}d ${h}h ${m}m" else if (h > 0) "${h}h ${String.format(Locale.US, "%02d", m)}m" else "${m}m ${String.format(Locale.US, "%02d", s % 60)}s"
    }

    fun ago(ts: Long?, now: Long = System.currentTimeMillis() / 1000): String {
        if (ts == null || ts <= 0) return "—"
        val diff = (now - ts).coerceAtLeast(0)
        return when {
            diff < 45 -> "just now"
            diff < 3600 -> "${diff / 60}m ago"
            diff < 86400 -> "${diff / 3600}h ago"
            diff < 7 * 86400 -> "${diff / 86400}d ago"
            else -> date(ts)
        }
    }

    fun time(ts: Long?): String {
        if (ts == null || ts <= 0) return "—"
        return SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(ts * 1000))
    }

    fun timeSeconds(ts: Long?): String {
        if (ts == null || ts <= 0) return "—"
        return SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(ts * 1000))
    }

    fun date(ts: Long?): String {
        if (ts == null || ts <= 0) return "—"
        return SimpleDateFormat("d MMM", Locale.getDefault()).format(Date(ts * 1000))
    }

    fun dateLong(ts: Long?): String {
        if (ts == null || ts <= 0) return "—"
        return SimpleDateFormat("EEE, d MMM yyyy", Locale.getDefault()).format(Date(ts * 1000))
    }

    fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    fun dayShort(date: String?): String {
        if (date.isNullOrBlank()) return "—"
        return runCatching {
            val d = SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(date) ?: return date
            SimpleDateFormat("d MMM", Locale.getDefault()).format(d)
        }.getOrDefault(date)
    }

    fun mac(mac: String?): String = if (mac.isNullOrBlank()) "—" else mac.uppercase()

    fun ip(ip: String?): String = ip?.takeUnless { it.isBlank() } ?: "—"

    fun band(band: String?): String = when (band) {
        "2.4" -> "2.4 GHz"
        "5" -> "5 GHz"
        "6" -> "6 GHz"
        null, "" -> "—"
        else -> band
    }

    fun protocol(p: String?): String = p?.uppercase() ?: "—"

    fun niceMax(value: Double): Double {
        if (value <= 0) return 1.0
        val exp = kotlin.math.floor(kotlin.math.log10(value))
        val base = 10.0.pow(exp)
        val n = value / base
        val step = when {
            n <= 1 -> 1.0
            n <= 2 -> 2.0
            n <= 2.5 -> 2.5
            n <= 5 -> 5.0
            else -> 10.0
        }
        return step * base
    }

    fun signedPercent(value: Double?): String = when {
        value == null -> "—"
        abs(value) < 0.05 -> "0%"
        value > 0 -> "+${one(value, 1)}%"
        else -> "${one(value, 1)}%"
    }

    fun country(code: String?): String = when {
        code == null -> "Unknown"
        code == "--" -> "Couldn't place"
        code.startsWith("?") -> "Not located"
        else -> Locale("", code).displayCountry.ifBlank { code }
    }

    fun flag(code: String?): String {
        if (code == null || code.length != 2 || !code.all { it.isLetter() }) return ""
        val base = 0x1F1E6
        val first = base + (code.uppercase()[0] - 'A')
        val second = base + (code.uppercase()[1] - 'A')
        return String(Character.toChars(first)) + String(Character.toChars(second))
    }
}

enum class EventTone { Good, Warning, Muted, Info }