package lk.newsis.sales

import android.content.ContextWrapper
import android.graphics.Paint
import android.graphics.Typeface
import com.google.zxing.BinaryBitmap
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import androidx.test.platform.app.InstrumentationRegistry
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class FieldSalesTest {
    private val app = InstrumentationRegistry.getInstrumentation().targetContext
    private val sandbox = object : ContextWrapper(app) {
        private val folder = File(app.cacheDir, UUID.randomUUID().toString()).apply { mkdirs() }
        override fun getNoBackupFilesDir() = folder
    }
    private val user = Session("test@example.invalid","test-device",UUID.randomUUID().toString(),
        UUID.randomUUID().toString(),System.currentTimeMillis()+600000,JSONArray())
    private fun state(qty: Int) = JSONObject().put("user",user.user).put("deviceId",user.device)
        .put("products",JSONArray().put(JSONObject().put("sku","N045").put("price",45000).put("stock",qty))).toString()
    private fun event(id: String, evidence: String = ""): JSONObject = JSONObject().put("id",id)
        .put("payload", JSONObject().put("deviceId",user.device).put("id",id).put("testPhoto",evidence).toString())

    @Test fun dataSurvivesCloseLogoutAndAccountSwitch() {
        val payload = "a".repeat(2_200_000)
        val sale = event("one",payload)
        val record = JSONObject(state(1)).put("events", JSONArray().put(sale)).toString()
        Ledger(sandbox).use { db ->
            db.activate(user)
            assertFalse(db.load().has("lastSync"))
            db.recordDownload(user)
            db.commit(0,record,JSONArray().put(sale))
            db.logout()
            assertThrows(FieldError::class.java) { db.load() }
            db.activate(user.copy(user="other@example.invalid"))
            assertTrue(db.load().isNull("state"))
            assertFalse(db.load().has("lastSync"))
            assertEquals(0,db.load().getJSONArray("queue").length())
        }
        val header=File(sandbox.noBackupFilesDir,"sales.db").inputStream().use { it.readNBytes(16) }
        assertFalse(String(header).startsWith("SQLite format"))
        Ledger(sandbox).use { db ->
            db.activate(user)
            assertTrue(db.load().getLong("lastSync") > 0L)
            assertEquals(record,db.load().getString("state"))
            assertEquals(sale.getString("payload"),db.claim(user)?.body)
            db.activate(user.copy(expires=1L))
            assertThrows(FieldError::class.java) { db.session() }
        }
    }

    @Test fun rollbackAndOptimisticConcurrency() {
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(2),JSONArray())
            assertThrows(IllegalArgumentException::class.java) { db.commit(1,state(-1),JSONArray()) }
            assertThrows(Exception::class.java) { db.commit(1,state(1),JSONArray().put(event("a")).put(event("a"))) }
            assertEquals(state(2),db.load().getString("state"))
            assertEquals(0,db.load().getJSONArray("queue").length())
            assertEquals(2L,db.commit(1,state(1),JSONArray().put(event("a"))))
            assertThrows(FieldError::class.java) { db.commit(1,state(0),JSONArray()) }
            assertEquals(1,db.load().getJSONArray("queue").length())
        }
    }

    @Test fun atomicSaleChecksLocalStockAndInvoice() {
        val lines = JSONArray().put(JSONObject().put("sku","N045").put("qty",2)
            .put("price",45000).put("discountBps",0).put("taxBps",0))
        val invoice = JSONObject().put("reference","TEMP-1").put("customerId","SHOP-1")
            .put("total",90000).put("paid",20000).put("lines",lines).put("id","one")
        val payload = JSONObject(invoice.toString()).put("cash",20000)
        val body = JSONObject().put("deviceId",user.device).put("sessionId","session").put("id","one")
            .put("type","sale").put("payload",payload)
        val events = JSONArray().put(JSONObject().put("id","one").put("payload",body.toString()))
        fun snapshot(q: Int, sold: Boolean) = JSONObject(state(q)).put("sessionId","session")
            .put("invoices",if (sold) JSONArray().put(invoice) else JSONArray()).toString()
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,snapshot(1,false),JSONArray())
            assertThrows(FieldError::class.java) { db.commit(1,snapshot(0,true),events) }
            assertEquals(0,db.load().getJSONArray("queue").length())
            db.commit(1,snapshot(2,false),JSONArray())
            assertThrows(IllegalArgumentException::class.java) { db.commit(2,snapshot(1,true),events) }
            db.commit(2,snapshot(0,true),events)
            assertEquals(snapshot(0,true),db.load().getString("state"))
            assertEquals("one",db.claim(user)?.id)
        }
    }

    @Test fun reviewConflictRetainsPayloadAndBlocksDependentRows() {
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0, state(1), JSONArray().put(event("first")).put(event("second").put("dependsOn","first")))
            val claim = requireNotNull(db.claim(user))
            db.finish(user, claim, null, false, "Review", conflict = true)
            assertNull(db.claim(user))
            assertEquals("Conflict", db.load().getJSONArray("queue").getJSONObject(0).getString("status"))
            db.retry(user)
            assertNull(db.claim(user))
            db.retry(user, setOf("second"))
            assertNull(db.claim(user))
            db.retry(user, setOf(claim.id))
            val retry = requireNotNull(db.claim(user))
            assertEquals(claim.body, retry.body)
            db.finish(user, retry, "ERP", false, null)
            assertEquals("second", db.claim(user)?.id)
        }
    }

    @Test fun secureRecoveryKeepsOriginalIdAndExpiresOnlyAcknowledgedEvidence() {
        val id = UUID.randomUUID().toString()
        val body = JSONObject().put("id",id).put("deviceId",user.device).put("type","checkin")
            .put("createdAt","2024-01-01T00:00:00Z").put("location",JSONObject().put("latitude",7))
            .put("payload",JSONObject().put("photo","test-photo").put("stock",JSONObject().put("N045",1)))
        val response = JSONObject().put("event",body).put("state","Saved")
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,JSONObject(state(1)).put("events",JSONArray()).toString(),JSONArray())
            assertThrows(IllegalArgumentException::class.java) { db.restore(user,1,"another-id",response) }
            db.restore(user,1,id,response)
            assertThrows(IllegalArgumentException::class.java) { db.restore(user,2,id,response) }
            db.expireEvidence(user)
            assertEquals("test-photo",JSONObject(db.pendingBody(user,id)).getJSONObject("payload").getString("photo"))
        }
        Ledger(sandbox).use { db ->
            val claim = requireNotNull(db.claim(user))
            assertEquals(id,claim.id)
            assertEquals(body.toString(),claim.body)
            db.finish(user,claim,"SHIFT",false,null)
            db.expireEvidence(user)
            val saved = JSONObject(db.load().getString("state")).getJSONArray("events").getJSONObject(0)
            assertFalse(saved.getJSONObject("payload").has("photo"))
            assertFalse(saved.has("location"))
            assertEquals(1,saved.getJSONObject("payload").getJSONObject("stock").getInt("N045"))
            assertEquals(saved.toString(),db.pendingBody(user,id))
        }
    }

    @Test fun expiredWindowBlocksNewEventsButRetainsPendingWork() {
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(event("first")))
            val expired = JSONObject(state(1)).put("workWindow", JSONObject().put("hours",12)
                .put("at", System.currentTimeMillis()-Ledger.lifetime))
            assertThrows(FieldError::class.java) { db.commit(1,expired.toString(),JSONArray().put(event("later"))) }
            assertEquals("first",db.claim(user)?.id)
            assertEquals(1,db.load().getJSONArray("queue").length())
        }
    }

    @Test fun fifoLeaseAndManualRetry() {
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(event("a")).put(event("b").put("dependsOn","a")))
            val lease = requireNotNull(db.claim(user))
            Ledger(sandbox).use { other -> assertNull(other.claim(user)) }
            db.finish(user,lease,null,false,"Review")
            assertNull(db.claim(user))
            db.retry(user)
            val retry = requireNotNull(db.claim(user))
            db.finish(user,lease,"stale",false,null)
            assertNull(db.claim(user))
            db.finish(user,retry,"INV-1",false,null)
            assertEquals("b",db.claim(user)?.id)
            assertEquals("INV-1",db.load().getJSONArray("queue").getJSONObject(0).getString("reference"))
        }
    }

    @Test fun deliveryRecoversAfterLostResponseAndLocksRevokedDevice() {
        val server = object : Delivery {
            val receipts = mutableMapOf<String,String>()
            var approved = true
            var pushes = 0
            override fun confirmDevice(s: Session) {
                if (!approved) throw ApiFailure(403)
            }
            override fun push(s: Session, payload: String): String {
                confirmDevice(s)
                val id = JSONObject(payload).getString("id")
                val reference = receipts.getOrPut(id) { "INV-" + (receipts.size+1) }
                if (++pushes == 1) throw java.io.IOException()
                return reference
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(event("first")).put(event("second")))
            assertTrue(OutboxWorker.drain(db,api=server))
            assertEquals("Pending",db.load().getJSONArray("queue").getJSONObject(0).getString("status"))
            assertTrue(OutboxWorker.drain(db,api=server))
            assertEquals(1,server.pushes)
        }
        Ledger(sandbox).use { db ->
            assertFalse(OutboxWorker.drain(db,true,server))
            assertEquals(3,server.pushes)
            assertEquals(2,server.receipts.size)
            val queue = db.load().getJSONArray("queue")
            assertEquals("INV-1",queue.getJSONObject(0).getString("reference"))
            assertEquals("INV-2",queue.getJSONObject(1).getString("reference"))
            server.approved = false
            assertThrows(ApiFailure::class.java) { OutboxWorker.drain(db,api=server) }
            assertThrows(FieldError::class.java) { db.load() }
            db.activate(user)
            assertEquals(2,db.load().getJSONArray("queue").length())
        }
    }

    @Test fun rasterReceiptsIncludeNonemptyBands() {
        val font = Paint().apply { typeface = Typeface.MONOSPACE }
        for (glyph in listOf("අ","அ","A")) assertTrue("Missing printer glyph $glyph",font.hasGlyph(glyph))
        for (width in listOf(58,80)) {
            val bytes = ByteArrayOutputStream()
            Receipt.write(app,JSONObject().put("width",width).put("text","සිංහල தமிழ் NEWSIS")
                .put("qr","N-Test").put("duplicate",true),bytes)
            val output = bytes.toByteArray()
            assertArrayEquals(byteArrayOf(27,64,27,97,1,29,118,48,0,12,0,96,0),output.copyOfRange(0,13))
            val unicode = 13 + 12*96 + 3 + "*** DUPLICATE ***\n".length
            val stride = if (width == 58) 48 else 72
            assertArrayEquals(byteArrayOf(29,118,48,0,stride.toByte(),0),output.copyOfRange(unicode,unicode+6))
            val end = output.size - 7
            val qr = end - 16*128
            assertTrue(output.sliceArray(unicode+8 until qr-11).count { it.toInt() != 0 } > 50)
            assertArrayEquals(byteArrayOf(29,118,48,0,16,0,-128,0),output.copyOfRange(qr-8,qr))
            val paper = ByteArrayOutputStream()
            for (i in qr until end) {
                val value = output[i].toInt()
                for (bit in 7 downTo 0) paper.write(if ((value and (1 shl bit)) != 0) 0 else 255)
            }
            val image = PlanarYUVLuminanceSource(paper.toByteArray(),128,128,0,0,128,128,false)
            assertEquals("N-Test",QRCodeReader().decode(BinaryBitmap(HybridBinarizer(image))).text)
        }
    }

    @Test fun fastTextDoesNotExecuteControlBytes() {
        val bytes = ByteArrayOutputStream()
        Receipt.write(app,JSONObject().put("width",80).put("text","Net 2,403.00\nCustomer \u001b@\n" + "X".repeat(42)),bytes)
        val printed = bytes.toString("US-ASCII")
        assertTrue(printed.contains("Net 2,403.00\n"))
        assertFalse(printed.contains("Customer \u001b@"))
        assertTrue(printed.contains("X".repeat(42)))
        assertTrue(bytes.size() < 9000)
    }
}
