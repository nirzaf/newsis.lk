package lk.newsis.sales

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Context
import android.graphics.*
import android.text.Layout
import androidx.core.graphics.createBitmap
import androidx.core.graphics.withTranslation
import android.text.StaticLayout
import android.text.TextPaint
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStream
import java.util.UUID
import java.util.Timer
import kotlin.concurrent.schedule

@SuppressLint("MissingPermission") // Permission checked at the plugin boundary.
internal object Receipt {
    private val spp = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

    private fun devices(context: Context): Set<BluetoothDevice> {
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
        if (adapter?.isEnabled != true) throw FieldError("Enable Bluetooth and pair your printer.")
        return adapter.bondedDevices.filterTo(mutableSetOf()) { it.type != BluetoothDevice.DEVICE_TYPE_LE }
    }
    fun paired(context: Context): JSONObject {
        val devices = JSONArray()
        for (printer in devices(context)) {
            devices.put(JSONObject().put("address",printer.address).put("name",printer.name ?: printer.address))
        }
        return JSONObject().put("printers",devices)
    }

    fun send(context: Context, request: JSONObject) {
        if (request.getString("address").startsWith("BLE:")) return BlePrinter.send(context,request)
        val printer = devices(context).firstOrNull { it.address == request.getString("address") }
            ?: throw FieldError("Pair and select the printer again.")
        printer.createRfcommSocketToServiceRecord(spp).use { socket ->
            val timeout = Timer(true)
            timeout.schedule(45000L) { runCatching { socket.close() } }
            try {
                socket.connect()
                write(context,request,socket.outputStream)
            } finally { timeout.cancel() }
        }
    }

    // Rasterize in short bands to avoid firmware codepage assumptions and tall bitmap allocations.
    fun write(context: Context, request: JSONObject, output: OutputStream) {
        val width = when (request.getInt("width")) {
            58 -> 384
            80 -> 576
            else -> throw FieldError("Choose 58 or 80 mm paper.")
        }
        val text = request.getString("text")
        require(text.isNotBlank() && text.length <= 32000)
        val qr = request.optString("qr")
        require(qr.length<=512)
        val code = if (qr.isBlank()) null else QRCodeWriter().encode(qr, BarcodeFormat.QR_CODE,192,192)
        val title = if (request.optBoolean("duplicate")) "*** DUPLICATE ***\n" else ""
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = if (width == 384) 19f else 21f
            color = Color.BLACK
            typeface = Typeface.MONOSPACE
        }
        val body = android.text.SpannableString(title + text)
        val name = "Newsis Ceylon Herbal"
        val start = body.indexOf(name)
        if (start >= 0) {
            body.setSpan(android.text.style.StyleSpan(Typeface.BOLD), start,
                start + name.length, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        val layout = StaticLayout.Builder.obtain(body,0,body.length,paint,width-16)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL).setLineSpacing(3f,1f).build()
        val logo = BitmapFactory.decodeResource(context.resources,R.drawable.newsis)
        val stamp = Rect(width/2-48,0,width/2+48,96)
        val height = 112 + layout.height + (code?.height ?: 0)
        val bitmap = createBitmap(width,128)
        val canvas = Canvas(bitmap)
        val pixels = IntArray(width*128)
        try {
            output.write(byteArrayOf(27,64))
            for (y in 0 until height step 128) {
                val rows = minOf(128,height-y)
                canvas.drawColor(Color.WHITE)
                canvas.withTranslation(y = -y.toFloat()) {
                    if (y==0) canvas.drawBitmap(logo,null,stamp,paint)
                    if (code!=null && y+128>112+layout.height) {
                        for (a in 0 until code.width) for (b in 0 until code.height) if (code[a,b]) {
                            canvas.drawPoint((width-code.width)/2f+a+0.5f,112f+layout.height+b+0.5f,paint)
                        }
                    }
                    canvas.translate(8f,112f)
                    layout.draw(canvas)
                }
                bitmap.getPixels(pixels,0,width,0,0,width,rows)
                val data = ByteArray(width/8*rows)
                for (i in 0 until width*rows) {
                    val c = pixels[i]
                    if (Color.red(c)*299+Color.green(c)*587+Color.blue(c)*114 < 160000)
                        data[i/8] = (data[i/8].toInt() or (128 shr (i%8))).toByte()
                }
                output.write(byteArrayOf(29,118,48,0,(width/8).toByte(),0,rows.toByte(),0))
                output.write(data)
            }
            output.write(byteArrayOf(10,10,10,10))
            output.flush()
        } finally {
            logo.recycle()
            bitmap.recycle()
        }
    }
}
