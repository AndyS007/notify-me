package expo.modules.notificationlistener

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Log
import com.lesimoes.androidnotificationlistener.RNAndroidNotificationListener

/** System permission and a live service connection are separate states. */
internal object ListenerConnection {
  private const val TAG = "NotifyMeListener"
  private const val REBIND_COOLDOWN_MS = 5_000L
  private val handler = Handler(Looper.getMainLooper())
  private var pendingReconnect: Runnable? = null
  private var lastRebind: Long? = null

  @Volatile
  private var connected = false

  private fun component(context: Context) =
    ComponentName(context, RNAndroidNotificationListener::class.java)

  fun hasAccess(context: Context): Boolean {
    val listener = component(context)
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      context.getSystemService(NotificationManager::class.java)
        ?.isNotificationListenerAccessGranted(listener) == true
    } else {
      // API 24–26: compare the exact component, rather than its package.
      Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
        ?.split(':')
        ?.any { ComponentName.unflattenFromString(it) == listener } == true
    }
  }

  fun status(context: Context): String = when {
    !hasAccess(context) -> "denied"
    connected -> "connected"
    else -> "disconnected"
  }

  // Called from the native service callbacks on Android's main thread.
  fun onConnected() {
    connected = true
    pendingReconnect?.let(handler::removeCallbacks)
    pendingReconnect = null
    Log.i(TAG, "Notification listener connected")
  }

  fun onDisconnected(context: Context) {
    connected = false
    pendingReconnect?.let(handler::removeCallbacks)
    val app = context.applicationContext
    // One delayed recovery attempt per disconnect. Do not start a retry loop;
    // the foreground and explicit reconnect button can try again if needed.
    val reconnect = Runnable {
      pendingReconnect = null
      requestReconnect(app)
    }
    pendingReconnect = reconnect
    handler.postDelayed(reconnect, REBIND_COOLDOWN_MS)
    Log.i(TAG, "Notification listener disconnected")
  }

  @Synchronized
  fun requestReconnect(context: Context) {
    try {
      if (status(context) != "disconnected") return
      val now = SystemClock.elapsedRealtime()
      if (lastRebind?.let { now - it < REBIND_COOLDOWN_MS } == true) return
      lastRebind = now
      NotificationListenerService.requestRebind(component(context))
      Log.i(TAG, "Requested notification listener rebind")
    } catch (_: RuntimeException) {
      // A permission change or OEM restriction can race the request.
      Log.w(TAG, "Notification listener rebind rejected")
    }
    // Only onListenerConnected can mark this request successful.
  }
}
