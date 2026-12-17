package expo.modules.restchronometer

import android.content.Context
import android.content.pm.PackageManager
import android.os.SystemClock
import android.util.Log
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android-only notification showing the rest timer as a live countdown.
 *
 * `expo-notifications` has no API for `setUsesChronometer` /
 * `setChronometerCountDown`, so this minimal local module posts the ticking
 * notification on the app's existing `rest-timer` channel and cancels it by a
 * fixed id.
 */
class RestChronometerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RestChronometer")

    Function("show") { endTimestampMs: Double, title: String, body: String ->
      appContext.reactContext?.let { context ->
        showChronometer(context, endTimestampMs, title, body)
      }
    }

    Function("hide") {
      appContext.reactContext?.let { context ->
        NotificationManagerCompat.from(context).cancel(FIXED_ID)
      }
    }
  }

  private fun showChronometer(
    context: Context,
    endTimestampMs: Double,
    title: String,
    body: String
  ) {
    val views = RemoteViews(context.packageName, R.layout.rest_chronometer_notification)
    val endRealtimeMs = SystemClock.elapsedRealtime() +
      (endTimestampMs.toLong() - System.currentTimeMillis()).coerceAtLeast(0L)

    views.setChronometer(R.id.rest_chronometer_time, endRealtimeMs, null, true)
    views.setChronometerCountDown(R.id.rest_chronometer_time, true)
    views.setTextViewText(R.id.rest_chronometer_title, title)
    views.setTextViewText(R.id.rest_chronometer_label, body)

    val notification = NotificationCompat.Builder(context, REST_CHANNEL_ID)
      .setSmallIcon(resolveSmallIcon(context))
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCustomContentView(views)
      .setCustomBigContentView(views)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .build()

    NotificationManagerCompat.from(context).notify(FIXED_ID, notification)
  }

  /**
   * Same lookup `expo-notifications` uses: the configured default notification
   * icon meta-data when present, otherwise the application icon, so no
   * drawable name is invented at build time.
   */
  private fun resolveSmallIcon(context: Context): Int {
    try {
      val appInfo = context.packageManager.getApplicationInfo(
        context.packageName,
        PackageManager.GET_META_DATA
      )
      val metaData = appInfo.metaData
      if (metaData != null && metaData.containsKey(META_DATA_DEFAULT_ICON_KEY)) {
        return metaData.getInt(META_DATA_DEFAULT_ICON_KEY)
      }
    } catch (e: Exception) {
      Log.e("rest-chronometer", "Could not fetch default notification icon.", e)
    }
    return context.applicationInfo.icon
  }

  companion object {
    private const val REST_CHANNEL_ID = "rest-timer"
    private const val FIXED_ID = 4201
    private const val META_DATA_DEFAULT_ICON_KEY =
      "expo.modules.notifications.default_notification_icon"
  }
}
