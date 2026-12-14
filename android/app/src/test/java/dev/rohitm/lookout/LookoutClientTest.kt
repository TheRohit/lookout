package dev.rohitm.lookout

import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.AuthException
import dev.rohitm.lookout.data.LookoutClient
import dev.rohitm.lookout.data.Session
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class LookoutClientTest {
    private lateinit var server: MockWebServer
    private lateinit var client: LookoutClient
    private lateinit var base: String

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        base = server.url("/").toString().trimEnd('/')
        client = LookoutClient()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun `login sends the key and reads the session cookie`() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(200)
                .addHeader("Set-Cookie", "lookout_key=abc123; Path=/; HttpOnly; SameSite=Strict")
                .setBody("{\"ok\":true}")
        )
        val cookie = client.login(base, " secret-key ")
        assertEquals("abc123", cookie)
        val request = server.takeRequest()
        assertEquals("/api/x?op=login", request.path)
        assertEquals("1", request.getHeader("X-Lookout"))
        assertTrue(request.getHeader("Content-Type").orEmpty().startsWith("application/json"))
        assertTrue(request.body.readUtf8().contains("secret-key"))
    }

    @Test
    fun `wrong key is an error with the key code`() = runTest {
        server.enqueue(MockResponse().setResponseCode(401).setBody("{\"error\":\"key\"}"))
        val failure = runCatching { client.login(base, "nope") }.exceptionOrNull()
        assertTrue(failure is ApiException)
        assertEquals("key", (failure as ApiException).code)
        assertEquals(401, failure.status)
    }

    @Test
    fun `get sends the session and conditional header`() = runTest {
        server.enqueue(MockResponse().setResponseCode(200).addHeader("ETag", "\"rev-1\"").setBody("{\"schema\":2}"))
        val reply = client.get(Session(base, "abc123"), "state", etag = "\"old\"")
        assertEquals(200, reply.code)
        assertEquals("\"rev-1\"", reply.etag)
        val request = server.takeRequest()
        assertEquals("lookout_key=abc123", request.getHeader("Cookie"))
        assertEquals("\"old\"", request.getHeader("If-None-Match"))
    }

    @Test
    fun `304 is not an error`() = runTest {
        server.enqueue(MockResponse().setResponseCode(304).addHeader("ETag", "\"same\""))
        val reply = client.get(Session(base, "abc123"), "state", etag = "\"same\"")
        assertEquals(304, reply.code)
        assertEquals("\"same\"", reply.etag)
    }

    @Test
    fun `a 401 on state is signed out`() = runTest {
        server.enqueue(MockResponse().setResponseCode(401).setBody("{\"error\":\"key\"}"))
        val failure = runCatching { client.get(Session(base, "abc123"), "state") }.exceptionOrNull()
        assertTrue(failure is AuthException)
    }

    @Test
    fun `error detail is carried through`() = runTest {
        server.enqueue(MockResponse().setResponseCode(403).setBody("{\"error\":\"nope\",\"detail\":\"A sentence for the owner.\"}"))
        val failure = runCatching { client.post(Session(base, "abc123"), "rename", kotlinx.serialization.json.buildJsonObject { }) }.exceptionOrNull()
        assertTrue(failure is ApiException)
        assertEquals("nope", (failure as ApiException).code)
        assertEquals("A sentence for the owner.", failure.detail)
    }
}