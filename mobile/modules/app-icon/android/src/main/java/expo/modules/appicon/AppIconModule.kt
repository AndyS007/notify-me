package expo.modules.appicon

import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class AppIconModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LocalAppIcon")

    AsyncFunction("getUri") { pkg: String ->
      val context = appContext.reactContext ?: return@AsyncFunction null
      val manager = context.packageManager
      val info = try {
        manager.getPackageInfo(pkg, 0)
      } catch (_: PackageManager.NameNotFoundException) {
        return@AsyncFunction null
      }

      // Use only the package name returned by Android for filesystem paths.
      val directory = File(context.cacheDir, "app-icons/${info.packageName}")
      val target = File(directory, "${info.lastUpdateTime}.png")
      if (target.length() == 0L) {
        val drawable = manager.getApplicationIcon(info.packageName)
        directory.mkdirs()
        val temp = File.createTempFile("icon", ".tmp", directory)
        val bitmap = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888)
        try {
          drawable.setBounds(0, 0, bitmap.width, bitmap.height)
          drawable.draw(Canvas(bitmap))
          temp.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
          check(temp.renameTo(target))
          directory.listFiles()?.filter { it != target && it.extension == "png" }?.forEach { it.delete() }
        } finally {
          bitmap.recycle()
          temp.delete()
        }
      }
      Uri.fromFile(target).toString()
    }
  }
}
