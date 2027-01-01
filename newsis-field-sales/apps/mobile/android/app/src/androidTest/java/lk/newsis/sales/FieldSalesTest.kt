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

    @Test fun expenseJournalSurvivesReopenAndDoesNotChangeSalesLedger() {
        val original = JSONObject().put("queue",JSONArray().put(JSONObject()
            .put("id",UUID.randomUUID().toString()).put("receipt","a".repeat(2_100_000)))).toString()
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(2),JSONArray())
            assertEquals(0L,db.expenseLoad(user).getLong("version"))
            assertEquals(1L,db.expenseSave(user,0,original).getLong("version"))
            assertThrows(FieldError::class.java) { db.expenseSave(user,0,"{}") }
            assertEquals(1L,db.load().getLong("version"))
            assertEquals(0,db.load().getJSONArray("queue").length())
            db.logout()
        }
        Ledger(sandbox).use { db ->
            val other = user.copy(user="other@example.invalid",sid=UUID.randomUUID().toString())
            db.activate(other)
            assertEquals(0L,db.expenseLoad(other).getLong("version"))
            assertThrows(FieldError::class.java) { db.expenseLoad(user) }
            db.activate(user)
            assertEquals(original,db.expenseLoad(user).getString("body"))
            assertEquals(1L,db.expenseLoad(user).getLong("version"))
            assertEquals(1L,db.load().getLong("version"))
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

    @Test fun bottleTransferWaitsForItsEarlierCollectionWhileOtherStopsContinue() {
        // ERPNext checks the vehicle empties balance when the transfer arrives.
        var clock = System.currentTimeMillis()
        fun record(id: String, type: String, payload: JSONObject = JSONObject()) = JSONObject()
            .put("id",id).put("deviceId",user.device).put("sessionId","shift")
            .put("type",type).put("payload",payload).put("stopId",id)
        val bottles = JSONArray().put(JSONObject().put("sku","PKG-BTL-005").put("qty",2))
        val rows = listOf(
            record("bottles","sale",JSONObject().put("bottleReturns",bottles)),
            record("transfer","bottle_transfer",JSONObject().put("lines",bottles)),
            record("later","sale"),
        )
        val server = object : Delivery {
            val attempts = mutableListOf<String>()
            var available = false
            var collected = false
            override fun confirmDevice(s: Session) {}
            override fun push(s: Session, payload: String): String {
                val id = JSONObject(payload).getString("id")
                attempts.add(id)
                if (id == "bottles") {
                    if (!available) throw ApiFailure(503)
                    collected = true
                }
                if (id == "transfer" && !collected) throw ApiFailure(417)
                return "ERP-$id"
            }
        }
        Ledger(sandbox) { clock }.use { db ->
            db.activate(user)
            db.commit(0,JSONObject(state(2)).put("events",JSONArray()).toString(),JSONArray())
            rows.forEachIndexed { index, body ->
                db.restore(user,index + 1L,body.getString("id"),JSONObject().put("event",body).put("state","Saved"))
            }
            OutboxWorker.drain(db,api=server)
            assertEquals(listOf("bottles","later"),server.attempts)
            val waiting = db.load().getJSONArray("queue").getJSONObject(1)
            assertEquals("Pending",waiting.getString("status"))
            assertEquals("dependency",waiting.getString("issue"))
            server.available = true
            clock += RetryPolicy.maxDelay * 2
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("bottles","later","bottles","transfer"),server.attempts)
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
            Receipt.write(JSONObject().put("width",width).put("text","සිංහල தமிழ் NEWSIS")
                .put("qr","N-Test").put("duplicate",true),bytes)
            val output = bytes.toByteArray()
            val reset = byteArrayOf(27,64,27,97,0)
            assertArrayEquals(reset,output.copyOfRange(0,reset.size))
            val margin = if (width == 58) 1 else 3
            val heading = (" ".repeat(margin) + "*** DUPLICATE ***\n").toByteArray(Charsets.US_ASCII)
            val unicode = reset.size + heading.size
            assertArrayEquals(heading,output.copyOfRange(reset.size,unicode))
            val stride = if (width == 58) 48 else 72
            assertArrayEquals(byteArrayOf(29,118,48,0,stride.toByte(),0),output.copyOfRange(unicode,unicode+6))
            val end = unicode + 8 + stride * (output[unicode+6].toInt() and 255)
            assertTrue(output.sliceArray(unicode+8 until end).count { it.toInt() != 0 } > 50)
            // Even a legacy request containing a QR reference ends right after the text.
            assertArrayEquals(byteArrayOf(10,10,10,10),output.copyOfRange(end,output.size))
            val aligned = ByteArrayOutputStream()
            Receipt.write(JSONObject().put("width",width).put("text","Name\n" + "-".repeat(if(width==58)30 else 42)),aligned)
            val indent = " ".repeat(margin)
            val expected = indent + "Name\n" + indent + "-".repeat(if(width==58)30 else 42) + "\n".repeat(5)
            assertArrayEquals(reset + expected.toByteArray(Charsets.US_ASCII),aligned.toByteArray())
        }
    }

    @Test fun fastTextDoesNotExecuteControlBytes() {
        val bytes = ByteArrayOutputStream()
        Receipt.write(JSONObject().put("width",80).put("text","Net 2,403.00\nCustomer \u001b@\n" + "X".repeat(42)),bytes)
        val printed = bytes.toString("US-ASCII")
        assertTrue(printed.contains("Net 2,403.00\n"))
        assertFalse(printed.contains("Customer \u001b@"))
        assertTrue(printed.contains("X".repeat(42)))
        assertTrue(bytes.size() < 9000)
    }

    private fun queued(id: String, type: String = "order", stop: String = id, payload: JSONObject = JSONObject()): JSONObject {
        val body = JSONObject().put("id",id).put("deviceId",user.device).put("sessionId","shift")
            .put("type",type).put("payload",payload).put("stopId",stop)
        return JSONObject().put("id",id).put("payload",body.toString())
    }

    private open class TestServer : Delivery {
        val sent = mutableListOf<String>()
        override fun confirmDevice(s: Session) = Unit
        override fun push(s: Session, payload: String): String {
            val id = JSONObject(payload).getString("id")
            sent.add(id)
            return "ERP-$id"
        }
    }

    @Test fun lateSuccessCannotAdvanceTheSyncClockOrAcknowledgeAnotherOwnersClaim() {
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("one")))
            val first = requireNotNull(db.claim(user))
            db.finish(user,first,null,true,"Temporary")
            db.retry(user)
            val current = requireNotNull(db.claim(user))
            db.finish(user,first,"STALE",false,null)
            assertFalse(db.load().has("lastSync"))
            db.activate(user.copy(user="other@example.invalid",sid="another-session"))
            db.finish(db.session(),current,"OTHER",false,null)
            assertFalse(db.load().has("lastSync"))
            db.activate(user)
            assertEquals("Syncing",db.load().getJSONArray("queue").getJSONObject(0).getString("status"))
            db.finish(user,current,"ERP-one",false,null)
            assertTrue(db.load().has("lastSync"))
        }
    }

    @Test fun missingOrMalformedReceiptNeverConfirmsAndIndependentStopsDrain() {
        val server = object : TestServer() {
            override fun push(s: Session, payload: String): String {
                val ref = super.push(s,payload)
                return when (ref) {
                    "ERP-a" -> " "
                    "ERP-b" -> throw org.json.JSONException("private")
                    else -> ref
                }
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("a")).put(queued("b")).put(queued("c")))
            assertTrue(OutboxWorker.drain(db,api=server))
            val q = db.load().getJSONArray("queue")
            for (i in 0..1) {
                assertEquals("Pending",q.getJSONObject(i).getString("status"))
                assertFalse(q.getJSONObject(i).has("reference"))
                assertFalse(q.getJSONObject(i).getString("error").contains("private"))
            }
            assertEquals("ERP-c", q.getJSONObject(2).getString("reference"))
        }
    }

    @Test fun failedBackupProtectsItsCustomerAndStopButLetsOtherStopsContinue() {
        val server = object : TestServer() {
            var unavailable = true
            override fun registration(s: Session) = JSONObject().put("recovery",true)
            override fun backup(s: Session,payload: String,conflict: Boolean): Boolean {
                if (unavailable && JSONObject(payload).getString("id") == "outlet") throw ApiFailure(500)
                return true
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray()
                .put(queued("outlet","customer",payload=JSONObject().put("id","shop")))
                .put(queued("order","order","stop-a",JSONObject().put("customerId","shop")))
                .put(queued("follow","visit","stop-a"))
                .put(queued("other","order","stop-b"))
                .put(queued("end","checkout")))
            assertTrue(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("other"),server.sent)
        }
        Ledger(sandbox).use { db ->
            server.unavailable = false
            assertFalse(OutboxWorker.drain(db,true,server))
            assertEquals(listOf("other","outlet","order","follow","end"),server.sent)
        }
    }
    @Test fun disabledBackupNeverGrantsPermissionAndPermanentRejectionsWaitForManualRetry() {
        val server = object : TestServer() {
            var allow = false
            override fun registration(s: Session) = JSONObject().put("recovery",true)
            override fun backup(s: Session, payload: String, conflict: Boolean): Boolean {
                if (allow) return true
                return when (JSONObject(payload).getString("id")) {
                    "blocked" -> false
                    "failed" -> throw ApiFailure(417)
                    else -> true
                }
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("blocked")).put(queued("failed")).put(queued("other")))
            assertTrue(OutboxWorker.drain(db,api=server))
            val q = db.load().getJSONArray("queue")
            assertEquals("backup", q.getJSONObject(0).getString("issue"))
            assertFalse(q.getJSONObject(0).getBoolean("backedUp"))
            assertEquals("Failed",q.getJSONObject(1).getString("status"))
            assertEquals(listOf("other"),server.sent)
            server.allow = true
            assertFalse(OutboxWorker.drain(db,true,server))
            assertEquals(listOf("other","blocked","failed"),server.sent)
        }
    }

    @Test fun serverRateLimitSurvivesRestartAndManualRetry() {
        var clock = System.currentTimeMillis()
        val deadline = clock + 300_000
        val server = object : TestServer() {
            var calls = 0
            override fun push(s: Session,payload: String): String {
                if (++calls == 1) throw ApiFailure(429,serverRetryAt=deadline)
                return super.push(s,payload)
            }
        }
        Ledger(sandbox) { clock }.use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("first")).put(queued("other")))
            assertTrue(OutboxWorker.drain(db,api=server))
            val q = db.load().getJSONArray("queue").getJSONObject(0)
            assertEquals(1,q.getInt("attempts"))
            assertEquals(clock,q.getLong("lastAttempt"))
            assertEquals(deadline,q.getLong("serverRetryAt"))
            assertEquals(deadline,q.getLong("retryAt"))
        }
        Ledger(sandbox) { clock }.use { db ->
            clock = deadline-1
            assertTrue(OutboxWorker.drain(db,true,server))
            assertEquals(1,server.calls)
            assertTrue(db.load().getJSONObject("syncHealth").getBoolean("serverLimit"))
            clock++
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("first","other"),server.sent)
            assertFalse(db.load().has("syncHealth"))
        }
    }

    @Test fun staleLeaseFromADeadProcessReplaysOnlyTheOriginalAfterTimeout() {
        var clock = System.currentTimeMillis()
        val original = queued("a")
        val receipts = mutableMapOf<String,String>()
        val server = object : TestServer() {
            override fun push(s: Session,payload: String): String {
                assertEquals(original.getString("payload"),payload)
                return receipts.getOrPut(JSONObject(payload).getString("id")) { super.push(s,payload) }
            }
        }
        val first = Ledger(sandbox) { clock }.use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(original))
            requireNotNull(db.claim(user)).also { server.push(user,it.body) }
            // Process dies after the server commits, before local acknowledgement.
        }
        Ledger(sandbox) { clock }.use { db ->
            clock += RetryPolicy.lease-1
            assertTrue(OutboxWorker.drain(db,true,server))
            assertFalse(db.load().has("lastSync"))
            clock++
            assertFalse(OutboxWorker.drain(db,api=server))
            assertFalse(db.finish(user,first,null,false,"Review",conflict=true))
            val row = db.load().getJSONArray("queue").getJSONObject(0)
            assertEquals("ERP-a",row.getString("reference"))
            assertEquals(2,row.getInt("attempts"))
            assertEquals(listOf("a"),server.sent)
        }
    }

    @Test fun clockRollbackCannotStrandALeaseAndANewApprovalCannotJumpALiveLease() {
        var clock = System.currentTimeMillis()
        Ledger(sandbox) { clock }.use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("a")).put(queued("b")))
            db.finish(user,requireNotNull(db.claim(user)),null,false,"Review",conflict=true)
            val later = requireNotNull(db.claim(user))
            db.retry(user,setOf("a"))
            assertNull(db.claim(user))
            clock -= 86_400_000
            db.retry(user)
            assertEquals("a",db.claim(user)?.id)
            assertFalse(db.finish(user,later,"LATE",false,null))
            assertFalse(db.load().has("lastSync"))
        }
    }

    @Test fun concurrentForegroundAndBackgroundDrainsCannotDoubleBackUpOrDeliver() {
        val entered = java.util.concurrent.CountDownLatch(1)
        val release = java.util.concurrent.CountDownLatch(1)
        val server = object : TestServer() {
            var backups = 0
            override fun registration(s: Session) = JSONObject().put("recovery",true)
            override fun backup(s: Session,payload: String,conflict: Boolean): Boolean {
                backups++
                entered.countDown()
                assertTrue(release.await(20,java.util.concurrent.TimeUnit.SECONDS))
                return true
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("first")))
            val task = java.util.concurrent.FutureTask<Boolean> {
                Ledger(sandbox).use { OutboxWorker.drain(it,api=server) }
            }
            Thread(task).start()
            try {
                assertTrue(entered.await(20,java.util.concurrent.TimeUnit.SECONDS))
                assertTrue(OutboxWorker.drain(db,true,server))
                assertTrue(OutboxWorker.drain(db,api=server))
                assertEquals(1,server.backups)
                assertTrue(server.sent.isEmpty())
            } finally { release.countDown() }
            assertFalse(task.get(20,java.util.concurrent.TimeUnit.SECONDS))
            assertEquals(listOf("first"),server.sent)
        }
    }

    @Test fun csrfStopsOnlyTheExpiredLoginAndPreservesTheQueue() {
        val server = object : TestServer() {
            override fun push(s: Session,payload: String): String = throw ApiFailure(417,csrf=true)
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("first")))
            assertThrows(ApiFailure::class.java) { OutboxWorker.drain(db,api=server) }
            assertThrows(FieldError::class.java) { db.session() }
            db.activate(user.copy(sid="renewed"))
            val row = db.load().getJSONArray("queue").getJSONObject(0)
            assertEquals("Pending",row.getString("status"))
            assertEquals("auth",row.getString("issue"))
            assertFalse(OutboxWorker.drain(db,api=TestServer()))
        }
    }

    @Test fun unknownRestoresAndCircularLinksCannotPost() {
        val server = TestServer()
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,JSONObject(state(1)).put("events",JSONArray()).toString(),JSONArray())
            val bad = JSONObject(queued("bad").getString("payload"))
            assertThrows(IllegalArgumentException::class.java) {
                db.restore(user,1,"bad",JSONObject().put("state","Unknown").put("event",bad))
            }
            fun link(a: String,b: String) = queued(a,payload=JSONObject().put("targetId",b))
            db.commit(1,state(1),JSONArray().put(link("a","b")).put(link("b","a")).put(queued("other")))
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("other"),server.sent)
            assertEquals("dependency",db.load().getJSONArray("queue").getJSONObject(0).getString("issue"))
        }
    }

    @Test fun encryptedV1AndV2QueuesUpgradeWithoutReplacingRecordsOrKeys() = upgradeQueues(false)

    @Test fun failedUpgradeRollsBackAllSchemaChangesBeforeRetry() = upgradeQueues(true)

    private fun upgradeQueues(interrupt: Boolean) {
        System.loadLibrary("sqlcipher")
        for (schema in 1..2) {
            val fixture = object : ContextWrapper(sandbox) {
                private val folder = File(sandbox.noBackupFilesDir,"upgrade-$schema").apply { mkdirs() }
                override fun getNoBackupFilesDir() = folder
            }
            val file = File(fixture.noBackupFilesDir,"sales.db")
            val key = Vault.open(fixture,file)
            val original = queued("original").getString("payload")
            try {
                net.zetetic.database.sqlcipher.SQLiteDatabase.openOrCreateDatabase(file,key,null) { _,e -> throw e }.use { old ->
                    old.execSQL("CREATE TABLE auth(id INTEGER PRIMARY KEY,user TEXT,device TEXT,sid TEXT,csrf TEXT,expires INTEGER,roles TEXT)")
                    old.execSQL("CREATE TABLE ledger(user TEXT,device TEXT,version INTEGER,state TEXT,last_sync INTEGER, PRIMARY KEY(user,device))")
                    old.execSQL("""CREATE TABLE outbox(id TEXT PRIMARY KEY,user TEXT NOT NULL,device TEXT NOT NULL,body TEXT NOT NULL,
                        dependency TEXT,status TEXT NOT NULL,tries INTEGER DEFAULT 0,next_run INTEGER DEFAULT 0,error TEXT,reference TEXT)""")
                    old.execSQL("INSERT INTO ledger VALUES(?,?,9,?,123)",arrayOf(user.user,user.device,state(2)))
                    old.execSQL("INSERT INTO outbox VALUES('original',?,?,?,NULL,'Pending',4,0,NULL,NULL)",arrayOf(user.user,user.device,original))
                    if (schema == 2) old.execSQL("ALTER TABLE outbox ADD COLUMN backed_up INTEGER NOT NULL DEFAULT 1")
                    // Simulate an error on the last DDL statement after the columns are added.
                    if (interrupt) old.execSQL("CREATE TABLE sync_pause(fault INTEGER)")
                    old.version = schema
                }
            } finally { key.fill(0) }
            if (interrupt) {
                val failure = assertThrows(Exception::class.java) { Ledger(fixture).close() }
                assertTrue(failure.message.orEmpty().contains("sync_pause"))
                val unchangedKey = Vault.open(fixture,file)
                try {
                    net.zetetic.database.sqlcipher.SQLiteDatabase.openOrCreateDatabase(file,unchangedKey,null) { _,e -> throw e }.use { old ->
                        assertEquals(schema,old.version)
                        old.rawQuery("SELECT * FROM outbox", emptyArray<String>()).use { row ->
                            assertTrue(row.moveToFirst())
                            assertEquals(-1,row.getColumnIndex("last_attempt"))
                            assertEquals(schema == 2,row.getColumnIndex("backed_up") >= 0)
                            assertEquals(original,row.getString(row.getColumnIndexOrThrow("body")))
                            assertEquals("Pending",row.getString(row.getColumnIndexOrThrow("status")))
                        }
                        old.execSQL("ALTER TABLE sync_pause RENAME TO injected_fault")
                    }
                } finally { unchangedKey.fill(0) }
            }
            Ledger(fixture).use { db ->
                db.activate(user)
                val saved = db.load()
                assertEquals(9,saved.getInt("version"))
                assertEquals(123,saved.getInt("lastSync"))
                assertEquals(state(2),saved.getString("state"))
                assertEquals(schema == 2,saved.getJSONArray("queue").getJSONObject(0).getBoolean("backedUp"))
                assertEquals(original,db.pendingBody(user,"original"))
            }
            Ledger(fixture).use { db ->
                val claim = requireNotNull(db.claim(user))
                assertEquals(5,claim.attempt)
                assertEquals(original,claim.body)
            }
        }
    }

    @Test fun unreadableEnvelopeOrEncryptedPageNeverResetsTheOriginalStore() {
        val body = queued("protected")
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(body))
        }
        val file = File(sandbox.noBackupFilesDir,"sales.db")
        val envelope = File(sandbox.noBackupFilesDir,"field-key.v1")
        val original = file.readBytes()
        val wrapped = envelope.readBytes()
        val damaged = original.clone().apply { this[0] = (this[0].toInt() xor 1).toByte() }
        try {
            envelope.writeBytes(wrapped.copyOf(10))
            assertThrows(IllegalStateException::class.java) { Ledger(sandbox).close() }
            assertArrayEquals(original,file.readBytes())
            assertEquals(10L,envelope.length())
            envelope.writeBytes(wrapped)
            file.writeBytes(damaged)
            assertThrows(Exception::class.java) { Ledger(sandbox).close() }
            assertArrayEquals(damaged,file.readBytes())
            assertArrayEquals(wrapped,envelope.readBytes())
        } finally {
            // Only this throwaway synthetic fixture has a known good copy.
            file.writeBytes(original)
            envelope.writeBytes(wrapped)
        }
        Ledger(sandbox).use { db ->
            assertEquals(body.getString("payload"),db.pendingBody(user,"protected"))
        }
    }

    @Test fun damagedRecordCannotBeSubmittedOrErasedByRetry() {
        val bad = queued("bad","payment",payload=JSONObject().put("allocations",JSONArray().put(1)))
        val server = object : TestServer() {
            val backups = mutableListOf<String>()
            override fun registration(s: Session) = JSONObject().put("recovery",true)
            override fun backup(s: Session,payload: String,conflict: Boolean): Boolean {
                backups.add(JSONObject(payload).getString("id"))
                return true
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(bad).put(queued("tail")))
            repeat(2) { OutboxWorker.drain(db,true,server) }
            assertEquals("damaged",db.load().getJSONArray("queue").getJSONObject(0).getString("issue"))
            assertEquals(bad.getString("payload"),db.pendingBody(user,"bad"))
            assertEquals(listOf("tail"),server.backups)
            assertTrue(server.sent.isEmpty())
        }
    }

    @Test fun thousandMixedEventsSurviveReopenAndRepeatedResponseLoss() {
        var clock = System.currentTimeMillis()
        val batch = JSONArray()
        repeat(500) { n ->
            val root = "order-$n"
            batch.put(queued(root))
            batch.put(queued("visit-$n","visit",root).put("dependsOn",root))
        }
        val server = object : TestServer() {
            val receipts = mutableMapOf<String,String>()
            val interrupted = mutableSetOf<String>()
            var calls = 0
            override fun registration(s: Session) = JSONObject().put("recovery",true)
            override fun backup(s: Session,payload: String,conflict: Boolean) = true
            override fun push(s: Session,payload: String): String {
                val row = JSONObject(payload)
                val id = row.getString("id")
                if (row.getString("type") == "visit") assertTrue(receipts.containsKey(row.getString("stopId")))
                calls++
                if (calls % 37 == 0 && interrupted.add(id)) throw ApiFailure(503)
                val ref = receipts.getOrPut(id) { super.push(s,payload) }
                if (calls % 19 == 0 && interrupted.add(id)) throw java.io.IOException()
                return ref
            }
        }
        Ledger(sandbox) { clock }.use { db ->
            db.activate(user)
            db.commit(0,state(1),batch)
            assertEquals(1000,db.load().getJSONArray("queue").length())
        }
        var rounds = 0
        do {
            val more = Ledger(sandbox) { clock }.use { db -> OutboxWorker.drain(db,api=server) }
            clock += 60_000
            assertTrue(++rounds <= 80)
        } while (more)
        Ledger(sandbox) { clock }.use { db ->
            val rows = db.load().getJSONArray("queue")
            assertEquals(1000,rows.length())
            assertEquals(1000,server.sent.size)
            assertEquals(1000,server.receipts.size)
            assertTrue(server.calls > server.sent.size)
            for (i in 0 until rows.length()) {
                val row = rows.getJSONObject(i)
                assertEquals("Synced",row.getString("status"))
                assertEquals(server.receipts.getValue(row.getString("id")),row.getString("reference"))
            }
        }
    }

    @Test fun missingLegacyReceiptCannotExpireEvidenceOrReleaseDependentWork() {
        val customer = queued("shop","customer",payload=JSONObject().put("id","shop").put("photo","keep"))
        val body = JSONObject(customer.getString("payload")).put("createdAt","2020-01-01T00:00:00Z")
        customer.put("payload",body.toString())
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,JSONObject(state(1)).put("events",JSONArray().put(body)).toString(),JSONArray()
                .put(customer).put(queued("related",payload=JSONObject().put("customerId","shop")))
                .put(queued("other")))
        }
        val file = File(sandbox.noBackupFilesDir,"sales.db")
        val key = Vault.open(sandbox,file)
        try {
            net.zetetic.database.sqlcipher.SQLiteDatabase.openOrCreateDatabase(file,key,null) { _,e -> throw e }.use {
                it.execSQL("UPDATE outbox SET status='Synced',reference=' ' WHERE id='shop'")
            }
        } finally { key.fill(0) }
        Ledger(sandbox).use { db ->
            db.expireEvidence(user)
            assertEquals(body.toString(),db.pendingBody(user,"shop"))
            val server = TestServer()
            OutboxWorker.drain(db,true,server)
            assertEquals(listOf("other"),server.sent)
            val row = db.load().getJSONArray("queue").getJSONObject(0)
            assertEquals("Failed",row.getString("status"))
            assertFalse(row.has("reference"))
            assertEquals("damaged",row.getString("issue"))
            assertTrue(db.updateBlocked())
        }
    }

    @Test fun damagedPaymentIsConfinedToKnownCustomerStopAndInvoiceLinks() {
        val bad = queued("bad","payment",payload=JSONObject().put("customerId","one")
            .put("allocations",JSONArray().put(1).put(JSONObject().put("invoiceId","invoice"))))
        val server = TestServer()
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(bad)
                .put(queued("same",payload=JSONObject().put("customerId","one")))
                .put(queued("visit","visit","bad"))
                .put(queued("linked","return",payload=JSONObject().put("invoiceId","invoice")))
                .put(queued("other",payload=JSONObject().put("customerId","two")))
                .put(queued("close","checkout")))
            repeat(2) { OutboxWorker.drain(db,true,server) }
            assertEquals(listOf("other"),server.sent)
            assertEquals("damaged",db.load().getJSONArray("queue").getJSONObject(0).getString("issue"))
            assertEquals(bad.getString("payload"),db.pendingBody(user,"bad"))
        }
    }

    @Test fun forwardStopCanDrainItsAnchorButNeverASelfReference() {
        val server = TestServer()
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("visit","visit","anchor"))
                .put(queued("anchor")).put(queued("loop",payload=JSONObject().put("targetId","loop"))))
            OutboxWorker.drain(db,api=server)
            assertEquals(listOf("anchor","visit"),server.sent)
            assertEquals("dependency",db.load().getJSONArray("queue").getJSONObject(2).getString("issue"))
        }
    }

    @Test fun recordedCheckpointRecoversOriginalReceiptWithoutTreatingBackupAsReceipt() {
        val server = object : TestServer() {
            override fun checkpoint(s: Session, payload: String, conflict: Boolean): String {
                assertTrue(conflict)
                return "Recorded"
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("recorded")))
            db.finish(user,requireNotNull(db.claim(user)),null,false,"Review",conflict=true)
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("recorded"),server.sent)
            assertEquals("ERP-recorded",db.load().getJSONArray("queue").getJSONObject(0).getString("reference"))
        }
    }

    @Test fun blockedShiftProtectsBackupsBeyondOneBatchWithoutReposting() {
        val server = object : TestServer() {
            val backups = mutableSetOf<String>()
            override fun registration(s: Session) = JSONObject().put("recovery",true)
            override fun checkpoint(s: Session, payload: String, conflict: Boolean): String {
                val id = JSONObject(payload).getString("id")
                assertTrue(backups.add(id))
                return if (id == "shift") "Pending" else "Saved"
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            val batch = JSONArray().put(queued("shift","checkin"))
            repeat(50) { batch.put(queued("order-$it")) }
            db.commit(0,state(1),batch)
            assertTrue(OutboxWorker.drain(db,api=server))
            assertTrue(OutboxWorker.drain(db,api=server))
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(51,server.backups.size)
            assertTrue(server.sent.isEmpty())
            assertFalse(db.load().has("lastSync"))
        }
    }

    @Test fun backupAuthResumesImmediatelyAndRejectedReviewBackupDoesNotSpin() {
        val server = object : TestServer() {
            var attempts = 0
            override fun registration(s: Session) = JSONObject().put("recovery",true)
            override fun checkpoint(s: Session, payload: String, conflict: Boolean): String {
                attempts++
                if (attempts == 1) throw ApiFailure(400,csrf=true)
                if (conflict) throw ApiFailure(417)
                return "Saved"
            }
        }
        Ledger(sandbox).use { db ->
            db.activate(user)
            db.commit(0,state(1),JSONArray().put(queued("auth")))
            assertThrows(ApiFailure::class.java) { OutboxWorker.drain(db,api=server) }
            val login = user.copy(sid="new-session")
            db.activate(login)
            assertEquals("auth",db.load().getJSONArray("queue").getJSONObject(0).getString("issue"))
            assertFalse(OutboxWorker.drain(db,api=server))
            assertEquals(listOf("auth"),server.sent)
            db.commit(1,state(1),JSONArray().put(queued("review")))
            db.finish(login,requireNotNull(db.claim(login)),null,false,"Review",conflict=true)
            repeat(3) { OutboxWorker.drain(db,api=server) }
            assertEquals(3,server.attempts)
            OutboxWorker.drain(db,true,server)
            assertEquals(4,server.attempts)
            assertEquals(listOf("auth"),server.sent)
        }
    }
}
