package expo.modules.notificationlistener

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Starts the RN runtime even when there is no mounted React component. */
class NotificationHeadlessService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val extras = intent?.extras ?: return null
    if (extras.getString("notification").isNullOrEmpty()) return null
    return HeadlessJsTaskConfig(
      "NotifyMeNotificationListener",
      Arguments.fromBundle(extras),
      30_000L,
      true, // Also run while the application is in the foreground.
    )
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    super.onStartCommand(intent, flags, startId)
    // A delivered notification should not be replayed after a process restart.
    return START_NOT_STICKY
  }
}
