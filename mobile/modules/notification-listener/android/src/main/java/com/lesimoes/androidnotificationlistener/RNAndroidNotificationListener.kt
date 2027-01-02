// This package/class name is intentionally retained from the old dependency so
// installing an upgrade does not change Android's notification access grant.
package com.lesimoes.androidnotificationlistener

import android.app.Notification
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import expo.modules.notificationlistener.ListenerConnection
import expo.modules.notificationlistener.NotificationHeadlessService
import org.json.JSONObject

class RNAndroidNotificationListener : NotificationListenerService() {
  override fun onListenerConnected() {
    super.onListenerConnected()
    ListenerConnection.onConnected()
  }

  override fun onListenerDisconnected() {
    ListenerConnection.onDisconnected(applicationContext)
    super.onListenerDisconnected()
  }

  override fun onDestroy() {
    ListenerConnection.onDisconnected(applicationContext)
    super.onDestroy()
  }

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    if (sbn.packageName == packageName) return
    try {
      val extras = sbn.notification?.extras ?: return
      val title = text(extras, Notification.EXTRA_TITLE)
      val body = text(extras, Notification.EXTRA_TEXT)
      val bigText = text(extras, Notification.EXTRA_BIG_TEXT)
      if (title.isBlank() && body.isBlank() && bigText.isBlank()) return

      // Explicit, stable JSON keys are unaffected by R8. Only transport fields
      // consumed by saveNotification; do not unpack or encode any images.
      val payload = JSONObject()
        .put("app", sbn.packageName)
        .put("title", title)
        .put("text", body)
        .put("bigText", bigText)
        .toString()
      val intent = Intent(this, NotificationHeadlessService::class.java)
        .putExtra("notification", payload)
      // Don't acquire a wake lock if Android rejects the service start.
      if (startService(intent) == null) {
        Log.w("NotifyMeListener", "Notification dispatch unavailable")
        return
      }
      HeadlessJsTaskService.acquireWakeLockNow(applicationContext)
    } catch (error: RuntimeException) {
      // Malformed extras or background restrictions must not crash the
      // listener. Never log the original notification or its package.
      Log.w("NotifyMeListener", "Notification dispatch failed: " + error.javaClass.simpleName)
    }
  }

  private fun text(extras: Bundle, key: String): String {
    // Keep an exceptionally large text notification below Binder's size
    // limit; no image, bitmap, URI or grouped payload is transported.
    return try {
      extras.getCharSequence(key)?.toString()?.trim()
        ?.take(16_384)?.trimEnd { it.isHighSurrogate() }.orEmpty()
    } catch (_: RuntimeException) {
      ""
    }
  }
}
