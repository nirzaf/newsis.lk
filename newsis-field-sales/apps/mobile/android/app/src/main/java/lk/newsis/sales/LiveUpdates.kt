package lk.newsis.sales

import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal data class UpdateRelease(val code: Int, val version: String, val minimum: Int,
                                  val size: Long, val sha: String) {
    init {
        require(code > 0 && minimum in 0..code && size in 1..80L * 1024 * 1024)
        require(version.matches(Regex("[0-9]+([.][0-9]+){1,3}")) && version.length <= 32)
        require(sha.matches(Regex("[0-9a-f]{64}")))
    }
    fun required(current: Int) = current < minimum
    fun filename() = "$sha.apk"
    fun valid(file: File): Boolean {
        if (!file.isFile || file.length() != size) return false
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered().use { input ->
            val bytes = ByteArray(65536)
            while (true) {
                val n = input.read(bytes)
                if (n < 0) break
                digest.update(bytes, 0, n)
            }
        }
        return MessageDigest.isEqual(digest.digest(), sha.chunked(2).map { it.toInt(16).toByte() }.toByteArray())
    }
}

/** Live-only. The web bundle cannot supply URLs, payloads, or installation intents. */
internal class LiveUpdates(private val host: MainActivity) {
    companion object {
        private const val ROOT = "https://sales.newsis.lk/assets/android/"
        private val worker = Executors.newSingleThreadExecutor()
        private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
            .callTimeout(120, TimeUnit.SECONDS).build()
    }
    private val app = host.applicationContext
    private val store = app.getSharedPreferences("live-update", Context.MODE_PRIVATE)
    private val dir = File(app.filesDir, "live-updates")
    private val current = BuildConfig.VERSION_CODE
    private var checking = false
    private var dialog: AlertDialog? = null
    private var lastCheck = 0L
    private var installing = false

    private fun readRelease(json: String): UpdateRelease? {
        val data = JSONObject(json)
        require(data.getString("package") == BuildConfig.APPLICATION_ID)
        val code = data.getLong("versionCode")
        if (code <= current) return null
        require(code <= Int.MAX_VALUE)
        return UpdateRelease(code.toInt(), data.getString("versionName"), data.getInt("minimumVersionCode"),
            data.getLong("size"), data.getString("sha256"))
    }

