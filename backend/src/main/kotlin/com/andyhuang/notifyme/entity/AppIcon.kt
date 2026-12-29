package com.andyhuang.notifyme.entity

import jakarta.persistence.*

@Entity
@Table(name = "app_icons")
class AppIcon(
    @Id val packageName: String,
    val objectKey: String,
    // A new instance always inserts, even though the package ID is assigned.
    @Version var version: Long? = null,
)
