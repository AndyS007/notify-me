package com.andyhuang.notifyme.cache

import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.repository.DeviceRepository
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import tools.jackson.databind.ObjectMapper
import java.time.Duration
import java.util.UUID

// Origin lookup only. Read delivery settings fresh after each committed batch.
data class DeviceCacheEntry(val id: String)

@Service
class DeviceCache(
    private val redis: StringRedisTemplate,
    private val deviceRepository: DeviceRepository,
    private val objectMapper: ObjectMapper,
    @Value("\${cache.device.ttl-seconds:86400}") private val ttlSeconds: Long,
) {
    private val log = LoggerFactory.getLogger(DeviceCache::class.java)

    fun findByUserAndDeviceId(user: User, deviceId: String): DeviceCacheEntry? {
        val key = deviceKey(user.id, deviceId)
        safeGet(key)?.let { json ->
            runCatching { objectMapper.readValue(json, DeviceCacheEntry::class.java) }
                .getOrNull()
                ?.let { return it }
        }
        val device = deviceRepository.findByUserAndDeviceIdAndDeletedAtIsNull(user, deviceId) ?: return null
        val entry = DeviceCacheEntry(device.id.toString())
        safeSet(key, entry)
        return entry
    }

    fun invalidateForDevice(userId: UUID, deviceId: String) {
        safeDelete(deviceKey(userId, deviceId))
    }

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

    private fun safeDelete(key: String) {
        try {
            redis.delete(key)
        } catch (e: Exception) {
            log.debug("Redis DEL failed for {}: {}", key, e.message)
        }
    }

    private fun deviceKey(userId: UUID, deviceId: String) = "device-ref:$userId:$deviceId"
}
