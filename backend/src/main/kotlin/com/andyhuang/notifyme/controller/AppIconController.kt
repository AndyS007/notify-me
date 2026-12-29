package com.andyhuang.notifyme.controller

import com.andyhuang.notifyme.entity.AppIcon
import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.repository.AppIconRepository
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus.*
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.web.bind.annotation.*
import org.springframework.web.server.ResponseStatusException
import software.amazon.awssdk.core.sync.RequestBody
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.presigner.S3Presigner
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.time.Duration
import java.util.UUID
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream

private const val BUCKET = "uploads"
private const val MAX_BYTES = 262144
private val ttl = Duration.ofMinutes(5)
private val packagePattern = Regex("[A-Za-z][A-Za-z0-9_]*(?:[.][A-Za-z][A-Za-z0-9_]*)+")

data class IconAccess(val downloadUrl: String? = null, val canPublish: Boolean = false)
data class IconUpload(val id: UUID, val uploadUrl: String)

@RestController
@RequestMapping("/app-icons/{pkg}")
@ConditionalOnProperty(name = ["AWS_ENDPOINT_URL_S3"])
class AppIconController(
    private val icons: AppIconRepository,
    private val storage: S3Client,
    private val signer: S3Presigner,
    @Value("\${ICON_PUBLISHER_CLERK_ID:}") private val publisher: String,
) {
    private fun checkPackage(pkg: String) {
        if (pkg.length > 255 || !packagePattern.matches(pkg)) throw ResponseStatusException(BAD_REQUEST)
    }

    private fun checkPublisher(pkg: String, user: User) {
        checkPackage(pkg)
        if (publisher.isBlank() || user.clerkUserId != publisher) throw ResponseStatusException(FORBIDDEN)
        if (icons.existsById(pkg)) throw ResponseStatusException(CONFLICT)
    }

    @GetMapping
    fun lookup(@PathVariable pkg: String, @AuthenticationPrincipal user: User): IconAccess {
        checkPackage(pkg)
        val icon = icons.findById(pkg).orElse(null)
            ?: return IconAccess(canPublish = publisher.isNotBlank() && user.clerkUserId == publisher)
        val download = signer.presignGetObject { request ->
            request.signatureDuration(ttl).getObjectRequest { it.bucket(BUCKET).key(icon.objectKey) }
        }
        return IconAccess(download.url().toString())
    }

    @PostMapping("/upload")
    fun prepare(@PathVariable pkg: String, @AuthenticationPrincipal user: User): IconUpload {
        checkPublisher(pkg, user)
        val id = UUID.randomUUID()
        val upload = signer.presignPutObject { request ->
            request.signatureDuration(ttl).putObjectRequest {
                it.bucket(BUCKET).key("pending-icons/$pkg/$id").contentType("image/png")
            }
        }
        return IconUpload(id, upload.url().toString())
    }

    @PostMapping("/upload/{id}")
    @ResponseStatus(NO_CONTENT)
    fun publish(@PathVariable pkg: String, @PathVariable id: UUID, @AuthenticationPrincipal user: User) {
        checkPublisher(pkg, user)
        val pending = "pending-icons/$pkg/$id"
        try {
            val bytes = storage.getObject { it.bucket(BUCKET).key(pending) }
                .use { it.readNBytes(MAX_BYTES + 1) }
            val png = normalizeIcon(bytes)
            // Never publish a key that a still-valid PUT URL can overwrite.
            val key = "app-icons/$pkg/${UUID.randomUUID()}.png"
            storage.putObject({ it.bucket(BUCKET).key(key).contentType("image/png") }, RequestBody.fromBytes(png))
            try {
                icons.saveAndFlush(AppIcon(pkg, key))
            } catch (e: DataIntegrityViolationException) {
                // Another device may have published while this upload was in progress.
                remove(key)
                if (!icons.existsById(pkg)) throw e
            }
        } finally {
            remove(pending)
        }
    }

    private fun remove(key: String) {
        runCatching { storage.deleteObject { it.bucket(BUCKET).key(key) } }
    }
}

internal fun normalizeIcon(bytes: ByteArray): ByteArray {
    fun invalid(): Nothing = throw ResponseStatusException(BAD_REQUEST, "Invalid icon")
    if (bytes.size > MAX_BYTES) invalid()
    val reader = ImageIO.getImageReadersByFormatName("png").next()
    try {
        MemoryCacheImageInputStream(bytes.inputStream()).use { input ->
            reader.setInput(input, true, true)
            if (reader.getWidth(0) !in 1..512 || reader.getHeight(0) !in 1..512) invalid()
            val source = reader.read(0)
            val image = BufferedImage(128, 128, BufferedImage.TYPE_INT_ARGB)
            val graphics = image.createGraphics()
            try {
                graphics.drawImage(source, 0, 0, 128, 128, null)
            } finally {
                graphics.dispose()
            }
            return ByteArrayOutputStream().also { ImageIO.write(image, "png", it) }.toByteArray()
        }
    } catch (_: IOException) {
        invalid()
    } finally {
        reader.dispose()
    }
}
