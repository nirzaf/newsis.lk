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

    // Do not send whitespace to the left and right of the logo and QR as pixels.
    private fun image(out: OutputStream, width: Int, height: Int, black: (Int, Int) -> Boolean) {
        val stride = (width + 7) / 8
        val data = ByteArray(stride * height)
        for (y in 0 until height) for (x in 0 until width) {
            if (black(x,y)) {
                val i = y * stride + x / 8
                data[i] = (data[i].toInt() or (128 shr (x % 8))).toByte()
            }
        }
        out.write(byteArrayOf(29,118,48,0,stride.toByte(),0,height.toByte(),0))
        out.write(data)
    }

    // Keep Android shaping for non-ASCII names and addresses, bounded to one band.
    private fun raster(out: OutputStream, width: Int, height: Int, draw: (Canvas) -> Unit) {
        val bitmap = createBitmap(width,minOf(128,height))
        val canvas = Canvas(bitmap)
        val pixels = IntArray(width * bitmap.height)
        try {
            for (y in 0 until height step bitmap.height) {
                val rows = minOf(bitmap.height,height-y)
                canvas.drawColor(Color.WHITE)
                canvas.withTranslation(y = -y.toFloat()) { draw(canvas) }
                bitmap.getPixels(pixels,0,width,0,0,width,rows)
                image(out,width,rows) { col,row ->
                    val c = pixels[row * width + col]
                    Color.red(c)*299+Color.green(c)*587+Color.blue(c)*114 < 160000
                }
            }
        } finally { bitmap.recycle() }
    }

    fun write(context: Context, request: JSONObject, output: OutputStream) {
        val width = when (request.getInt("width")) {
            58 -> 384
            80 -> 576
            else -> throw FieldError("Choose 58 or 80 mm paper.")
        }
        val text = request.getString("text")
        require(text.isNotBlank() && text.length <= 32000)
        val qr = request.optString("qr")
        require(qr.length <= 512)
        val code = if (qr.isBlank()) null else QRCodeWriter().encode(qr,BarcodeFormat.QR_CODE,128,128)
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = if (width == 384) 19f else 21f
            color = Color.BLACK
            typeface = Typeface.MONOSPACE
        }
        val out = output.buffered(4096)
        val logo = BitmapFactory.decodeResource(context.resources,R.drawable.newsis)
        out.write(byteArrayOf(27,64,27,97,1))
        try {
            raster(out,96,96) { canvas -> canvas.drawBitmap(logo,null,Rect(0,0,96,96),paint) }
        } finally { logo.recycle() }
        out.write(byteArrayOf(27,97,0))
        val columns = if (width == 384) 30 else 42
        val title = if (request.optBoolean("duplicate")) "*** DUPLICATE ***\n" else ""
        val body = (title + text).replace('“','"').replace('”','"').replace('‘',39.toChar())
            .replace('’',39.toChar()).replace('·','-').replace('–','-').replace('—','-')
        for (line in body.split('\n')) {
            // ESC, GS and other control bytes must never reach printer text mode.
            if (line.all { it in ' '..'~' }) {
                val bold = line.contains("Newsis Ceylon Herbal") && line.length <= columns
                if (bold) out.write(byteArrayOf(27,69,1))
                if (line.isEmpty()) out.write(10)
                for (row in line.chunked(columns)) {
                    out.write(row.toByteArray(Charsets.US_ASCII))
                    out.write(10)
                }
                if (bold) out.write(byteArrayOf(27,69,0))
            } else {
                val layout = StaticLayout.Builder.obtain(line,0,line.length,paint,width-16)
                    .setAlignment(Layout.Alignment.ALIGN_NORMAL).setLineSpacing(3f,1f).build()
                raster(out,width,layout.height) { canvas ->
                    canvas.translate(8f,0f)
                    layout.draw(canvas)
                }
            }
        }
        if (code != null) {
            out.write(byteArrayOf(27,97,1))
            image(out,code.width,code.height) { x,y -> code[x,y] }
            out.write(byteArrayOf(27,97,0))
        }
        out.write(byteArrayOf(10,10,10,10))
        out.flush()
    }
}
