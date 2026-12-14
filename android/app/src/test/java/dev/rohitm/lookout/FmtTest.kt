package dev.rohitm.lookout

import dev.rohitm.lookout.util.Fmt
import org.junit.Assert.assertEquals
import org.junit.Test

class FmtTest {
    @Test
    fun `rates choose a readable unit`() {
        assertEquals("19.9" to "Mbps", Fmt.rateParts(19_935_155))
        assertEquals("460.9" to "kbps", Fmt.rateParts(460_900))
        assertEquals("1.5" to "Gbps", Fmt.rateParts(1_500_000_000))
        assertEquals("0" to "bps", Fmt.rateParts(0))
        assertEquals("—" to "", Fmt.rateParts(null))
    }

    @Test
    fun `bytes choose a readable unit`() {
        assertEquals("113.6" to "GB", Fmt.bytesParts(113_600_000_000))
        assertEquals("29" to "GB", Fmt.bytesParts(29_000_000_000))
        assertEquals("1.2" to "MB", Fmt.bytesParts(1_200_000))
        assertEquals("—" to "", Fmt.bytesParts(null))
    }

    @Test
    fun `uptime and signal are human`() {
        assertEquals("14h 50m", Fmt.uptime(53_415))
        assertEquals("2d 3h", Fmt.uptime(183_600))
        assertEquals("-61 dBm", Fmt.signal(-61))
        assertEquals("Good", Fmt.signalText(-58))
        assertEquals("Weak", Fmt.signalText(-78))
    }
}