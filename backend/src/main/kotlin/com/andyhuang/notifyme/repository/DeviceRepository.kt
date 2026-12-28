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
    fun findByUserAndDeletedAtIsNullAndExpoPushTokenIsNotNullAndPushEnabledTrue(user: User): List<Device>
}
