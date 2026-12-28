package lk.newsis.sales

import android.content.ContextWrapper
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.UUID

/** One physical SKU, two price treatments. All amounts are in cents. */
internal class MixedSale(val owner: Session) {
    val id = "42b807dd-a356-4e15-b122-c8317b5c4422"
    val product = JSONObject().put("sku", "N045").put("price", 1004)
        .put("taxBps", 500).put("maxDiscountBps", 1250).put("freeIssueAllowed", true)
    val paid = JSONObject().put("sku", "N045").put("price", 1004).put("taxBps", 500)
        .put("qty", 2).put("discountBps", 1250)
    val free = JSONObject(paid.toString()).put("qty", 1).put("discountBps", 0).put("freeIssue", true)
    val lines = JSONArray().put(paid).put(free)
    // 12.5% of 1004 rounds to 126 per unit. 2 × 878 plus 88 tax.
    var total = 1844
    var cash = 500
    private val sessionId = "2ec17b0d-a710-4d80-a282-dfd274b58451"

    private fun sale() = JSONObject().put("reference", "TEMP-1").put("customerId", "SHOP-1")
        .put("total", total).put("lines", lines)
    private fun event() = JSONObject().put("id", id).put("deviceId", owner.device).put("type", "sale")
        .put("sessionId", sessionId).put("payload", sale().put("cash", cash))

    fun payload() = event().toString()
    fun rows() = JSONArray().put(JSONObject().put("id", id).put("payload", payload()))
    fun snapshot(stock: Int, sold: Boolean = false): String {
        val products = JSONArray().put(JSONObject(product.toString()).put("stock", stock))
        val invoices = JSONArray()
        val events = JSONArray()
        if (sold) {
            invoices.put(sale().put("id", id).put("paid", cash))
            events.put(event())
        }
        return JSONObject().put("user", owner.user).put("deviceId", owner.device).put("sessionId", sessionId)
            .put("products", products).put("invoices", invoices).put("events", events).toString()
    }
}

class PricingTest {
    private val sandbox = object : ContextWrapper(InstrumentationRegistry.getInstrumentation().targetContext) {
        private val folder = File(cacheDir, UUID.randomUUID().toString()).apply { mkdirs() }
        override fun getNoBackupFilesDir() = folder
    }
    private val owner = Session("prices@example.invalid", "price-test-device", UUID.randomUUID().toString(),
        UUID.randomUUID().toString(), System.currentTimeMillis() + 600000, JSONArray())

