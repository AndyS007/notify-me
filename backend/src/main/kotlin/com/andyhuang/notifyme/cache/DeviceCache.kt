package com.andyhuang.notifyme.cache

import com.andyhuang.notifyme.entity.Device
import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.repository.DeviceRepository
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.ObjectMapper
import java.time.Duration
import java.util.UUID

/**
 * Minimal projection of [Device] used on the sync push hot path. Carries
 * just enough to satisfy the fan-out logic (filter by `deviceId`, build the
 * Expo message from `expoPushToken`) and to reconstruct a JPA reference for
 * the FK assignment on a Notification.
 */
data class DeviceCacheEntry(
    val id: String,
    val deviceId: String,
    val expoPushToken: String?,
    val platform: String?,
    val pushEnabled: Boolean,
)

/**
 * Caches the two device lookups that run on every `/sync/notifications`
 * POST:
 *
 *  - `findByUserAndDeviceId` — one lookup per unique device referenced in
 *    a batch, used to set the Notification's FK.
 *  - `findByUserAndDeletedAtIsNullAndExpoPushTokenIsNotNullAndPushEnabledTrue` — the fan-out
 *    target list, rebuilt for every push even though device rows almost
 *    never change.
 *
 * DeviceController evicts both entries on registration, update and deletion.
 */
@Service
class DeviceCache(
    private val redis: StringRedisTemplate,
    private val deviceRepository: DeviceRepository,
    private val objectMapper: ObjectMapper,
    @Value("\${cache.device.ttl-seconds:86400}") private val ttlSeconds: Long,
) {
    private val log = LoggerFactory.getLogger(DeviceCache::class.java)
    private val entryListType = object : TypeReference<List<DeviceCacheEntry>>() {}

    fun findByUserAndDeviceId(user: User, deviceId: String): DeviceCacheEntry? {
        val key = deviceKey(user.id, deviceId)
        safeGet(key)?.let { json ->
            runCatching { objectMapper.readValue(json, DeviceCacheEntry::class.java) }
                .getOrNull()
                ?.let { return it }
        }
        val device = deviceRepository.findByUserAndDeviceIdAndDeletedAtIsNull(user, deviceId) ?: return null
        val entry = device.toCacheEntry()
        safeSet(key, entry)
        return entry
    }

    fun findPushTargets(user: User): List<DeviceCacheEntry> {
        val key = pushTargetsKey(user.id)
        safeGet(key)?.let { json ->
            runCatching { objectMapper.readValue(json, entryListType) }
                .getOrNull()
                ?.let { return it }
        }
        val devices = deviceRepository
            .findByUserAndDeletedAtIsNullAndExpoPushTokenIsNotNullAndPushEnabledTrue(user)
        val entries = devices.map { it.toCacheEntry() }
        safeSetList(key, entries)
        return entries
    }

    fun invalidateForDevice(userId: UUID, deviceId: String) {
        safeDelete(deviceKey(userId, deviceId))
        safeDelete(pushTargetsKey(userId))
    }

    private fun Device.toCacheEntry() = DeviceCacheEntry(
        id = id.toString(),
        deviceId = deviceId,
        expoPushToken = expoPushToken,
        platform = platform,
        pushEnabled = pushEnabled,
    )

    private fun safeGet(key: String): String? = try {
        redis.opsForValue().get(key)
    } catch (e: Exception) {
        log.debug("Redis GET failed for {}: {}", key, e.message)
        null
    }

    private fun safeSet(key: String, entry: DeviceCacheEntry) {
        try {
            redis.opsForValue().set(
                key,
                objectMapper.writeValueAsString(entry),
                Duration.ofSeconds(ttlSeconds),
            )
        } catch (e: Exception) {
            log.debug("Redis SET failed for {}: {}", key, e.message)
        }
    }

    private fun safeSetList(key: String, entries: List<DeviceCacheEntry>) {
        try {
            redis.opsForValue().set(
                key,
                objectMapper.writeValueAsString(entries),
                Duration.ofSeconds(ttlSeconds),
            )
        } catch (e: Exception) {
            log.debug("Redis SET failed for {}: {}", key, e.message)
        }
    }

    private fun safeDelete(key: String) {
        try {
            redis.delete(key)
        } catch (e: Exception) {
            log.debug("Redis DEL failed for {}: {}", key, e.message)
        }
    }

    private fun deviceKey(userId: UUID, deviceId: String) = "device:$userId:$deviceId"
    private fun pushTargetsKey(userId: UUID) = "push-targets:$userId"
}
