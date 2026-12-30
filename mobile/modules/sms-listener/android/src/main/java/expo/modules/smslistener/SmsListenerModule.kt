package expo.modules.smslistener

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Telephony
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsListenerModule : Module() {
  private var registration: Pair<Context, BroadcastReceiver>? = null

  override fun definition() = ModuleDefinition {
    Name("LocalSmsListener")
    Events("onSmsReceived")

    Function("start") { startReceiver() }
    Function("stop") { stopReceiver() }
    OnDestroy { stopReceiver() }
  }

  @Synchronized
  private fun startReceiver(): Boolean {
    if (registration != null) return true
    val context = appContext.reactContext?.applicationContext ?: return false
    if (context.checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) {
      return false
    }

    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        // Android delivers the parts of a concatenated SMS together.
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
          ?.filterNotNull().orEmpty()
        val address = messages.firstNotNullOfOrNull { it.displayOriginatingAddress }.orEmpty()
        val body = messages.joinToString("") { it.displayMessageBody.orEmpty() }
        if (address.isEmpty() && body.isEmpty()) return

        sendEvent("onSmsReceived", mapOf("address" to address, "body" to body))
      }
    }

    val filter = IntentFilter(Telephony.Sms.Intents.SMS_RECEIVED_ACTION)
    // Telephony runs outside our process. Only a sender with the system
    // BROADCAST_SMS permission may deliver this broadcast to the receiver.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.registerReceiver(receiver, filter, Manifest.permission.BROADCAST_SMS, null, Context.RECEIVER_EXPORTED)
    } else {
      @Suppress("DEPRECATION")
      context.registerReceiver(receiver, filter, Manifest.permission.BROADCAST_SMS, null)
    }
    registration = context to receiver
    return true
  }

  @Synchronized
  private fun stopReceiver() {
    val (context, receiver) = registration ?: return
    registration = null
    try {
      context.unregisterReceiver(receiver)
    } catch (_: IllegalArgumentException) {
      // It may already have been released during React context teardown.
    }
  }
}
