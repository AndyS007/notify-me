package com.andyhuang.notifyme.cache

import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.repository.UserRepository
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.stereotype.Service
import java.time.Duration
import java.util.UUID

/**
 * Caches the `clerkUserId -> userId` mapping so the per-request auth filter
 * doesn't hammer Postgres on every API call.
 *
 * Only the UUID is cached — the returned [User] is a transient instance
 * carrying just `id` and `clerkUserId`, which is enough for downstream
 * repositories that use the user as a query parameter (they read `user.id`
 * only). Nothing here is ever flushed back to the DB.
 */
@Service
class UserCache(
    private val redis: StringRedisTemplate,
    private val userRepository: UserRepository,
    @Value("\${cache.user.ttl-seconds:3600}") private val ttlSeconds: Long,
) {
    private val log = LoggerFactory.getLogger(UserCache::class.java)

    fun getOrLoad(clerkUserId: String): User {
        val key = key(clerkUserId)
        safeGet(key)?.let { cached ->
            runCatching { UUID.fromString(cached) }.getOrNull()?.let { id ->
                return User(id = id, clerkUserId = clerkUserId)
            }
        }
        val user = userRepository.findByClerkUserId(clerkUserId)
            ?: userRepository.save(User(clerkUserId = clerkUserId))
        safeSet(key, user.id.toString())
        return user
    }

    private fun safeGet(key: String): String? = try {
        redis.opsForValue().get(key)
    } catch (e: Exception) {
        log.debug("Redis GET failed for {}: {}", key, e.message)
        null
    }

    private fun safeSet(key: String, value: String) {
        try {
            redis.opsForValue().set(key, value, Duration.ofSeconds(ttlSeconds))
        } catch (e: Exception) {
            log.debug("Redis SET failed for {}: {}", key, e.message)
        }
    }

    private fun key(clerkUserId: String) = "user:by-clerk:$clerkUserId"
}
