package com.andyhuang.notifyme

import com.andyhuang.notifyme.service.*
import org.junit.jupiter.api.Test
import org.mockito.Mockito.*
import org.springframework.web.socket.CloseStatus
import org.springframework.web.socket.TextMessage
import org.springframework.web.socket.WebSocketSession
import java.util.UUID
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.assertEquals
import tools.jackson.databind.json.JsonMapper

class BrowserTests {
    @Test
    fun pushKeepsContentAndFitsEncryptedProviderLimit() {
        val mapper = JsonMapper.builder().build()
        val message = DeviceMessage("phone", "短信", "余额提醒", mapOf("notificationId" to "42"))
        val payload = mapper.readTree(pushPayload(mapper, message))
        assertEquals("短信", payload.get("title").asString())
        assertEquals("余额提醒", payload.get("body").asString())
        assertEquals("42", payload.get("notificationId").asString())
        val large = pushPayload(mapper, message.copy(body = "你好😀".repeat(4000)))
        assertTrue(large.size <= 3900)
        assertTrue(mapper.readTree(large).get("body").asString().endsWith("…"))
    }

    @Test
    fun onlyTrustedPushOrigins() {
        assertTrue(supportedEndpoint("https://fcm.googleapis.com/fcm/send/test"))
        assertTrue(supportedEndpoint("https://web.push.apple.com/test"))
        for (endpoint in listOf(
            "http://fcm.googleapis.com/test",
            "https://fcm.googleapis.com@127.0.0.1/test",
            "https://fcm.googleapis.com.evil.org/test",
            "https://localhost/test",
            "https://web.push.apple.com:8080/test",
            "invalid",
        )) assertFalse(supportedEndpoint(endpoint))
    }

    @Test
    fun singleUseTicketAndOwnerScopedUpdates() {
        val sockets = BrowserSockets()
        val owner = UUID.randomUUID()
        val browser = UUID.randomUUID()
        val ticket = sockets.issue(owner, browser)
        val session = mock(WebSocketSession::class.java)
        val replay = mock(WebSocketSession::class.java)
        `when`(session.attributes).thenReturn(mutableMapOf())
        sockets.afterConnectionEstablished(session)
        sockets.handleMessage(session, TextMessage(ticket))
        verify(session).sendMessage(TextMessage("ready"))
        `when`(session.isOpen).thenReturn(true)
        sockets.handleMessage(session, TextMessage("visible"))
        val payload = """{"notifications":[{"title":"Mail","body":"Hello"}]}"""
        assertFalse(sockets.deliver(UUID.randomUUID(), browser.toString(), payload))
        assertFalse(sockets.deliver(owner, "other", payload))
        assertTrue(sockets.deliver(owner, browser.toString(), payload))
        verify(session).sendMessage(TextMessage(payload))
        sockets.handleMessage(session, TextMessage("hidden"))
        assertFalse(sockets.deliver(owner, browser.toString(), payload))
        sockets.afterConnectionEstablished(replay)
        sockets.handleMessage(replay, TextMessage(ticket))
        verify(replay).close(CloseStatus.POLICY_VIOLATION)
        sockets.afterConnectionClosed(session, CloseStatus.NORMAL)
        assertFalse(sockets.deliver(owner, browser.toString(), payload))
    }
}
