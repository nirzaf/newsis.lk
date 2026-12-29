package lk.newsis.sales

import android.content.ContextWrapper
import android.graphics.Paint
import android.graphics.Typeface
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

    @Test fun backgroundBanksSurviveReopenWithoutChangingTheQueueOrLedgerVersion() {
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0, state(2), JSONArray().put(event("pending")))
            db.cacheBanks(user, JSONObject().put("bankRevision", 2).put("banks", JSONArray().put("Bank A")))
            db.cacheBanks(user, JSONObject().put("bankRevision", 2).put("banks", JSONArray().put("Renamed Bank")))
            db.cacheBanks(user, JSONObject().put("bankRevision", 1))
        }
        Ledger(sandbox).use { db ->
            val saved = db.load()
            assertEquals("Renamed Bank", saved.getJSONObject("bankDirectory").getJSONArray("banks").getString(0))
            assertEquals(1, saved.getInt("version"))
            assertEquals("pending", saved.getJSONArray("queue").getJSONObject(0).getString("id"))
            db.activate(user.copy(user = "other@example.invalid"))
            assertFalse(db.load().has("bankDirectory"))
        }
    }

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

    @Test fun invoiceConflictPassesIndependentStopsAndRetriesOnBackgroundApproval() {
        fun record(id: String, type: String, payload: JSONObject = JSONObject()) = JSONObject()
            .put("id",id).put("deviceId",user.device).put("sessionId","shift")
            .put("type",type).put("payload",payload)
        val invoice = record("invoice","sale",JSONObject().put("cash",45000)).put("stopId","invoice")
        val rows = listOf(
            invoice,
            record("cancel","order",JSONObject().put("review","cancel_invoice").put("targetId","invoice")),
            record("collection","payment",JSONObject().put("allocations",JSONArray()
                .put(JSONObject().put("invoiceId","invoice")).put(JSONObject().put("invoiceId","older")))),
            record("return","return",JSONObject().put("invoiceId","older")),
            record("visit","visit").put("stopId","invoice"),
            record("other","sale").put("stopId","other"),
            record("close","checkout"),
        )
        val server = object : Delivery {
            val attempts = mutableListOf<String>()
            var approved = false
            var readOnly = false
            override fun confirmDevice(s: Session) {}
            override fun registration(s: Session) = JSONObject().put("readOnly",readOnly)
                .put("approvedIds",JSONArray().put(if (approved) "invoice" else "other"))
            override fun push(s: Session, payload: String): String {
                val id = JSONObject(payload).getString("id")
                attempts.add(id)
                if (id == "invoice") {
                    assertEquals(invoice.toString(),payload)
                    if (!approved) throw ApiFailure(409)
                }
                return "ERP-$id"
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,JSONObject(state(2)).put("events",JSONArray()).toString(),JSONArray())
            rows.forEachIndexed { index, body ->
                db.restore(user,index + 1L,body.getString("id"),JSONObject().put("event",body).put("state","Saved"))
            }
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("invoice","other"),server.attempts)
            assertEquals("Conflict",db.load().getJSONArray("queue").getJSONObject(0).getString("status"))
        }
        Ledger(sandbox).use { db ->
            assertFalse(OutboxWorker.drain(db,true,server))
            server.approved = true
            server.readOnly = true
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("invoice","other"),server.attempts)
            server.readOnly = false
            assertFalse(OutboxWorker.drain(db,api=server))
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("invoice","other","invoice","cancel","collection","return","visit","close"),server.attempts)
            val synced = db.load().getJSONArray("queue")
            rows.forEachIndexed { index, body ->
                assertEquals("ERP-" + body.getString("id"),synced.getJSONObject(index).getString("reference"))
            }
        }
    }

    @Test fun legacyConflictDoesNotReleaseAFailedFinancialDependencyOrLoseItsReceipt() {
        fun order(id: String, special: Boolean) = event(id).apply {
            val body = JSONObject(getString("payload")).put("type","order")
                .put("payload",JSONObject().put("special",special))
            put("payload",body.toString())
        }
        val legacy = order("legacy",true)
        val server = object : Delivery {
            val attempts = mutableListOf<String>()
            var approved = false
            override fun confirmDevice(s: Session) {}
            override fun registration(s: Session) = JSONObject().apply {
                if (approved) put("approvedIds", JSONArray().put("legacy"))
            }
            override fun push(s: Session, payload: String): String {
                val id = JSONObject(payload).getString("id")
                attempts.add(id)
                if (id == "legacy") {
                    assertEquals(legacy.getString("payload"),payload)
                    if (!approved) throw ApiFailure(409, ConflictMessage.receipt(
                        JSONObject().put("reason", "Pricing changed or requires review")))
                }
                if (id == "invoice" && attempts.count { it == id } == 1) throw ApiFailure(417)
                return "ERP-$id"
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(legacy).put(order("pre",false))
                .put(event("invoice")).put(event("payment").put("dependsOn","invoice")))
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("legacy","pre","invoice"),server.attempts)
            val rows = db.load().getJSONArray("queue")
            assertEquals("Conflict",rows.getJSONObject(0).getString("status"))
            val guidance = rows.getJSONObject(0).getString("error")
            assertTrue(guidance.contains("Pricing changed"))
            assertTrue(guidance.contains("manager"))
            assertEquals("ERP-pre",rows.getJSONObject(1).getString("reference"))
            assertEquals("Failed",rows.getJSONObject(2).getString("status"))
            assertEquals("Pending",rows.getJSONObject(3).getString("status"))
        }
        Ledger(sandbox).use { db ->
            assertFalse(OutboxWorker.drain(db,api=server))
            assertFalse(OutboxWorker.drain(db,true,server))
            assertEquals(listOf("legacy","pre","invoice","invoice","payment"),server.attempts)
            assertFalse(db.pending(user))
            server.approved = true
            assertFalse(OutboxWorker.drain(db,true,server))
            assertEquals(listOf("legacy","pre","invoice","invoice","payment","legacy"),server.attempts)
            assertEquals("ERP-legacy",db.load().getJSONArray("queue").getJSONObject(0).getString("reference"))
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
            val margin = if (width == 58) 1 else 3
            val unicode = 13 + 12*96 + 3 + margin + "*** DUPLICATE ***\n".length
            val stride = if (width == 58) 48 else 72
            assertArrayEquals(byteArrayOf(29,118,48,0,stride.toByte(),0),output.copyOfRange(unicode,unicode+6))
            val end = unicode + 8 + stride * (output[unicode+6].toInt() and 255)
            assertTrue(output.sliceArray(unicode+8 until end).count { it.toInt() != 0 } > 50)
            // Even a legacy request containing a QR reference ends right after the text.
            assertArrayEquals(byteArrayOf(10,10,10,10),output.copyOfRange(end,output.size))
            val aligned = ByteArrayOutputStream()
            Receipt.write(app,JSONObject().put("width",width).put("text","Name\n" + "-".repeat(if(width==58)30 else 42)),aligned)
            val indent = " ".repeat(margin)
            assertTrue(aligned.toString("US-ASCII").contains(indent + "Name\n" + indent + "-"))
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
