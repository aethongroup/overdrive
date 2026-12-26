package group.aethon.overdrive

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * The app updating itself, without a background process and without a notification.
 *
 * There is one source of truth: the fleet's release router answers what is published for this product and this platform,
 * and nothing here guesses a version from a file name or trusts a body because it arrived with a 200. Three things have
 * to agree before a single byte reaches the installer: the published version is newer than the one running, the file
 * that came down hashes to the sha256 the feed named, and the system's own installer is the thing that installs it.
 *
 * The download goes to the app's cache and the installer reads it through [ApkProvider], which is a content provider
 * rather than androidx's FileProvider because this app has no androidx dependency and is not going to grow one for this.
 */
object Updater {
    /** The router. datum-dl.pages.dev is a redirect shim over this and is being retired, so the app reads the router. */
    const val FEED = "https://aethon-dl.aethongroup.workers.dev/version/redline/android"

    /** Where the downloaded APK is published to the system installer. Declared in the manifest, not exported. */
    const val AUTHORITY = "group.aethon.overdrive.updates"

    const val APK = "update.apk"

    data class Release(val version: String, val url: String, val sha256: String, val size: Long)

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("od", Context.MODE_PRIVATE)

    /** The feed this build reads. A test can point the app at a feed it serves itself; nothing else sets this. */
    fun feed(ctx: Context): String =
        prefs(ctx).getString("updateFeed", "")?.takeIf { it.startsWith("http") } ?: FEED

    fun installed(ctx: Context): String =
        try { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "" } catch (e: Exception) { "" }

    /** Compare dotted versions by their numbers: 0.8.42 is newer than 0.8.41, and 0.10.0 is newer than 0.9.9. A
     *  version with no numbers at all never wins, because "newer" it cannot be shown to be. */
    fun newer(a: String, b: String): Boolean {
        fun parts(v: String) = Regex("\\d+").findAll(v).map { it.value.toIntOrNull() ?: 0 }.toList()
        val x = parts(a); val y = parts(b)
        if (x.isEmpty()) return false
        for (i in 0 until maxOf(x.size, y.size)) {
            val p = x.getOrElse(i) { 0 }; val q = y.getOrElse(i) { 0 }
            if (p != q) return p > q
        }
        return false
    }

    /** Follows redirects by hand so a 3xx is never read as an answer, and returns null for anything but a 200. */
    private fun get(url: String): String? {
        var at = url
        repeat(6) {
            var c: HttpURLConnection? = null
            try {
                c = URL(at).openConnection() as HttpURLConnection
                c.connectTimeout = 8000; c.readTimeout = 8000
                c.instanceFollowRedirects = false
                c.setRequestProperty("Accept", "application/json")
                val code = c.responseCode
                if (code in 300..399) {
                    val loc = c.getHeaderField("Location") ?: return null
                    at = if (loc.startsWith("http")) loc else URL(URL(at), loc).toString()
                    return@repeat
                }
                if (code != 200) return null
                return c.inputStream.bufferedReader().use { it.readText() }
            } catch (e: Exception) {
                // Said out loud, because the alternative is a card that never appears and no reason anywhere for it.
                Log.w("REDLINE", "update: could not read " + at + ": " + e)
                return null
            } finally {
                c?.disconnect()
            }
        }
        return null
    }

    /** The published version if it is newer than the one running, otherwise null. Never throws. */
    fun check(ctx: Context): Release? {
        val body = get(feed(ctx)) ?: return null.also { Log.w("REDLINE", "update: no answer from " + feed(ctx)) }
        val o = try { JSONObject(body) } catch (e: Exception) { return null }
        val v = o.optString("version")
        val url = o.optString("url")
        val sha = o.optString("sha256")
        if (v.isEmpty() || url.isEmpty() || sha.length != 64) return null
        if (!newer(v, installed(ctx))) return null
        return Release(v, url, sha, o.optLong("size", 0L))
    }