    private fun fetch(name: String, max: Long, write: (ByteArray, Int) -> Unit) {
        val request = Request.Builder().url(ROOT + name).header("Cache-Control", "no-cache").build()
        http.newCall(request).execute().use { response ->
            if (response.code != 200 || response.body.contentLength() > max) throw IOException()
            val bytes = ByteArray(65536)
            val input = response.body.byteStream()
            var total = 0L
            while (true) {
                val n = input.read(bytes)
                if (n < 0) break
                total += n
                if (total > max) throw IOException()
                write(bytes, n)
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun verify(release: UpdateRelease, file: File) {
        require(release.code > current && release.valid(file))
        val pm = app.packageManager
        val modern = Build.VERSION.SDK_INT >= 28
        val flags = if (modern) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val installed = pm.getPackageInfo(app.packageName, flags)
        val apk = requireNotNull(pm.getPackageArchiveInfo(file.path, flags))
        fun signer(info: PackageInfo) = if (Build.VERSION.SDK_INT >= 28)
            requireNotNull(info.signingInfo).apkContentsSigners.single() else requireNotNull(info.signatures).single()
        require(apk.packageName == app.packageName && apk.versionName == release.version)
        require((if (modern) apk.longVersionCode else apk.versionCode.toLong()) == release.code.toLong())
        require(requireNotNull(apk.applicationInfo).flags and ApplicationInfo.FLAG_DEBUGGABLE == 0)
        require(signer(installed) == signer(apk))
    }

    private fun ready(): UpdateRelease? {
        val prior = store.getString("verified", null)
        val cached = prior?.let { readRelease(it) }
        if (prior != null && cached == null) {
            store.edit().remove("verified").remove("later").apply()
            dir.listFiles()?.filter { it.extension == "apk" }?.forEach { it.delete() }
        }
        try {
            val bytes = java.io.ByteArrayOutputStream()
            fetch("latest.json", 8192) { buffer, n -> bytes.write(buffer, 0, n) }
            val raw = bytes.toString("UTF-8")
            val release = readRelease(raw) ?: return cached?.also { verify(it, File(dir, it.filename())) }
            require(cached == null || (release.code >= cached.code &&
                (cached.code != release.code || cached.sha == release.sha) && release.minimum >= cached.minimum))
            dir.mkdirs()
            val file = File(dir, release.filename())
            if (!release.valid(file)) {
                val part = File(dir, "download.part")
                try {
                    part.outputStream().use { out ->
                        fetch(release.filename(), release.size) { buffer, n -> out.write(buffer, 0, n) }
                        out.fd.sync()
                    }
                    require(release.valid(part) && part.renameTo(file))
                } finally { part.delete() }
            }
            verify(release, file)
            val edit = store.edit().putString("verified", raw)
            if (cached?.code != release.code) edit.remove("later")
            check(edit.commit())
            dir.listFiles()?.filter { it != file && it.extension == "apk" }?.forEach { it.delete() }
            return release
        } catch (error: Exception) {
            if (cached == null) throw error
            verify(cached, File(dir, cached.filename()))
            return cached
        }
    }

    private fun blocked(): Boolean = Ledger(app).use { it.updateBlocked() }

    fun check(manual: Boolean = false) {
        if (!BuildConfig.LIVE_SALES || checking || dialog?.isShowing == true) return
        val now = System.currentTimeMillis()
        val waiting = installing
        installing = false
        if (!manual && !waiting && now - lastCheck in 0L..3_600_000L &&
            store.getString("verified", null)?.let { runCatching { readRelease(it)?.required(current) }.getOrNull() } != true) return
        lastCheck = now
        checking = true
        if (manual) tell("Checking for updates…")
        worker.execute {
            val result = runCatching {
                val update = ready()
                update to (update != null && blocked())
            }
            host.runOnUiThread {
                checking = false
                if (!active()) { lastCheck = 0; return@runOnUiThread }
                result.onSuccess { (update, pending) ->
                    when {
                        update == null -> if (manual) tell("NEWSIS Sales Live is up to date.")
                        pending -> {
                            lastCheck = 0
                            tell("Update ready. Finish drafts and sync pending sales before installing.")
                        }
                        manual || waiting || update.required(current) || now >= store.getLong("later", 0) -> prompt(update)
                    }
                }.onFailure { if (manual || waiting) tell("Could not verify the update. Check your connection and retry.") }
            }
        }
    }

    private fun active() = !host.isFinishing && !host.isDestroyed &&
        host.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

    private fun tell(text: String) = Toast.makeText(host, text, Toast.LENGTH_LONG).show()

    private fun prompt(update: UpdateRelease) {
        val required = update.required(current)
        val permission = app.packageManager.canRequestPackageInstalls()
        dialog = AlertDialog.Builder(host)
            .setTitle(if (required) "Required update · " + update.version else "Update available · " + update.version)
            .setMessage("NEWSIS Sales Live " + BuildConfig.VERSION_NAME + " → " + update.version +
                ". Your saved data stays on this device. Finish any open work first. " +
                if (permission) "Android will ask you to confirm installation."
                else "Allow NEWSIS Sales Live to install its update, then return here.")
            .setCancelable(!required)
            .setPositiveButton(if (permission) "Install update" else "Allow updates") { _, _ ->
                if (!permission) {
                    installing = true
                    runCatching { host.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + app.packageName))) }.onFailure { failed(update) }
                } else install(update)
            }
            .setNegativeButton(if (required) "Close app" else "Later") { _, _ ->
                if (required) host.finish() else store.edit().putLong("later", System.currentTimeMillis() + 86_400_000).apply()
            }.show()
    }

    private fun failed(update: UpdateRelease) {
        installing = false
        tell("Update not installed. Check saved work and device settings, then retry.")
        if (update.required(current) && active()) prompt(update)
    }

    private fun install(update: UpdateRelease) {
        val file = File(dir, update.filename())
        checking = true
        val progress = AlertDialog.Builder(host).setMessage("Verifying NEWSIS Sales Live…")
            .setCancelable(false).show()
        worker.execute {
            val safe = runCatching { verify(update, file); !blocked() }.getOrDefault(false)
            host.runOnUiThread {
                checking = false
                if (progress.isShowing && !host.isDestroyed) progress.dismiss()
                if (!active()) { lastCheck = 0; return@runOnUiThread }
                if (!safe) { tell("Finish drafts and sync before retrying the update."); lastCheck = 0; return@runOnUiThread }
                runCatching {
                    val uri = FileProvider.getUriForFile(host, app.packageName + ".fileprovider", file)
                    installing = true
                    host.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                }.onFailure { failed(update) }
            }
        }
    }
}
