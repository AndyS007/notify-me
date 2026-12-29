package com.andyhuang.notifyme.controller

import com.andyhuang.notifyme.entity.AppIcon
import com.andyhuang.notifyme.repository.AppIconRepository
import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.media.Content
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.parameters.RequestBody as OpenApiBody
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus.*
import org.springframework.web.bind.annotation.*
import org.springframework.web.server.ResponseStatusException
import software.amazon.awssdk.core.sync.RequestBody
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.presigner.S3Presigner
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.time.Duration
import java.util.UUID
import javax.imageio.ImageIO
import javax.imageio.stream.MemoryCacheImageInputStream

private const val BUCKET = "uploads"
private const val MAX_BYTES = 262144
private val ttl = Duration.ofMinutes(5)
private val packagePattern = Regex("[A-Za-z][A-Za-z0-9_]*(?:[.][A-Za-z][A-Za-z0-9_]*)+")

@Schema(requiredProperties = ["canPublish"])
data class IconAccess(val downloadUrl: String? = null, val canPublish: Boolean = false)

@RestController
@RequestMapping("/app-icons/{pkg}")
@ConditionalOnProperty(name = ["AWS_ENDPOINT_URL_S3"])
class AppIconController(
    private val icons: AppIconRepository,
    private val storage: S3Client,
    private val signer: S3Presigner,
) {
    private fun checkPackage(pkg: String) {
        if (pkg.length > 255 || !packagePattern.matches(pkg)) throw ResponseStatusException(BAD_REQUEST)
    }

    @GetMapping
    fun lookup(@PathVariable pkg: String): IconAccess {
        checkPackage(pkg)
        val icon = icons.findById(pkg).orElse(null)
            ?: return IconAccess(canPublish = true)
        val download = signer.presignGetObject { request ->
            request.signatureDuration(ttl).getObjectRequest { it.bucket(BUCKET).key(icon.objectKey) }
        }
        return IconAccess(download.url().toString())
    }

    @Operation(
        requestBody = OpenApiBody(
            required = true,
            content = [Content(mediaType = "image/png", schema = Schema(type = "string", format = "binary"))],
        ),
    )
    @PostMapping(consumes = ["image/png"])
    @ResponseStatus(NO_CONTENT)
    fun upload(@PathVariable pkg: String, @Parameter(hidden = true) body: InputStream) {
        checkPackage(pkg)
        if (icons.existsById(pkg)) throw ResponseStatusException(CONFLICT)

        // Bound the read even for chunked requests without a Content-Length.
        val bytes = body.readNBytes(MAX_BYTES + 1)
        if (bytes.size > MAX_BYTES) throw ResponseStatusException(PAYLOAD_TOO_LARGE)
        val png = normalizeIcon(bytes)
        // Concurrent inserts must never write to the same object.
        val key = "app-icons/$pkg/${UUID.randomUUID()}.png"
        storage.putObject({ it.bucket(BUCKET).key(key).contentType("image/png") }, RequestBody.fromBytes(png))
        try {
            icons.saveAndFlush(AppIcon(pkg, key))
        } catch (e: DataIntegrityViolationException) {
            runCatching { storage.deleteObject { it.bucket(BUCKET).key(key) } }
            if (!icons.existsById(pkg)) throw e
            throw ResponseStatusException(CONFLICT)
        }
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
