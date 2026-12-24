package dev.rohitm.lookout

import dev.rohitm.lookout.data.Address
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

class AddressTest {
    @Test
    fun `normalize adds a scheme and removes a copied page path`() {
        assertEquals("http://192.168.1.1:8080", Address.normalize("192.168.1.1:8080"))
        assertEquals("http://192.168.1.1:8080", Address.normalize("http://192.168.1.1:8080/devices"))
        assertEquals("http://192.168.1.1:8080", Address.normalize("http://192.168.1.1:8080/settings/updates/"))
        assertEquals("https://router.example", Address.normalize("https://router.example/"))
        assertNotNull(Address.normalize("router.local:8080"))
    }

    @Test
    fun `no port tries 8080 then 80 then https`() {
        val candidates = Address.candidates("192.168.1.1")
        assertEquals("http://192.168.1.1:8080", candidates[0])
        assertEquals("http://192.168.1.1", candidates[1])
        assertEquals("https://192.168.1.1", candidates[2])
    }

    @Test
    fun `an explicit port is tried exactly once`() {
        assertEquals(listOf("http://192.168.1.1:9000"), Address.candidates("192.168.1.1:9000"))
    }
}