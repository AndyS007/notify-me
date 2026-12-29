package com.andyhuang.notifyme

import com.andyhuang.notifyme.controller.AppIconController
import com.andyhuang.notifyme.controller.normalizeIcon
import com.andyhuang.notifyme.entity.User
import com.andyhuang.notifyme.repository.AppIconRepository
import org.mockito.Mockito.*
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider
import software.amazon.awssdk.regions.Region
import software.amazon.awssdk.services.s3.S3Configuration
import java.net.URI
import org.springframework.dao.DataIntegrityViolationException
import software.amazon.awssdk.core.ResponseInputStream
import software.amazon.awssdk.services.s3.model.GetObjectResponse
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
    private val controller = AppIconController(icons, storage, signer)
    private val owner = User(clerkUserId = "owner")
    private val other = User(clerkUserId = "other")
    private val pkg = "com.example.chat"

    @Test
    fun ordinaryUsersGetSeparateSizeBoundUploadUrlsForAnUnclaimedPackage() {
        S3Presigner.builder()
            .endpointOverride(URI.create("https://storage.example.com"))
            .region(Region.US_EAST_1)
            .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("test", "test")))
            .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build())
            .build().use { realSigner ->
                val api = AppIconController(icons, storage, realSigner)
                assertTrue(api.lookup(pkg).canPublish)
                for (user in listOf(owner, other)) {
                    val upload = api.prepare(pkg, 123, user)
                    val url = URI.create(upload.uploadUrl)
                    assertEquals("/uploads/pending-icons/${user.id}/$pkg/${upload.id}", url.path)
                    assertTrue(url.query.contains("content-length"))
                }
            }
        verifyNoInteractions(storage)
    }

    @Test
    fun refuseInvalidSizesBeforeSigning() {
        for (size in listOf(-1L, 0L, 262145L)) {
            assertFailsWith<ResponseStatusException> { controller.prepare(pkg, size, other) }
        }
        verifyNoInteractions(storage, signer)
    }

    @Test
    fun invalidPackagesAndExistingIconsNeverGetUploadUrls() {
        for (name in listOf("sms", "../chat", "a..b", "a." + "b".repeat(254))) {
            assertFailsWith<ResponseStatusException> { controller.prepare(name, 123, owner) }
        }
        `when`(icons.existsById(pkg)).thenReturn(true)
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ResponseStatusException> {
            controller.prepare(pkg, 123, owner)
        }.statusCode)
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ResponseStatusException> {
            controller.publish(pkg, UUID.randomUUID(), other)
        }.statusCode)
        verifyNoInteractions(signer)
        verify(icons, times(2)).existsById(pkg)
        verifyNoMoreInteractions(icons)
    }

    private fun png(size: Int) = ByteArrayOutputStream().also {
        ImageIO.write(BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB), "png", it)
    }.toByteArray()

    @Test
    fun anotherUserWinningDuringValidationDoesNotReplaceTheirIcon() {
        var checks = 0
        val repository = mock(AppIconRepository::class.java) { call ->
            when (call.method.name) {
                "existsById" -> ++checks > 1
                "saveAndFlush" -> throw DataIntegrityViolationException("duplicate package")
                else -> error("Unexpected repository operation")
            }
        }
        val bucket = mock(S3Client::class.java) { call ->
            when (call.method.name) {
                "getObject" -> ResponseInputStream(GetObjectResponse.builder().build(), png(64).inputStream())
                "putObject", "deleteObject" -> null
                else -> error("Unexpected storage operation")
            }
        }
        val api = AppIconController(repository, bucket, signer)
        assertEquals(HttpStatus.CONFLICT, assertFailsWith<ResponseStatusException> {
            api.publish(pkg, UUID.randomUUID(), other)
        }.statusCode)
        assertEquals(2, checks)
    }

    @Test
    fun onlyBoundedPngImagesArePublished() {
        val result = ImageIO.read(normalizeIcon(png(64)).inputStream())
        assertEquals(128, result.width)
        assertEquals(128, result.height)
        for (bad in listOf("invalid".toByteArray(), png(513), ByteArray(262145))) {
            assertFailsWith<ResponseStatusException> { normalizeIcon(bad) }
        }
    }
}
