package expo.modules.notificationlistener

import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NotificationListenerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LocalNotificationListener")

    Function("getStatus") {
      appContext.reactContext?.let { ListenerConnection.status(it) } ?: "denied"
    }

    Function("requestReconnect") {
      appContext.reactContext?.let { ListenerConnection.requestReconnect(it) }
      Unit
    }

    Function("openSettings") {
      appContext.reactContext?.let { context ->
        context.startActivity(
          Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
      }
      Unit
    }
  }
}