    @Test fun bootstrapAdvertisesVersionTwoWithoutContactingServer() {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            assertEquals("GET", request.method)
            assertEquals("https", request.url.scheme)
            assertEquals(if (BuildConfig.LIVE_SALES) "sales.newsis.lk" else "saledemo.newsis.lk", request.url.host)
            assertEquals(if (BuildConfig.LIVE_SALES) "production" else null, request.header("X-Newsis-Workspace"))
            assertEquals("/api/method/newsis_field_sales.api.v1.bootstrap", request.url.encodedPath)
            assertEquals(owner.device, request.url.queryParameter("deviceId"))
            assertEquals("2", request.url.queryParameter("pricingVersion"))
            assertEquals("1", request.url.queryParameter("browse"))
            assertEquals("full", request.url.queryParameter("revisions"))
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"message":{"products":[{"sku":"N045","maxDiscountBps":1250,"freeIssueAllowed":true}]}}""".toResponseBody())
                .build()
        }.build()
        val product = JSONObject(SalesApi.bootstrap(owner, http)).getJSONArray("products").getJSONObject(0)
        assertEquals(1250, product.getInt("maxDiscountBps"))
        assertTrue(product.getBoolean("freeIssueAllowed"))
    }

    @Test fun approvedNegativeStockSurvivesRestartAndRejectsWrongBalances() {
        val sale = MixedSale(owner)
        sale.paid.put("qty", 14)
        sale.total = 12907
        fun snapshot(stock: Int, sold: Boolean = false) = JSONObject(sale.snapshot(stock, sold))
            .put("policy", JSONObject().put("negativeStock", true)).toString()
        Ledger(sandbox).use { db ->
            db.activate(owner)
            db.commit(0, snapshot(10), JSONArray())
            assertThrows(IllegalArgumentException::class.java) { db.commit(1, snapshot(0, true), sale.rows()) }
            assertEquals(2L, db.commit(1, snapshot(-5, true), sale.rows()))
        }
        Ledger(sandbox).use { db ->
            assertEquals(snapshot(-5, true), db.load().getString("state"))
            assertEquals(1, db.load().getJSONArray("queue").length())
        }
    }

    @Test fun paidAndFreeShareStockInEitherOrder() {
        val sale = MixedSale(owner)
        Ledger(sandbox).use { db ->
            db.activate(owner)
            val original = sale.snapshot(2)
            db.commit(0, original, JSONArray())
            repeat(2) {
                assertThrows(FieldError::class.java) { db.commit(1, sale.snapshot(0, true), sale.rows()) }
                assertEquals(original, db.load().getString("state"))
                assertEquals(0, db.load().getJSONArray("queue").length())
                sale.lines.put(0, sale.free).put(1, sale.paid)
            }
            db.commit(1, sale.snapshot(3), JSONArray())
            // A local deduction of only the paid quantity must not reach the queue.
            assertThrows(IllegalArgumentException::class.java) { db.commit(2, sale.snapshot(1, true), sale.rows()) }
            assertEquals(3L, db.commit(2, sale.snapshot(0, true), sale.rows()))
            assertEquals(1, db.load().getJSONArray("queue").length())
        }
        Ledger(sandbox).use { db ->
            assertEquals(sale.snapshot(0, true), db.load().getString("state"))
            assertEquals(sale.payload(), db.claim(db.session())?.body)
        }
    }

    @Test fun discountsArePerUnitAndRespectExactCap() {
        val sale = MixedSale(owner)
        Ledger(sandbox).use { db ->
            db.activate(owner)
            db.commit(0, sale.snapshot(3), JSONArray())
            fun invalid() {
                assertThrows(IllegalArgumentException::class.java) { db.commit(1, sale.snapshot(0, true), sale.rows()) }
                assertEquals(0, db.load().getJSONArray("queue").length())
            }
            sale.total = 1845 // incorrect rounding on extended amount
            invalid()
            sale.total = 1844
            sale.free.put("discountBps", 1)
            invalid()
            sale.free.put("discountBps", 0).put("discountAmount", 1)
            invalid()
            sale.free.remove("discountAmount")
            sale.paid.put("discountBps", 1251)
            invalid()
            sale.paid.put("discountBps", 1250).put("discountAmount", 1)
            invalid()
            sale.paid.put("discountBps", 0).put("discountAmount", 126)
            invalid() // 126 exceeds the fixed discount cap of 125.5
            sale.paid.put("discountAmount", 125)
            sale.total = 1846
            db.commit(1, sale.snapshot(0, true), sale.rows())
            assertEquals(sale.payload(), db.claim(owner)?.body)
        }
    }

    @Test fun freeOnlyRequiresApprovalAndZeroCash() {
        val sale = MixedSale(owner)
        sale.lines.remove(0)
        sale.total = 0
        sale.cash = 0
        Ledger(sandbox).use { db ->
            db.activate(owner)
            sale.product.remove("freeIssueAllowed")
            db.commit(0, sale.snapshot(1), JSONArray())
            sale.product.put("freeIssueAllowed", true)
            assertThrows(IllegalArgumentException::class.java) { db.commit(1, sale.snapshot(0, true), sale.rows()) }
            db.commit(1, sale.snapshot(1), JSONArray())
            sale.cash = 1
            assertThrows(IllegalArgumentException::class.java) { db.commit(2, sale.snapshot(0, true), sale.rows()) }
            sale.cash = 0
            db.commit(2, sale.snapshot(0, true), sale.rows())
            assertEquals(sale.payload(), db.claim(owner)?.body)
        }
    }

    @Test fun zeroNetCannotBeHiddenInPaidRow() {
        val sale = MixedSale(owner)
        sale.product.put("price", 1).put("maxDiscountBps", 9999)
        sale.lines.remove(1)
        sale.paid.put("price", 1).put("discountBps", 5000)
        sale.total = 0
        sale.cash = 0
        Ledger(sandbox).use { db ->
            db.activate(owner)
            db.commit(0, sale.snapshot(2), JSONArray())
            assertThrows(IllegalArgumentException::class.java) { db.commit(1, sale.snapshot(0, true), sale.rows()) }
            assertEquals(0, db.load().getJSONArray("queue").length())
        }
    }
}
