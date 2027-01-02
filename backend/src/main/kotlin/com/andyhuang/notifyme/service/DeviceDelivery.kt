package com.andyhuang.notifyme.service

import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.entity.Notification
import com.andyhuang.notifyme.repository.DeviceRepository
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Service
import org.springframework.transaction.event.TransactionalEventListener
import java.util.UUID

// Snapshot the content before leaving the sync transaction. Never pass lazy
// notification/device associations across the async boundary.
data class NewNotifications(val owner: UUID, val messages: List<DeviceMessage>)

data class DeviceMessage(
    val origin: String,
    val title: String,
    val body: String,
    val data: Map<String, Any>,
) {
    companion object {
        fun from(n: Notification, origin: String) = DeviceMessage(
            origin,
            n.appName.ifBlank { n.title },
            when {
                n.appName.isNotBlank() && n.title.isNotBlank() && n.text.isNotBlank() -> "${n.title} — ${n.text}"
                n.text.isNotBlank() -> n.text
                else -> n.title
            },
            mapOf(
                "type" to "notification",
                "notificationId" to n.id.toString(),
                "packageName" to n.packageName,
                "timestamp" to n.timestamp,
                "revision" to n.revision,
            ),
        )
    }
}

data class Delivery(val device: Device, val messages: List<DeviceMessage>)

interface DeviceDelivery {
    fun supports(device: Device): Boolean
    fun deliver(owner: UUID, batch: List<Delivery>)
}

@Service
class NotificationFanOut(
    private val devices: DeviceRepository,
    private val channels: List<DeviceDelivery>,
) {
    @Async
    @TransactionalEventListener
    fun fanOut(event: NewNotifications) {
        val targets = devices.findByUserIdAndDeletedAtIsNullAndPushEnabledTrue(event.owner)
        for (channel in channels) {
            val batch = targets.filter(channel::supports).mapNotNull { device ->
                val messages = event.messages.filterNot { it.origin == device.deviceId }
                if (messages.isEmpty()) null else Delivery(device, messages)
            }
            if (batch.isNotEmpty()) channel.deliver(event.owner, batch)
        }
    }
}

@Service
class MobileDelivery(private val expo: ExpoPushService) : DeviceDelivery {
    override fun supports(device: Device) = device.platform != "web" && !device.expoPushToken.isNullOrBlank()

    override fun deliver(owner: UUID, batch: List<Delivery>) {
        expo.sendAsync(batch.flatMap { (device, messages) ->
            messages.map { ExpoPushMessage(requireNotNull(device.expoPushToken), it.title, it.body, it.data) }
        })
    }
}

@Service
class WebDelivery(
    private val sockets: BrowserSockets,
    private val push: BrowserPush,
) : DeviceDelivery {
    override fun supports(device: Device) = device.platform == "web"

    @Async
    override fun deliver(owner: UUID, batch: List<Delivery>) {
        // A bounded socket acknowledgement wait should not delay mobile delivery.
        val shownByBrowser = sockets.deliver(owner, batch.associate { it.device.deviceId to it.messages })
        for ((device, messages) in batch) {
            val shown = shownByBrowser[device.deviceId].orEmpty()
            val remaining = messages.filterNot { it.data["notificationId"].toString() in shown }
            if (remaining.isNotEmpty() && device.webPushEndpoint != null) {
                push.sendAsync(device, remaining)
            }
        }
    }
}
