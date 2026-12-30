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

class BrowserTests {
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
        assertTrue(sockets.isVisible(owner, browser.toString()))
        assertFalse(sockets.isVisible(owner, "other"))
        sockets.handleMessage(session, TextMessage("hidden"))
        assertFalse(sockets.isVisible(owner, browser.toString()))
        sockets.afterConnectionEstablished(replay)
        sockets.handleMessage(replay, TextMessage(ticket))
        verify(replay).close(CloseStatus.POLICY_VIOLATION)
        sockets.notifyBrowser(BrowserUpdate(UUID.randomUUID()))
        verify(session, never()).sendMessage(TextMessage("sync"))
        sockets.notifyBrowser(BrowserUpdate(owner))
        verify(session).sendMessage(TextMessage("sync"))
        sockets.afterConnectionClosed(session, CloseStatus.NORMAL)
        sockets.notifyBrowser(BrowserUpdate(owner))
        verify(session, times(1)).sendMessage(TextMessage("sync"))
    }
}
