package com.andyhuang.notifyme.config

import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import software.amazon.awssdk.auth.credentials.EnvironmentVariableCredentialsProvider
import software.amazon.awssdk.regions.Region
import software.amazon.awssdk.services.s3.S3Client
import software.amazon.awssdk.services.s3.S3Configuration
import software.amazon.awssdk.services.s3.presigner.S3Presigner
import java.net.URI

@Configuration
@ConditionalOnProperty(name = ["AWS_ENDPOINT_URL_S3"])
class IconStorageConfig(
    @Value("\${AWS_ENDPOINT_URL_S3}") private val endpoint: URI,
    @Value("\${AWS_REGION}") regionName: String,
) {
    private val region = Region.of(regionName)
    private val credentials = EnvironmentVariableCredentialsProvider.create()
    private val config = S3Configuration.builder().pathStyleAccessEnabled(true)
        .chunkedEncodingEnabled(false).build()

    @Bean
    fun iconClient(): S3Client = S3Client.builder()
        .region(region).endpointOverride(endpoint).credentialsProvider(credentials)
        .serviceConfiguration(config).build()

    @Bean
    fun iconSigner(): S3Presigner = S3Presigner.builder()
        .region(region).endpointOverride(endpoint).credentialsProvider(credentials)
        .serviceConfiguration(config).build()
}