    /** Downloads, hashing as it writes, and only hands back a file whose sha256 is the one the feed named. */
    fun download(ctx: Context, r: Release, onProgress: (Int) -> Unit): File {
        val out = File(ctx.cacheDir, APK)
        if (out.exists()) out.delete()
        var c: HttpURLConnection? = null
        try {
            c = URL(r.url).openConnection() as HttpURLConnection
            c.connectTimeout = 10000; c.readTimeout = 30000
            c.instanceFollowRedirects = true
            c.setRequestProperty("Accept", "application/octet-stream")
            if (c.responseCode != 200) throw IllegalStateException("the download answered " + c.responseCode)
            val total = c.contentLength.toLong()
            val md = MessageDigest.getInstance("SHA-256")
            c.inputStream.use { input ->
                FileOutputStream(out).use { fos ->
                    val buf = ByteArray(64 * 1024)
                    var done = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        fos.write(buf, 0, n); md.update(buf, 0, n); done += n
                        if (total > 0) onProgress(((done * 100) / total).toInt().coerceIn(0, 100))
                    }
                }
            }
            val hex = md.digest().joinToString("") { String.format("%02x", it) }
            if (!hex.equals(r.sha256, ignoreCase = true)) {
                out.delete()
                throw IllegalStateException("the file that came down is not the one the feed named")
            }
            return out
        } catch (e: Exception) {
            out.delete()
            throw e
        } finally {
            c?.disconnect()
        }
    }

    /** The signing certificate of this app, or of an APK on disk, as a sha256 hex string. Null when it cannot be read. */
    private fun signerSha(ctx: Context, apkPath: String?): String? {
        val pm = ctx.packageManager
        @Suppress("DEPRECATION")
        val info = if (apkPath == null) {
            pm.getPackageInfo(ctx.packageName, PackageManager.GET_SIGNATURES)
        } else {
            pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNATURES)
        }
        val sig = info?.signatures?.firstOrNull() ?: return null
        return MessageDigest.getInstance("SHA-256").digest(sig.toByteArray())
            .joinToString("") { String.format("%02x", it) }
    }

    /** The file is only handed over when it is signed by the same certificate as the app already installed. */
    fun sameSigner(ctx: Context, apk: File): Boolean {
        val mine = signerSha(ctx, null) ?: return false
        val theirs = signerSha(ctx, apk.absolutePath) ?: return false
        return mine.equals(theirs, ignoreCase = true)
    }

    /** Whether this app is allowed to hand an APK to the installer at all. */
    fun canInstall(ctx: Context): Boolean =
        try { ctx.packageManager.canRequestPackageInstalls() } catch (e: Exception) { true }

    /** Android's own screen for that, so the person grants it where the system expects them to. */
    fun askToInstall(ctx: Context) {
        try {
            val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName))
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(i)
        } catch (e: Exception) { }
    }

    /** Hands the verified file to the system installer. The app does not install anything itself. */
    fun install(ctx: Context): Boolean {
        val f = File(ctx.cacheDir, APK)
        if (!f.exists() || f.length() == 0L) return false
        // The hash proves the file is the one the feed named; this proves the feed's file was signed by whoever signs
        // this app. Both are needed: a feed that named a hash for an APK somebody else signed would pass the hash and
        // still hand the installer a different program. A file that fails this is deleted, not kept for a retry, and
        // it THROWS: the caller already shows "Update failed" and "Retry" for a download that threw, and an updater
        // that quietly does nothing when a signature does not match is indistinguishable, from the outside, from an
        // updater that is broken.
        if (!sameSigner(ctx, f)) {
            f.delete()
            Log.e("REDLINE", "the downloaded APK is not signed by this app's certificate; it was deleted and not handed to the installer")
            throw IllegalStateException("the downloaded APK is not signed by this app's certificate")
        }
        val uri = Uri.parse("content://" + AUTHORITY + "/" + APK)
        val i = Intent(Intent.ACTION_VIEW)
        i.setDataAndType(uri, "application/vnd.android.package-archive")
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return try { ctx.startActivity(i); true } catch (e: Exception) { false }
    }
}

/**
 * Reads one file out of the app's own cache for the installer, and nothing else.
 *
 * The installer runs in another process and cannot open a path inside this app's private storage, so the file is
 * published as a content URI with a read grant that lasts for that one intent. The name is checked against a fixed
 * allow-list rather than cleaned: a provider that resolves whatever segment it is handed is a path traversal with a
 * polite name.
 */
class ApkProvider : ContentProvider() {
    private val allowed = setOf(Updater.APK)

    private fun file(uri: Uri): File? {
        val name = uri.lastPathSegment ?: return null
        if (name !in allowed) return null
        return File(requireNotNull(context).cacheDir, name)
    }

    override fun onCreate(): Boolean = true

    override fun query(uri: Uri, projection: Array<String>?, selection: String?, args: Array<String>?, sort: String?): Cursor? {
        val f = file(uri) ?: return null
        val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val c = MatrixCursor(cols)
        val row = cols.map { if (it == OpenableColumns.SIZE) f.length() else f.name }
        c.addRow(row.toTypedArray())
        return c
    }

    override fun getType(uri: Uri): String = "application/vnd.android.package-archive"

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        val f = file(uri) ?: return null
        if (!f.exists()) return null
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException("read only")
    override fun delete(uri: Uri, selection: String?, args: Array<String>?): Int = throw UnsupportedOperationException("read only")
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<String>?): Int = throw UnsupportedOperationException("read only")
}
