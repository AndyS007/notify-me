package com.andyhuang.notifyme

import com.andyhuang.notifyme.cache.DeviceCache
import com.andyhuang.notifyme.cache.DeviceCacheEntry
import com.andyhuang.notifyme.controller.NotificationSyncController
import com.andyhuang.notifyme.controller.SyncPushItem
import com.andyhuang.notifyme.controller.SyncPushRequest
import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.filter.ClerkAuthFilter
import com.andyhuang.notifyme.repository.DeviceRepository
import com.andyhuang.notifyme.repository.UserRepository
import com.andyhuang.notifyme.service.ExpoPushMessage
import com.andyhuang.notifyme.service.ExpoPushService
import com.andyhuang.notifyme.service.NotificationRevisionService
import org.junit.jupiter.api.Test
import org.mockito.Mockito
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest
import org.springframework.context.annotation.Import
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@DataJpaTest(properties = ["spring.jpa.database-platform=org.hibernate.dialect.H2Dialect"])
@Import(NotificationSyncController::class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class NotificationForwardingTests @Autowired constructor(
    private val sync: NotificationSyncController,
    private val users: UserRepository,
    private val devices: DeviceRepository,
    private val transactions: PlatformTransactionManager,
) {
    @MockitoBean lateinit var cache: DeviceCache
    @MockitoBean lateinit var revisions: NotificationRevisionService
    @MockitoBean lateinit var pushes: ExpoPushService

    private fun setup(name: String): MockHttpServletRequest {
        val user = users.save(User(clerkUserId = name))
        val source = devices.save(Device(user = user, deviceId = "android", deviceName = null,
            brand = null, model = null, expoPushToken = null, osName = "Android", osVersion = null,
            appVersion = null))
        Mockito.`when`(cache.findByUserAndDeviceId(user, source.deviceId))
            .thenReturn(DeviceCacheEntry(source.id.toString(), source.deviceId, null, null, true))
        Mockito.`when`(cache.findPushTargets(user))
            .thenReturn(listOf(DeviceCacheEntry(UUID.randomUUID().toString(), "ios", "token", null, true)))
        return MockHttpServletRequest().apply {
            setAttribute(ClerkAuthFilter.USER_ATTRIBUTE, user)
        }
    }

    // The real HTTP request has an open persistence context. Supply one for
    // the direct controller call without wrapping the preceding push transaction.
    private fun pullIds(http: MockHttpServletRequest): List<String> =
        TransactionTemplate(transactions).execute {
            sync.pull(0, null, 200, http).body!!.items.map { it.id }
        }!!

    private fun item(timestamp: Long) = SyncPushItem(
        UUID.randomUUID().toString(), "android", "pkg", "App", "Title", "Text",
        timestamp, timestamp,
    )

    @Test
    fun `paused notifications are saved and pullable but never forwarded on retry`() {
        val http = setup("paused")
        val item = item(1).copy(suppressPush = true)
        Mockito.`when`(revisions.next()).thenReturn(1L)
        Mockito.`when`(revisions.peek()).thenReturn(1L)
        assertTrue(sync.push(SyncPushRequest(listOf(item)), http).body!!.results.single().accepted)
        assertEquals(item.id, pullIds(http).single())
        // Even retrying without the suppression flag must not fan out an existing row.
        sync.push(SyncPushRequest(listOf(item.copy(suppressPush = false))), http)
        Mockito.verifyNoInteractions(pushes)
    }

    @Test
    fun `mixed uploads sync all records and only forward resumed records`() {
        val http = setup("resumed")
        val paused = item(1).copy(suppressPush = true)
        val resumed = item(2) // Default false preserves existing clients' behavior.
        Mockito.`when`(revisions.next()).thenReturn(1L, 2L)
        Mockito.`when`(revisions.peek()).thenReturn(2L)
        val result = sync.push(SyncPushRequest(listOf(paused, resumed)), http).body!!
        assertTrue(result.results.all { it.accepted })
        assertEquals(listOf(paused.id, resumed.id), pullIds(http))
        Mockito.verify(pushes).sendAsync(listOf(ExpoPushMessage(
            to = "token", title = "App", body = "Title — Text",
            data = mapOf(
                "type" to "notification", "notificationId" to resumed.id,
                "packageName" to "pkg", "timestamp" to 2L, "revision" to 2L,
            ),
        )))
    }
}
