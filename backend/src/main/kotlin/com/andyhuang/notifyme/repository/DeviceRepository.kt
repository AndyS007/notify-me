package com.andyhuang.notifyme.repository

import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.entity.User
import org.springframework.data.jpa.repository.JpaRepository
import java.util.UUID

interface DeviceRepository : JpaRepository<Device, UUID> {
    fun findByIdAndUserAndDeletedAtIsNull(id: UUID, user: User): Device?
    // Registration also finds deleted rows so it can restore the original identity.
    fun findByUserAndDeviceId(user: User, deviceId: String): Device?
    fun findByUserAndDeviceIdAndDeletedAtIsNull(user: User, deviceId: String): Device?
    fun findByUserAndDeletedAtIsNull(user: User): List<Device>
    fun findByUserIdAndDeletedAtIsNullAndPushEnabledTrue(userId: UUID): List<Device>
    fun findByWebPushEndpoint(endpoint: String): Device?

    @org.springframework.transaction.annotation.Transactional
    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("""
        update Device d set d.webPushEndpoint = null, d.webPushP256dh = null, d.webPushAuth = null
        where d.id = ?1 and d.webPushEndpoint = ?2
    """)
    fun clearExpiredSubscription(id: UUID, endpoint: String): Int
}
