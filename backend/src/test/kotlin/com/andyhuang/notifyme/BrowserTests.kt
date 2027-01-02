package com.andyhuang.notifyme

import com.andyhuang.notifyme.service.*
import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.entity.User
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
        val mapper = JsonMapper.builder().build()
        val sockets = BrowserSockets(mapper)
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
        val messages = listOf(DeviceMessage("phone", "Mail", "Hello", mapOf("notificationId" to "one")))
        assertTrue(sockets.deliver(UUID.randomUUID(), mapOf(browser.toString() to messages)).isEmpty())
        assertTrue(sockets.deliver(owner, mapOf("other" to messages)).isEmpty())
        // Legacy/permission-denied tabs receive sync but cannot suppress push.
        assertTrue(sockets.deliver(owner, mapOf(browser.toString() to messages))[browser.toString()].orEmpty().isEmpty())
        verify(session).sendMessage(TextMessage("sync"))
        sockets.handleMessage(session, TextMessage("hidden"))
        assertTrue(sockets.deliver(owner, mapOf(browser.toString() to messages))[browser.toString()].orEmpty().isEmpty())
        sockets.afterConnectionEstablished(replay)
        sockets.handleMessage(replay, TextMessage(ticket))
        verify(replay).close(CloseStatus.POLICY_VIOLATION)
        sockets.afterConnectionClosed(session, CloseStatus.NORMAL)
        assertTrue(sockets.deliver(owner, mapOf(browser.toString() to messages))[browser.toString()].orEmpty().isEmpty())
    }

    @Test
    fun socketOnlySuppressesPushForAcknowledgedSystemNotifications() {
        val mapper = JsonMapper.builder().build()
        val sockets = BrowserSockets(mapper)
        val owner = UUID.randomUUID()
        val browser = UUID.randomUUID()
        fun tab(): WebSocketSession {
            val session = mock(WebSocketSession::class.java)
            `when`(session.attributes).thenReturn(mutableMapOf())
            `when`(session.isOpen).thenReturn(true)
            sockets.afterConnectionEstablished(session)
            sockets.handleMessage(session, TextMessage(sockets.issue(owner, browser)))
            return session
        }
        val target = tab()
        val secondary = tab()
        sockets.handleMessage(target, TextMessage("visible-system"))
        sockets.handleMessage(secondary, TextMessage("visible"))
        val messages = listOf("one", "two").map {
            DeviceMessage("phone", "Mail", "Hello", mapOf("notificationId" to it))
        }

        doAnswer { invocation ->
            val frame = invocation.getArgument<TextMessage>(0).payload
            val deliveryId = mapper.readTree(frame).get("deliveryId").asString()
            // Another tab cannot claim that it displayed a notification.
            sockets.handleMessage(secondary, TextMessage("shown:$deliveryId:two"))
            sockets.handleMessage(target, TextMessage("shown:$deliveryId:one"))
            sockets.handleMessage(target, TextMessage("done:$deliveryId"))
            null
        }.`when`(target).sendMessage(any(TextMessage::class.java) ?: TextMessage(""))

        assertEquals(setOf("one"), sockets.deliver(owner, mapOf(browser.toString() to messages))[browser.toString()].orEmpty())
        verify(secondary).sendMessage(TextMessage("sync"))
    }

    @Test
    fun socketTimeoutFallsBackInsteadOfAssumingSendMeansShown() {
        val sockets = BrowserSockets(JsonMapper.builder().build())
        val owner = UUID.randomUUID()
        val browser = UUID.randomUUID()
        val session = mock(WebSocketSession::class.java)
        `when`(session.attributes).thenReturn(mutableMapOf())
        `when`(session.isOpen).thenReturn(true)
        sockets.afterConnectionEstablished(session)
        sockets.handleMessage(session, TextMessage(sockets.issue(owner, browser)))
        sockets.handleMessage(session, TextMessage("visible-system"))
        val messages = listOf(DeviceMessage("phone", "Mail", "Hello", mapOf("notificationId" to "one")))
        assertTrue(sockets.deliver(owner, mapOf(browser.toString() to messages))[browser.toString()].orEmpty().isEmpty())
    }

    @Test
    fun webPushReceivesOnlyMessagesNotAcknowledgedBySocket() {
        val sockets = mock(BrowserSockets::class.java)
        val push = mock(BrowserPush::class.java)
        val user = User(clerkUserId = "browser-test")
        val browser = Device(
            user = user, deviceId = UUID.randomUUID().toString(), deviceName = null,
            brand = null, model = null, osName = null, osVersion = null, appVersion = null,
            platform = "web", webPushEndpoint = "https://fcm.googleapis.com/test",
        )
        val messages = listOf("one", "two").map {
            DeviceMessage("phone", "Mail", "Hello", mapOf("notificationId" to it))
        }
        `when`(sockets.deliver(user.id, mapOf(browser.deviceId to messages)))
            .thenReturn(mapOf(browser.deviceId to setOf("one")))
        WebDelivery(sockets, push).deliver(user.id, listOf(Delivery(browser, messages)))
        verify(push).sendAsync(browser, listOf(messages[1]))
    }
}
