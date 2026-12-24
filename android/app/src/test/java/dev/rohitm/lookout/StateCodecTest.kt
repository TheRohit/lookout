package dev.rohitm.lookout

import dev.rohitm.lookout.data.StateCodec
import dev.rohitm.lookout.data.allDevices
import dev.rohitm.lookout.data.networkEvents
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StateCodecTest {
    private val emptyRouterState = """
        {
          "schema": 2, "ts": 1700000000, "you": {"ip": "192.168.1.9"},
          "router": {"conntrack": [], "storage": [], "unknown_future_field": true},
          "wan": [],
          "devices": [{
            "mac": "aa:bb:cc:dd:ee:ff", "name": "Kitchen iPad", "host": "Test phone", "ip4": "192.168.1.30", "private": true,
            "link": [], "using": {"apps": [], "sites": [], "fresh": [], "media": []},
            "dns": {"domains": [], "apps": []}, "app_bytes": [], "flows": [],
            "sig_hist": [], "act": [], "spark_down_mbps": []
          }],
          "offline": [{"mac": "11:22:33:44:55:66", "last_seen": 1699999990}],
          "radios": [], "events": [[1699999999, "aa:bb:cc:dd:ee:ff", "join", "Connected"]],
          "feed": [], "history": {}, "app_bytes": [], "days": [], "health": [],
          "vpn": {"max": 4, "conns": []}, "nodes": [], "lookouts": []
        }
    """.trimIndent()

    @Test
    fun `empty Lua tables decode as absent objects and empty lists`() {
        val state = StateCodec.decode(emptyRouterState)
        assertEquals(2, state.schema)
        assertNull(state.wan)
        assertNull(state.router?.conntrack)
        assertTrue(state.router?.storage?.isEmpty() == true)
        assertEquals(1, state.devices.size)
        assertNull(state.devices.single().link)
        assertEquals("Kitchen iPad", state.devices.single().name)
        assertEquals("Kitchen iPad", state.devices.single().label)
        assertTrue(state.devices.single().isPrivate)
        assertTrue(state.devices.single().using?.apps?.isEmpty() == true)
        assertEquals(2, state.allDevices().size)
        assertEquals(1, state.networkEvents().size)
        assertEquals("join", state.networkEvents().single().level)
        assertEquals(0, state.vpn?.conns?.size)
    }

    @Test
    fun `a link object keeps signal and band`() {
        val json = """
            {"schema":2,"devices":[{"mac":"aa:bb:cc:dd:ee:ff","host":"Phone",
             "link":{"type":"wifi","band":"5","signal_dbm":-61,"tx_rate_bps":866000000,
                     "rx_rate_bps":433000000,"channel":100,"ssid":"Home"}}]}
        """.trimIndent()
        val state = StateCodec.decode(json)
        val link = state.devices.single().link
        assertEquals("5", link?.band)
        assertEquals(-61, link?.signalDbm)
        assertEquals(866_000_000L, link?.txRateBps)
    }
}