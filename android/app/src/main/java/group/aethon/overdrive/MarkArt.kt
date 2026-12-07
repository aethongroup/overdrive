package group.aethon.overdrive

import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Rect

/**
 * The mark, read once, with the box it is drawn in.
 *
 * The launch surface sizing standard: the mark's ink is 0.213 of the screen's short side across, and its height
 * follows its own aspect so nothing is stretched. The page draws the same ink at 0.215 across, so the two surfaces
 * agree to half a percent.
 *
 * splash_mark carries transparent padding around the ink, so the bitmap is cropped to its own alpha bounds rather
 * than scaled whole: scaling the canvas would shrink the mark by the padding's share (26% on the first package).
 */
internal object MarkArt {
    const val INK_W = 0.213f

    private var cached: Pair<Bitmap, Rect>? = null

    @Synchronized
    fun of(res: Resources): Pair<Bitmap, Rect>? {
        cached?.let { return it }
        val bmp = try {
            BitmapFactory.decodeResource(res, R.drawable.splash_mark,
                    BitmapFactory.Options().apply { inScaled = false })
        } catch (e: Throwable) { null } ?: return null
        val pair = Pair(bmp, alphaBounds(bmp))
        cached = pair
        return pair
    }

    private fun alphaBounds(b: Bitmap): Rect {
        val w = b.width; val h = b.height
        var minX = w; var minY = h; var maxX = -1; var maxY = -1
        val row = IntArray(w)
        for (y in 0 until h) {
            b.getPixels(row, 0, w, 0, y, w, 1)
            for (x in 0 until w) {
                if ((row[x] ushr 24) > 8) {
                    if (x < minX) minX = x
                    if (x > maxX) maxX = x
                    if (y < minY) minY = y
                    if (y > maxY) maxY = y
                }
            }
        }
        if (maxX < 0) return Rect(0, 0, w, h)
        return Rect(minX, minY, maxX + 1, maxY + 1)
    }
}
