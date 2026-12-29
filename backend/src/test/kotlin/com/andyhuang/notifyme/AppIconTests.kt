package com.andyhuang.notifyme

import com.andyhuang.notifyme.controller.AppIconController
import com.andyhuang.notifyme.controller.normalizeIcon
import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.repository.AppIconRepository
import org.mockito.Mockito.*
import org.springframework.http.HttpStatus
import org.springframework.web.server.ResponseStatusException
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.presigner.S3Presigner
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.util.UUID
import javax.imageio.ImageIO
import kotlin.test.*

class AppIconTests {
    private val icons = mock(AppIconRepository::class.java)
    private val storage = mock(S3Client::class.java)
    private val signer = mock(S3Presigner::class.java)
    private val controller = AppIconController(icons, storage, signer, "owner")
    private val owner = User(clerkUserId = "owner")
    private val other = User(clerkUserId = "other")
    private val pkg = "com.example.chat"

    @Test
    fun onlyPublisherCanStartOrFinishUploads() {
        assertFalse(controller.lookup(pkg, other).canPublish)
        assertTrue(controller.lookup(pkg, owner).canPublish)
        assertEquals(HttpStatus.FORBIDDEN, assertFailsWith<ResponseStatusException> {
            controller.prepare(pkg, other)
        }.statusCode)
        assertEquals(HttpStatus.FORBIDDEN, assertFailsWith<ResponseStatusException> {
            controller.publish(pkg, UUID.randomUUID(), other)
        }.statusCode)
        verifyNoInteractions(storage, signer)
    }

    @Test
    fun invalidPackagesAndExistingIconsNeverGetUploadUrls() {
        for (name in listOf("sms", "../chat", "a..b", "a." + "b".repeat(254))) {
            assertFailsWith<ResponseStatusException> { controller.prepare(name, owner) }
        }
        `when`(icons.existsById(pkg)).thenReturn(true)
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ResponseStatusException> {
            controller.prepare(pkg, owner)
        }.statusCode)
        assertFailsWith<ResponseStatusException> { controller.publish(pkg, UUID.randomUUID(), owner) }
        verifyNoInteractions(storage, signer)
    }

    @Test
    fun onlyBoundedPngImagesArePublished() {
        fun png(size: Int) = ByteArrayOutputStream().also {
            ImageIO.write(BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB), "png", it)
        }.toByteArray()
        val result = ImageIO.read(normalizeIcon(png(64)).inputStream())
        assertEquals(128, result.width)
        assertEquals(128, result.height)
        for (bad in listOf("invalid".toByteArray(), png(513), ByteArray(262145))) {
            assertFailsWith<ResponseStatusException> { normalizeIcon(bad) }
        }
    }
}
