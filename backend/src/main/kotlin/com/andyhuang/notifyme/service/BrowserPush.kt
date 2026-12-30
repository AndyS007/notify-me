package com.andyhuang.notifyme.service

import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.filter.ClerkAuthFilter
import jakarta.persistence.*
import nl.martijndwars.webpush.Encoding
import nl.martijndwars.webpush.Notification
import nl.martijndwars.webpush.PushService
import org.apache.http.client.config.RequestConfig
import org.apache.http.impl.client.HttpClients
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.http.HttpStatus
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.event.TransactionalEventListener
import org.springframework.web.bind.annotation.*
import org.springframework.web.server.ResponseStatusException
import java.net.URI
import java.security.Security
import java.util.UUID

@Entity
@Table(name = "browser_subscriptions", indexes = [Index(columnList = "owner")])
class BrowserSubscription(
    @Id val id: UUID = UUID.randomUUID(),
    val owner: UUID,
    val deviceId: String,
    @Column(unique = true, length = 2048) val endpoint: String,
    val p256dh: String,
    val auth: String,
)

interface BrowserSubscriptions : JpaRepository<BrowserSubscription, UUID> {
    @org.springframework.data.jpa.repository.Query("""
        select s from BrowserSubscription s where s.owner = ?1 and exists (
            select d.id from Device d where d.user.id = s.owner and d.deviceId = s.deviceId
            and d.deletedAt is null and d.pushEnabled = true
        )
    """)
    fun activeFor(owner: UUID): List<BrowserSubscription>
    fun findByEndpoint(endpoint: String): BrowserSubscription?
    fun deleteByOwnerAndEndpoint(owner: UUID, endpoint: String)
}

data class PushKeys(val p256dh: String, val auth: String)
data class SubscriptionRequest(val endpoint: String, val keys: PushKeys, val deviceId: String)

// Never POST to arbitrary client-supplied URLs, including via redirects.
internal fun supportedEndpoint(value: String): Boolean = runCatching {
    val uri = URI(value)
    val host = uri.host ?: return false
    value.length <= 2048 && uri.scheme == "https" && uri.port == -1 &&
        uri.rawAuthority == host && uri.fragment == null && uri.path.length > 1 &&
        (host in setOf("fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com") ||
            host.endsWith(".notify.windows.com") || host.endsWith(".push.apple.com"))
}.getOrDefault(false)

@RestController
@RequestMapping("/browser")
class BrowserPushController(
    private val subscriptions: BrowserSubscriptions,
    private val push: BrowserPush,
) {
    @GetMapping("/key")
    fun key() = mapOf("publicKey" to push.enabledKey)

    @PutMapping("/subscription")
    @Transactional
    fun register(
        @RequestAttribute(ClerkAuthFilter.USER_ATTRIBUTE) user: User,
        @RequestBody request: SubscriptionRequest,
    ) {
        if (push.enabledKey.isEmpty()) throw ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE)
        val (endpoint, keys) = request
        if (request.deviceId.isBlank() || !supportedEndpoint(endpoint) || !keys.p256dh.matches(Regex("[A-Za-z0-9_-]{87}")) ||
            !keys.auth.matches(Regex("[A-Za-z0-9_-]{22}"))) {
            throw ResponseStatusException(HttpStatus.BAD_REQUEST)
        }
        val existing = subscriptions.findByEndpoint(endpoint)
        if (existing != null && existing.owner != user.id) throw ResponseStatusException(HttpStatus.CONFLICT)
        subscriptions.save(
            BrowserSubscription(
                existing?.id ?: UUID.randomUUID(), user.id, request.deviceId,
                endpoint, keys.p256dh, keys.auth,
            )
        )
    }

    @DeleteMapping("/subscription")
    @Transactional
    fun remove(
        @RequestAttribute(ClerkAuthFilter.USER_ATTRIBUTE) user: User,
        @RequestBody request: SubscriptionRequest,
    ) = subscriptions.deleteByOwnerAndEndpoint(user.id, request.endpoint)
}

@Service
class BrowserPush(
    private val sockets: BrowserSockets,
    private val subscriptions: BrowserSubscriptions,
    @Value("\${VAPID_PUBLIC_KEY:}") publicKey: String,
    @Value("\${VAPID_PRIVATE_KEY:}") privateKey: String,
    @Value("\${VAPID_SUBJECT:}") subject: String,
) {
    private val log = LoggerFactory.getLogger(javaClass)
    private val sender = if (listOf(publicKey, privateKey, subject).all { it.isNotBlank() }) {
        Security.addProvider(BouncyCastleProvider())
        PushService(publicKey, privateKey, subject)
    } else null
    val enabledKey = if (sender == null) "" else publicKey
    private val http = HttpClients.custom().disableRedirectHandling()
        .setDefaultRequestConfig(RequestConfig.custom().setConnectTimeout(5000)
            .setConnectionRequestTimeout(5000).setSocketTimeout(10000).build()).build()

    @Async
    @TransactionalEventListener
    fun deliver(event: BrowserUpdate) {
        val service = sender ?: return
        for (target in subscriptions.activeFor(event.userId)) {
            if (sockets.isVisible(event.userId, target.deviceId)) continue
            try {
                val message = Notification(target.endpoint, target.p256dh, target.auth, "sync".toByteArray(), 300)
                val status = http.execute(service.preparePost(message, Encoding.AES128GCM)).use {
                    it.statusLine.statusCode
                }
                when (status) {
                    404, 410 -> subscriptions.deleteById(target.id)
                    !in 200..299 -> log.warn("Web Push returned HTTP {}", status)
                }
            } catch (e: Exception) {
                log.warn("Web Push failed ({})", e.javaClass.simpleName)
            }
        }
    }
}
