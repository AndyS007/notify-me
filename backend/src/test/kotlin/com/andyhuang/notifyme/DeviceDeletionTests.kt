package com.andyhuang.notifyme

import com.andyhuang.notifyme.cache.DeviceCache
import com.andyhuang.notifyme.controller.*
import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.entity.Notification
import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.filter.ClerkAuthFilter
import com.andyhuang.notifyme.repository.DeviceRepository
import com.andyhuang.notifyme.repository.NotificationRepository
import com.andyhuang.notifyme.repository.UserRepository
import com.andyhuang.notifyme.service.*
import org.junit.jupiter.api.Test
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest
import org.springframework.context.annotation.Import
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.util.UUID
import kotlin.test.*

@DataJpaTest(properties = ["spring.jpa.database-platform=org.hibernate.dialect.H2Dialect"])
@Import(DeviceController::class, NotificationSyncController::class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class DeviceDeletionTests @Autowired constructor(
    private val controller: DeviceController,
    private val sync: NotificationSyncController,
    private val users: UserRepository,
    private val devices: DeviceRepository,
    private val notifications: NotificationRepository,
) {
    @MockitoBean lateinit var cache: DeviceCache
    @MockitoBean lateinit var revisions: NotificationRevisionService
    @MockitoBean lateinit var pushes: ExpoPushService

    private fun request(user: User) = MockHttpServletRequest().apply {
        setAttribute(ClerkAuthFilter.USER_ATTRIBUTE, user)
    }

    private fun register(user: User) = devices.save(
        Device(user = user, deviceId = "phone", deviceName = null, brand = null,
            model = null, expoPushToken = "token", osName = null, osVersion = null, appVersion = null)
    )

    @Test
    fun `web registration and delivery share mobile ownership, mute and delete rules`() {
        val user = users.save(User(clerkUserId = "fanout"))
        val http = request(user)
        val phone = register(user)
        val browserId = UUID.randomUUID().toString()
        val subscription = WebPushRegistration("https://fcm.googleapis.com/push/example", "A".repeat(87), "B".repeat(22))
        val web = RegisterDeviceRequest(browserId, "Browser", null, null, null, null, null,
            platform = "web", webPush = subscription)
        val id = UUID.fromString(controller.registerDevice(web, http).body!!.id)
        val other = users.save(User(clerkUserId = "another-owner"))
        assertEquals(409, controller.registerDevice(web, request(other)).statusCode.value())
        assertEquals(subscription.endpoint, devices.findById(id).orElseThrow().webPushEndpoint)

        val received = mutableListOf<Delivery>()
        val collector = object : DeviceDelivery {
            override fun supports(device: Device) = true
            override fun deliver(owner: UUID, batch: List<Delivery>) { received.addAll(batch) }
        }
        val fanOut = NotificationFanOut(devices, listOf(collector))
        val row = Notification(
            id = UUID.randomUUID(), user = user, device = phone, packageName = "pkg",
            appName = "Mail", title = "Alice", text = "Hello", timestamp = 1,
        )
        val message = DeviceMessage.from(row, phone.deviceId)
        assertEquals("Mail", message.title)
        assertEquals("Alice — Hello", message.body)
        val fromBrowser = message.copy(origin = browserId)
        fanOut.fanOut(NewNotifications(user.id, listOf(message, fromBrowser)))
        assertEquals(mapOf(browserId to listOf(message), "phone" to listOf(fromBrowser)),
            received.associate { it.device.deviceId to it.messages })

        received.clear()
        controller.updateDevice(id, UpdateDeviceRequest(false), http)
        controller.registerDevice(web, http)
        fanOut.fanOut(NewNotifications(user.id, listOf(message)))
        assertTrue(received.isEmpty())
        controller.updateDevice(id, UpdateDeviceRequest(true), http)
        fanOut.fanOut(NewNotifications(user.id, listOf(message)))
        assertEquals(browserId, received.single().device.deviceId)
        controller.deleteDevice(id, http)
        assertNull(devices.findById(id).orElseThrow().webPushEndpoint)
        assertEquals(0, devices.clearExpiredSubscription(id, subscription.endpoint))
    }

    @Test
    fun `only the owner can delete a registration`() {
        val owner = users.save(User(clerkUserId = "owner"))
        val other = users.save(User(clerkUserId = "other"))
        val device = register(owner)
        assertEquals(404, controller.deleteDevice(device.id, request(other)).statusCode.value())
        assertNull(devices.findById(device.id).orElseThrow().deletedAt)
        verifyNoInteractions(cache)
    }

    @Test
    fun `soft delete preserves syncable history and rejects new records from removed device`() {
        val owner = users.save(User(clerkUserId = "history"))
        val device = register(owner)
        val http = request(owner)
        val row = notifications.save(Notification(
            id = UUID.randomUUID(), user = owner, device = device, packageName = "pkg",
            appName = "App", title = "Title", text = "Text", timestamp = 1,
        ))

        assertEquals(204, controller.deleteDevice(device.id, http).statusCode.value())
        val removed = devices.findById(device.id).orElseThrow()
        assertNotNull(removed.deletedAt)
        assertNull(removed.expoPushToken)
        assertTrue(controller.listDevices(http).body!!.isEmpty())
        assertNull(devices.findByUserAndDeviceIdAndDeletedAtIsNull(owner, device.deviceId))
        assertTrue(devices.findByUserIdAndDeletedAtIsNullAndPushEnabledTrue(owner.id).isEmpty())
        assertEquals(404, controller.updateDevice(device.id, UpdateDeviceRequest(false), http).statusCode.value())
        verify(cache).invalidateForDevice(owner.id, device.deviceId)
        assertEquals(404, controller.deleteDevice(device.id, http).statusCode.value())
        val history = notifications.findById(row.id).orElseThrow()
        assertEquals(device.id, history.device.id)

        val item = SyncPushItem(row.id.toString(), device.deviceId, "pkg", "App",
            "Edited", "Text", 1, row.updatedAt.toEpochMilli() + 1000)
        val mixed = SyncPushRequest(listOf(item, item.copy(id = UUID.randomUUID().toString())))
        assertEquals(422, sync.push(mixed, http).statusCode.value())
        assertEquals("Title", notifications.findById(row.id).orElseThrow().title)
        assertEquals(200, sync.push(SyncPushRequest(listOf(item)), http).statusCode.value())
        assertEquals("Edited", notifications.findById(row.id).orElseThrow().title)

        val registration = RegisterDeviceRequest(device.deviceId, null, null, null, null, null, null)
        controller.registerDevice(registration, http)
        val restored = controller.listDevices(http).body!!.single()
        assertEquals(device.id.toString(), restored.id)
        assertNull(restored.expoPushToken)
    }
}
