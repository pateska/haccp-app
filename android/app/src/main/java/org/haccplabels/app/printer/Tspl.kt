package org.haccplabels.app.printer

import android.graphics.Bitmap
import android.graphics.Color
import java.io.ByteArrayOutputStream
import java.util.Locale

/**
 * Label printer commands (TSPL), as the Sunmi NT32x understands them in label mode.
 * The whole label is one black-and-white picture, so umlauts and the QR code come out exactly as
 * in the preview. 203 dpi: 8 dots per millimetre.
 */
object Tspl {
    data class Setup(
        val widthMm: Double,
        val heightMm: Double,
        val gapMm: Double = 2.0,
        val offsetMm: Double = 0.0,
        val density: Int = 8,
        val flip: Boolean = false
    )

    fun job(label: Bitmap, setup: Setup, copies: Int): ByteArray = job(listOf(label), setup, copies)

    /** Several labels in one job, each printed [copies] times (order labels 1/3, 2/3, 3/3). */
    fun job(labels: List<Bitmap>, setup: Setup, copies: Int): ByteArray {
        val out = ByteArrayOutputStream()
        fun line(text: String) = out.write((text + "\r\n").toByteArray(Charsets.US_ASCII))
        line("SIZE ${mm(setup.widthMm)},${mm(setup.heightMm)}")
        line("GAP ${mm(setup.gapMm)},0 mm")
        line("OFFSET ${mm(setup.offsetMm)}")
        line("DENSITY ${setup.density.coerceIn(0, 15)}")
        line("DIRECTION ${if (setup.flip) 0 else 1},0")
        line("REFERENCE 0,0")
        for (label in labels) {
            line("CLS")
            val bytesPerRow = (label.width + 7) / 8
            out.write("BITMAP 0,0,$bytesPerRow,${label.height},0,".toByteArray(Charsets.US_ASCII))
            out.write(bits(label, bytesPerRow))
            out.write("\r\n".toByteArray(Charsets.US_ASCII))
            line("PRINT ${copies.coerceIn(1, 99)},1")
        }
        return out.toByteArray()
    }

    /** One bit per dot, rows top to bottom, highest bit first. In TSPL a 0 bit prints black. */
    fun bits(label: Bitmap, bytesPerRow: Int): ByteArray {
        val w = label.width
        val h = label.height
        val data = ByteArray(bytesPerRow * h) { 0xFF.toByte() }
        val row = IntArray(w)
        for (y in 0 until h) {
            label.getPixels(row, 0, w, 0, y, w, 1)
            for (x in 0 until w) {
                val p = row[x]
                val lum = (Color.red(p) * 299 + Color.green(p) * 587 + Color.blue(p) * 114) / 1000
                if (Color.alpha(p) > 127 && lum < 128) {
                    val i = y * bytesPerRow + x / 8
                    data[i] = (data[i].toInt() and (0x80 ushr (x % 8)).inv()).toByte()
                }
            }
        }
        return data
    }

    private fun mm(v: Double) = String.format(Locale.ROOT, "%.1f mm", v)
}
