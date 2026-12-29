package com.andyhuang.notifyme

import com.andyhuang.notifyme.controller.AppIconController
import com.andyhuang.notifyme.entity.AppIcon
import com.andyhuang.notifyme.repository.AppIconRepository
import org.mockito.Mockito.*
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.http.HttpStatus
import org.springframework.web.server.ResponseStatusException
import software.amazon.awssdk.core.sync.RequestBody
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.presigner.S3Presigner
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import javax.imageio.ImageIO
import kotlin.test.*

class AppIconTests {
    private val pkg = "com.example.chat"
    private val icons = mock(AppIconRepository::class.java)
    private val signer = mock(S3Presigner::class.java)
    private val storage = mock(S3Client::class.java)
    private val controller = AppIconController(icons, storage, signer)

    private fun png(size: Int) = ByteArrayOutputStream().also {
        ImageIO.write(BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB), "png", it)
    }.toByteArray()

    @Test
    fun firstUploadWritesOneNormalizedObjectAndRegistersItsKey() {
        var saved: AppIcon? = null
        val repository = mock(AppIconRepository::class.java) { call ->
            when (call.method.name) {
                "existsById" -> false
                "saveAndFlush" -> call.getArgument<AppIcon>(0).also { saved = it }
                else -> error("Unexpected repository operation")
            }
        }
        val bucket = mock(S3Client::class.java) { call ->
            assertEquals("putObject", call.method.name)
            val body = call.getArgument<RequestBody>(1)
            val image = body.contentStreamProvider().newStream().use { ImageIO.read(it) }
            assertEquals(128, image.width)
            assertEquals(128, image.height)
            null
        }
        AppIconController(repository, bucket, signer).upload(pkg, png(64).inputStream())
        assertEquals(pkg, saved?.packageName)
        assertTrue(saved!!.objectKey.startsWith("app-icons/$pkg/"))
        assertEquals(1, mockingDetails(bucket).invocations.size)
        verifyNoInteractions(signer)
    }

    @Test
    fun existingIconRejectsUploadBeforeReadingBody() {
        `when`(icons.existsById(pkg)).thenReturn(true)
        val body = png(32).inputStream()
        val before = body.available()
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ResponseStatusException> {
            controller.upload(pkg, body)
        }.statusCode)
        assertEquals(before, body.available())
        verifyNoInteractions(storage, signer)
    }

    @Test
    fun invalidPackagesAndImagesNeverReachStorage() {
        for (name in listOf("sms", "../chat", "a..b", "a." + "b".repeat(254))) {
            assertFailsWith<ResponseStatusException> { controller.upload(name, png(32).inputStream()) }
        }
        for (bad in listOf(byteArrayOf(), "bad".toByteArray(), png(513))) {
            assertEquals(HttpStatus.BAD_REQUEST, assertFailsWith<ResponseStatusException> {
                controller.upload(pkg, bad.inputStream())
            }.statusCode)
        }
        verifyNoInteractions(storage, signer)
    }

    @Test
    fun oversizedInputStopsAfterLimitPlusOne() {
        val body = ByteArray(262150).inputStream()
        assertEquals(413, assertFailsWith<ResponseStatusException> {
            controller.upload(pkg, body)
        }.statusCode.value())
        assertEquals(5, body.available())
        verifyNoInteractions(storage, signer)
    }

    @Test
    fun concurrentWinnerCausesCleanupOfLosingUpload() {
        var checks = 0
        val repository = mock(AppIconRepository::class.java) { call ->
            when (call.method.name) {
                "existsById" -> ++checks > 1
                "saveAndFlush" -> throw DataIntegrityViolationException("duplicate package")
                else -> error("Unexpected repository operation")
            }
        }
        val api = AppIconController(repository, storage, signer)
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ResponseStatusException> {
            api.upload(pkg, png(64).inputStream())
        }.statusCode)
        assertEquals(listOf("putObject", "deleteObject"), mockingDetails(storage).invocations.map { it.method.name })
    }
}
