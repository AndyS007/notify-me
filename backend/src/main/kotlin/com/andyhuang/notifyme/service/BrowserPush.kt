package com.andyhuang.notifyme.service

import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.filter.ClerkAuthFilter
import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.repository.DeviceRepository
import nl.martijndwars.webpush.Encoding
import nl.martijndwars.webpush.Notification
import nl.martijndwars.webpush.PushService
import org.apache.http.client.config.RequestConfig
import org.apache.http.impl.client.HttpClients
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.http.HttpStatus
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.*
import org.springframework.web.server.ResponseStatusException
import java.net.URI
import java.security.Security

data class WebPushRegistration(val endpoint: String, val p256dh: String, val auth: String) {
    fun validate() {
        if (!supportedEndpoint(endpoint) || !p256dh.matches(Regex("[A-Za-z0-9_-]{87}")) ||
            !auth.matches(Regex("[A-Za-z0-9_-]{22}"))) {
            throw ResponseStatusException(HttpStatus.BAD_REQUEST)
        }
    }
}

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
    private val devices: DeviceRepository,
    private val push: BrowserPush,
) {
    @GetMapping("/key")
    fun key() = mapOf("publicKey" to push.enabledKey)

    @DeleteMapping("/subscription")
    @Transactional
    fun remove(
        @RequestAttribute(ClerkAuthFilter.USER_ATTRIBUTE) user: User,
        @RequestHeader("X-Browser-Id") browserId: String,
    ) {
        devices.findByUserAndDeviceIdAndDeletedAtIsNull(user, browserId)?.clearWebPush()
    }
}

@Service
class BrowserPush(
    private val mapper: tools.jackson.databind.ObjectMapper,
    private val devices: DeviceRepository,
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
    fun sendAsync(device: Device, messages: List<DeviceMessage>) {
        val service = sender ?: return
        val endpoint = device.webPushEndpoint ?: return
        val key = device.webPushP256dh ?: return
        val auth = device.webPushAuth ?: return
        for (item in messages) {
            try {
                val message = Notification(endpoint, key, auth, pushPayload(mapper, item), 300)
                val status = http.execute(service.preparePost(message, Encoding.AES128GCM)).use {
                    it.statusLine.statusCode
                }
                when (status) {
                    404, 410 -> {
                        devices.clearExpiredSubscription(device.id, endpoint)
                        return
                    }
                    !in 200..299 -> log.warn("Web Push returned HTTP {}", status)
                }
            } catch (e: Exception) {
                log.warn("Web Push failed ({})", e.javaClass.simpleName)
            }
        }
    }
}

// Leave space for encryption overhead under the 4 KiB provider limit.
// Measure serialized UTF-8, including JSON escapes, and preserve code point boundaries.
internal fun pushPayload(mapper: tools.jackson.databind.ObjectMapper, item: DeviceMessage): ByteArray {
    var title = item.title
    var body = item.body
    while (true) {
        val bytes = mapper.writeValueAsBytes(mapOf(
            "notificationId" to item.data["notificationId"], "title" to title, "body" to body,
        ))
        if (bytes.size <= 3900) return bytes
        fun shorten(value: String): String {
            val count = value.codePointCount(0, value.length)
            return value.substring(0, value.offsetByCodePoints(0, count * 3 / 4)) + "…"
        }
        if (body.length >= title.length) body = shorten(body) else title = shorten(title)
    }
}
