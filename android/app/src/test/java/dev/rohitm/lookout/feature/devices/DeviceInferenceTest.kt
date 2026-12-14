package dev.rohitm.lookout.feature.devices

import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DeviceLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceInferenceTest {
    @Test
    fun `the router's name wins over the hostname`() {
        val device = ClientDevice(
            mac = "aa:bb:cc:dd:ee:ff",
            name = "Kitchen iPad",
            host = "iPad-Pro",
            link = DeviceLink(type = "wifi", band = "5", signalDbm = -61),
        )
        val info = classifyDevice(device)
        assertEquals("Kitchen iPad", info.displayName)
        assertEquals(DeviceType.Tablet, info.type)
    }

    @Test
    fun `CSV quotes a name with a comma`() {
        val device = ClientDevice(
            mac = "aa:bb:cc:dd:ee:ff",
            name = "Kitchen, iPad",
            ip4 = "192.168.1.30",
            downBps = 1234,
            upBps = 56,
        )
        val csv = buildDevicesCsv(listOf(DeviceListItem(device, classifyDevice(device))))
        assertTrue(csv.startsWith("name,mac,ip,"))
        assertTrue(csv.contains("\"Kitchen, iPad\",aa:bb:cc:dd:ee:ff,192.168.1.30"))
    }
}