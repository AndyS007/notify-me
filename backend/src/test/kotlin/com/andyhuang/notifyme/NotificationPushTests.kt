package com.andyhuang.notifyme

import com.andyhuang.notifyme.cache.DeviceCache
import com.andyhuang.notifyme.cache.DeviceCacheEntry
import com.andyhuang.notifyme.controller.NotificationSyncController
import com.andyhuang.notifyme.controller.SyncPushItem
import com.andyhuang.notifyme.controller.SyncPushRequest
import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.entity.Notification
import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.filter.ClerkAuthFilter
import com.andyhuang.notifyme.repository.DeviceRepository
import com.andyhuang.notifyme.repository.NotificationRepository
import com.andyhuang.notifyme.repository.UserRepository
import com.andyhuang.notifyme.service.ExpoPushMessage
import com.andyhuang.notifyme.service.ExpoPushService
import com.andyhuang.notifyme.service.NotificationRevisionService
import org.junit.jupiter.api.Test
import org.mockito.Mockito.`when`
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest
import org.springframework.context.annotation.Import
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionTemplate
import java.time.Instant
import java.util.UUID
import kotlin.test.*

@DataJpaTest(properties = ["spring.jpa.database-platform=org.hibernate.dialect.H2Dialect"])
@Import(NotificationSyncController::class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class NotificationPushTests @Autowired constructor(
    private val sync: NotificationSyncController,
    private val users: UserRepository,
    private val devices: DeviceRepository,
    private val notifications: NotificationRepository,
    transactionManager: PlatformTransactionManager,
) {
    @MockitoBean lateinit var cache: DeviceCache
    @MockitoBean lateinit var revisions: NotificationRevisionService
    @MockitoBean lateinit var pushes: ExpoPushService
    private val transaction = TransactionTemplate(transactionManager)

    private fun request(user: User) = MockHttpServletRequest().apply {
        setAttribute(ClerkAuthFilter.USER_ATTRIBUTE, user)
    }

    private fun device(user: User) = devices.save(
        Device(user = user, deviceId = "phone", deviceName = null, brand = null,
            model = null, expoPushToken = null, osName = null, osVersion = null, appVersion = null)
    )

    private fun preparePush(user: User, device: Device, id: UUID): SyncPushRequest {
        `when`(cache.findByUserAndDeviceId(user, device.deviceId)).thenReturn(
            DeviceCacheEntry(device.id.toString(), device.deviceId, null, "android", true)
        )
        `when`(cache.findPushTargets(user)).thenReturn(listOf(
            DeviceCacheEntry(UUID.randomUUID().toString(), "receiver", "ExpoPushToken[test]", "ios", true)
        ))
        `when`(revisions.next()).thenReturn(42L)
        return SyncPushRequest(listOf(SyncPushItem(
            id.toString(), device.deviceId, "chat", "Chat", "Title", "Body", 100, 100,
        )))
    }

    @Test
    fun `push is dispatched only after commit and its record can then be fetched`() {
        val user = users.save(User(clerkUserId = "push-commit"))
        val id = UUID.randomUUID()
        val push = preparePush(user, device(user), id)

        transaction.executeWithoutResult {
            assertEquals(200, sync.push(push, request(user)).statusCode.value())
            verifyNoInteractions(pushes)
        }

        verify(pushes).sendAsync(listOf(ExpoPushMessage(
            to = "ExpoPushToken[test]", title = "Chat", body = "Title — Body",
            data = mapOf(
                "type" to "notification", "notificationId" to id.toString(),
                "packageName" to "chat", "timestamp" to 100L, "revision" to 42L,
            ),
        )))
        val row = sync.pullOne(id, request(user)).body!!
        assertEquals(id.toString(), row.id)
        assertEquals("phone", row.deviceId)
        assertEquals("Body", row.text)
        assertEquals(42L, row.revision)
    }

    @Test
    fun `rollback does not dispatch a push`() {
        val user = users.save(User(clerkUserId = "push-rollback"))
        val id = UUID.randomUUID()
        val push = preparePush(user, device(user), id)

        transaction.executeWithoutResult { status ->
            assertEquals(200, sync.push(push, request(user)).statusCode.value())
            verifyNoInteractions(pushes)
            status.setRollbackOnly()
        }

        verifyNoInteractions(pushes)
        assertEquals(404, sync.pullOne(id, request(user)).statusCode.value())
    }

    @Test
    fun `targeted pull is owner scoped and returns tombstones for reconciliation`() {
        val user = users.save(User(clerkUserId = "push-owner"))
        val other = users.save(User(clerkUserId = "push-other"))
        val row = notifications.save(Notification(
            id = UUID.randomUUID(), user = user, device = device(user),
            packageName = "sms", appName = "SMS", title = "Sender", text = "Body",
            timestamp = 100, revision = 43, updatedAt = Instant.ofEpochMilli(200),
            deletedAt = Instant.ofEpochMilli(200),
        ))

        assertEquals(404, sync.pullOne(row.id, request(other)).statusCode.value())
        assertEquals(404, sync.pullOne(UUID.randomUUID(), request(user)).statusCode.value())
        assertEquals(200L, sync.pullOne(row.id, request(user)).body!!.deletedAt)
    }
}
