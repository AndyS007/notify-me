package com.andyhuang.notifyme.service

import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.filter.ClerkAuthFilter
import org.springframework.context.annotation.Configuration
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import com.andyhuang.notifyme.repository.DeviceRepository
import org.springframework.http.HttpStatus
import org.springframework.web.server.ResponseStatusException
import org.springframework.web.bind.annotation.*
import org.springframework.web.socket.*
import org.springframework.web.socket.config.annotation.*
import org.springframework.web.socket.handler.TextWebSocketHandler
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

@Configuration
@EnableScheduling
@EnableWebSocket
class SocketConfig(private val sockets: BrowserSockets) : WebSocketConfigurer {
    override fun registerWebSocketHandlers(registry: WebSocketHandlerRegistry) {
        registry.addHandler(sockets, "/browser/socket")
            .setAllowedOriginPatterns("http://localhost:*", "http://127.0.0.1:*",
                "https://localhost:*", "https://127.0.0.1:*", "https://*.expo.app")
    }
}

@RestController
class TicketController(private val sockets: BrowserSockets, private val devices: DeviceRepository) {
    @PostMapping("/browser/ticket")
    fun ticket(
        @RequestAttribute(ClerkAuthFilter.USER_ATTRIBUTE) user: User,
        @RequestHeader("X-Browser-Id") browserId: UUID,
    ): Map<String, String> {
        val device = devices.findByUserAndDeviceIdAndDeletedAtIsNull(user, browserId.toString())
        if (device?.platform != "web") throw ResponseStatusException(HttpStatus.NOT_FOUND)
        return mapOf("ticket" to sockets.issue(user.id, browserId))
    }
}

// The browser WebSocket API cannot attach a bearer header. Redeem a short-lived
// single-use ticket in the first frame, keeping credentials out of URL logs.
@Component
class BrowserSockets : TextWebSocketHandler() {
    private data class Ticket(val owner: UUID, val browser: UUID, val expires: Instant)
    private val tickets = ConcurrentHashMap<String, Ticket>()
    private val sessions = ConcurrentHashMap<WebSocketSession, Instant>()

    fun issue(owner: UUID, browser: UUID): String = UUID.randomUUID().toString().also {
        tickets[it] = Ticket(owner, browser, Instant.now().plusSeconds(30))
    }

    override fun afterConnectionEstablished(session: WebSocketSession) {
        session.setTextMessageSizeLimit(128)
        sessions[session] = Instant.now()
    }

    override fun handleTextMessage(session: WebSocketSession, message: TextMessage) {
        if ("owner" in session.attributes && message.payload in setOf("visible", "hidden")) {
            session.attributes["visible"] = message.payload == "visible"
            return
        }
        val ticket = tickets.remove(message.payload)
        if (ticket == null || ticket.expires < Instant.now() || "owner" in session.attributes) {
            session.close(CloseStatus.POLICY_VIOLATION)
            return
        }
        synchronized(session) {
            session.attributes["owner"] = ticket.owner
            session.attributes["browser"] = ticket.browser.toString()
            session.sendMessage(TextMessage("ready"))
        }
    }

    override fun afterConnectionClosed(session: WebSocketSession, status: CloseStatus) {
        sessions.remove(session)
    }

    // One banner per browser. Other visible tabs still refresh their local view.
    fun deliver(owner: UUID, browser: String, payload: String): Boolean {
        var delivered = false
        for (session in sessions.keys) {
            if (session.attributes["owner"] != owner || session.attributes["browser"] != browser ||
                session.attributes["visible"] != true || !session.isOpen) continue
            if (send(session, TextMessage(if (delivered) "sync" else payload))) delivered = true
        }
        return delivered
    }

    @Scheduled(fixedDelay = 25000)
    fun maintain() {
        val now = Instant.now()
        tickets.values.removeIf { it.expires < now }
        sessions.forEach { (session, opened) ->
            if (opened.plusSeconds(3600) < now || ("owner" !in session.attributes && opened.plusSeconds(10) < now)) {
                sessions.remove(session)
                runCatching { session.close() }
            } else if ("owner" in session.attributes) send(session, PingMessage())
        }
    }

    private fun send(session: WebSocketSession, message: WebSocketMessage<*>): Boolean {
        return runCatching { synchronized(session) { session.sendMessage(message) } }
            .onFailure {
                sessions.remove(session)
                runCatching { session.close() }
            }.isSuccess
    }
}
