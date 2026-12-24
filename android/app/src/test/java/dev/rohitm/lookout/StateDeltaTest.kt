package dev.rohitm.lookout

import dev.rohitm.lookout.data.applyStateDelta
import dev.rohitm.lookout.data.stateDocumentId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class StateDeltaTest {
    private val base = Json.parseToJsonElement(
        """
        {
          "ts": 100, "schema": 2, "router": {"uptime_s": 50, "cpu_pct": 10},
          "devices": [
            {"mac": "aa:bb:cc:dd:ee:01", "down_bps": 100, "link": {"signal_dbm": -60, "band": "5"}, "flows": [["a", "tcp", 443, 1], ["b", "udp", 53, 2]]},
            {"mac": "aa:bb:cc:dd:ee:02", "down_bps": 200}
          ],
          "adblock": {"on": true}
        }
        """.trimIndent(),
    ).jsonObject

    @Test
    fun `the document id is ts and uptime`() {
        assertEquals("100-50", stateDocumentId(base))
    }

    @Test
    fun `delta applies set merge lists sub and del`() {
        val delta = Json.parseToJsonElement(
            """
            {
              "delta": 1, "from": "100-50", "to": "102-52",
              "set": {"ts": 102, "vpn": {"conns": []}},
              "merge": {"router": {"uptime_s": 52, "cpu_pct": 20}},
              "lists": {
                "devices": {
                  "order": ["aa:bb:cc:dd:ee:01", "aa:bb:cc:dd:ee:03"],
                  "set": {"aa:bb:cc:dd:ee:03": {"mac": "aa:bb:cc:dd:ee:03", "down_bps": 300}},
                  "merge": {"aa:bb:cc:dd:ee:01": {"down_bps": 400}},
                  "sub": {
                    "aa:bb:cc:dd:ee:01": {
                      "link": {"signal_dbm": -55},
                      "flows": {"1": ["c", "tcp", 80, 9]}
                    }
                  }
                }
              },
              "del": ["adblock"]
            }
            """.trimIndent(),
        ).jsonObject
        val next = applyStateDelta(base, delta)
        assertNotNull(next)
        next!!
        assertEquals("102-52", stateDocumentId(next))
        assertEquals(20, next["router"]!!.jsonObject["cpu_pct"]!!.jsonPrimitive.int)
        val devices = next["devices"]!!.jsonArray
        assertEquals(2, devices.size)
        assertEquals("aa:bb:cc:dd:ee:01", devices[0].jsonObject["mac"]!!.jsonPrimitive.content)
        assertEquals(400, devices[0].jsonObject["down_bps"]!!.jsonPrimitive.int)
        assertEquals(-55, devices[0].jsonObject["link"]!!.jsonObject["signal_dbm"]!!.jsonPrimitive.int)
        assertEquals("5", devices[0].jsonObject["link"]!!.jsonObject["band"]!!.jsonPrimitive.content)
        val flows = devices[0].jsonObject["flows"]!!.jsonArray
        assertEquals("a", flows[0].jsonArray[0].jsonPrimitive.content)
        assertEquals("c", flows[1].jsonArray[0].jsonPrimitive.content)
        assertEquals("aa:bb:cc:dd:ee:03", devices[1].jsonObject["mac"]!!.jsonPrimitive.content)
        assertNull(next["adblock"])
    }

    @Test
    fun `a delta from another document is rejected`() {
        val delta = Json.parseToJsonElement(
            """{"delta":1,"from":"99-50","to":"100-50","set":{"ts":100}}""",
        ).jsonObject
        assertNull(applyStateDelta(base, delta))
    }

    @Test
    fun `a wrong result id is rejected`() {
        val delta = Json.parseToJsonElement(
            """{"delta":1,"from":"100-50","to":"999-50","set":{"ts":101}}""",
        ).jsonObject
        assertNull(applyStateDelta(base, delta))
    }
}
