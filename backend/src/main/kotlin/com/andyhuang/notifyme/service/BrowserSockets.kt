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
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import tools.jackson.databind.ObjectMapper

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
class BrowserSockets(private val mapper: ObjectMapper) : TextWebSocketHandler() {
    private data class Ticket(val owner: UUID, val browser: UUID, val expires: Instant)
    private val tickets = ConcurrentHashMap<String, Ticket>()
    private val sessions = ConcurrentHashMap<WebSocketSession, Instant>()
    private data class PendingDelivery(
        val session: WebSocketSession,
        val expected: Set<String>,
        val shown: MutableSet<String> = ConcurrentHashMap.newKeySet(),
        val finished: CountDownLatch = CountDownLatch(1),
    )
    private val pending = ConcurrentHashMap<String, PendingDelivery>()

    fun issue(owner: UUID, browser: UUID): String = UUID.randomUUID().toString().also {
        tickets[it] = Ticket(owner, browser, Instant.now().plusSeconds(30))
    }

    override fun afterConnectionEstablished(session: WebSocketSession) {
        session.setTextMessageSizeLimit(128)
        sessions[session] = Instant.now()
    }

    override fun handleTextMessage(session: WebSocketSession, message: TextMessage) {
        if ("owner" in session.attributes) {
            when (message.payload) {
                "visible-system", "visible", "hidden" -> {
                    session.attributes["visible"] = message.payload != "hidden"
                    session.attributes["systemNotifications"] = message.payload == "visible-system"
                    return
                }
            }
            val parts = message.payload.split(':')
            if (parts.size == 3 && parts[0] == "shown") {
                val delivery = pending[parts[1]]
                if (delivery != null && delivery.session === session && parts[2] in delivery.expected) {
                    delivery.shown.add(parts[2])
                }
                // Ignore acknowledgements that arrive after the fallback deadline.
                return
            }
            if (parts.size == 2 && parts[0] == "done") {
                val delivery = pending[parts[1]]
                if (delivery != null && delivery.session === session) delivery.finished.countDown()
                return
            }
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
            // Older clients ignore this object; newer clients know they can
            // advertise system notification capability and acknowledge delivery.
            session.sendMessage(TextMessage("""{"systemNotifications":true}"""))
        }
    }

    override fun afterConnectionClosed(session: WebSocketSession, status: CloseStatus) {
        sessions.remove(session)
        pending.values.filter { it.session === session }.forEach { it.finished.countDown() }
    }

    // Select one notification-capable tab per browser. All other visible
    // tabs only refresh. A socket send is not proof the OS notification was
    // displayed: fall back to Web Push for each unacknowledged message.
    fun deliver(owner: UUID, batches: Map<String, List<DeviceMessage>>): Map<String, Set<String>> {
        val offered = mutableMapOf<String, Pair<String, PendingDelivery>>()
        try {
            for ((browser, messages) in batches) {
                val visible = sessions.keys.filter { session ->
                    session.attributes["owner"] == owner && session.attributes["browser"] == browser &&
                        session.attributes["visible"] == true && session.isOpen
                }
                val target = visible.firstOrNull { it.attributes["systemNotifications"] == true }
                visible.filter { it !== target }.forEach { send(it, TextMessage("sync")) }
                if (target == null) continue

                val id = UUID.randomUUID().toString()
                val payload = mapper.writeValueAsString(mapOf("deliveryId" to id, "notifications" to messages))
                val delivery = PendingDelivery(target, messages.map { it.data.getValue("notificationId").toString() }.toSet())
                pending[id] = delivery
                offered[browser] = id to delivery
                if (!send(target, TextMessage(payload))) delivery.finished.countDown()
            }

            // Send all browser batches first, then wait against a shared
            // deadline. A suspended tab cannot add two seconds per device.
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(2)
            return offered.mapValues { (_, offer) ->
                val delivery = offer.second
                try {
                    delivery.finished.await((deadline - System.nanoTime()).coerceAtLeast(0), TimeUnit.NANOSECONDS)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                }
                delivery.shown.toSet()
            }
        } finally {
            offered.values.forEach { pending.remove(it.first) }
        }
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
