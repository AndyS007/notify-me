package com.andyhuang.notifyme.repository

import com.andyhuang.notifyme.entity.AppIcon
import org.springframework.data.jpa.repository.JpaRepository

interface AppIconRepository : JpaRepository<AppIcon, String>
