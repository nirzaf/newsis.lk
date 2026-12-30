package lk.newsis.sales

import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ConflictMessageTest {
    private fun failure(body: String, code: Int = 409, retry: String? = null): ApiFailure {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .apply { if (retry != null) header("Retry-After",retry) }.code(code).message("Test").body(body.toResponseBody()).build()
        }.build()
        val owner = Session("test", "test-device", "test-session", "test-token", 1L, JSONArray())
        try {
            SalesApi.bootstrap(owner, http)
            error("Expected failure")
        } catch (e: ApiFailure) {
            assertEquals(code, e.code)
            return e
        }
    }

    @Test fun nestedFrappeMessagesExplainTheRefreshWithoutLeakingMetadata() {
        val entry = JSONObject().put("message","Case size changed").put("title","private")
        val body = JSONObject().put("_server_messages", JSONArray().put(entry.toString()).toString())
        val error = failure(body.toString())
        assertFalse(error.retryable || error.denied)
        val text = requireNotNull(error.detail)
        assertTrue(text.contains("Case size changed"))
        assertTrue(text.contains("Download route data"))
        assertFalse(text.contains("private") || text.contains("test-device") || text.contains("approve"))
    }

    @Test fun handlesTypedAndBusinessErrors() {
        assertTrue(failure("""{"exc_type":"TimestampMismatchError"}""").detail!!.contains("record changed"))
        assertTrue(failure("""{"exc_type":"DuplicateEntryError","exception":"private"}""").detail!!.contains("already exists"))
        assertTrue(failure("""{"exception":"app.FieldConflict: Transaction ID conflict"}""").detail!!.contains("Transaction ID conflict"))
        assertTrue(failure("""{"message":{"reason":"Return exceeds remaining quantity"}}""").detail!!.contains("remaining quantity"))
    }

    @Test fun unsafeOrAbsentDetailsStayPrivate() {
        for (body in listOf("", "<html>private", """{"message":"private","exc":"Traceback"}""",
            "x".repeat(17000) + "private")) {
            val text = requireNotNull(failure(body).detail)
            assertTrue(text.contains("No specific reason"))
            assertTrue(text.contains("manager"))
            assertFalse(text.contains("private") || text.contains("Traceback"))
        }
    }

    @Test fun savedConflictsRespectTheDecisionAndKeepTheOriginal() {
        val row = JSONObject().put("reason","Pricing changed or requires review Review the sale from private")
        val pending = ConflictMessage.receipt(row)
        assertTrue(pending.contains("Pricing changed") && pending.contains("automatically") && pending.contains("manager approval"))
        assertFalse(pending.contains("private"))
        val rejected = ConflictMessage.receipt(row.put("state","Rejected"))
        assertTrue(rejected.contains("Retry rejected") && rejected.contains("Do not re-enter"))
        assertFalse(rejected.contains("approve"))
        val stock = ConflictMessage.http("push", """{"reason":"Missing vehicle valuation for private"}""")
        assertTrue(stock.contains("Accounts") && !stock.contains("private"))
    }

    @Test fun otherErrorsKeepTheirExistingHandling() {
        for (code in listOf(401,403,408,417,429,503)) {
            val error = failure("Case size changed",code)
            assertNull(error.detail)
            assertEquals(code in listOf(401,403), error.denied)
            assertEquals(code in listOf(408,429,503), error.retryable)
        }
    }
    @Test fun receiptIsStrictAndBoundToOriginalIdWhenEchoed() {
        fun parse(text: String) = SalesApi.receipt(SalesApi.acknowledgement(text,"one"))
        assertEquals("INV-1",parse("""{"message":{"reference":"INV-1"}}"""))
        assertEquals("INV-1",parse("""{"message":{"eventId":"one","reference":"INV-1"}}"""))
        for (bad in listOf(
            """{"message":{"eventId":"two","reference":"INV"}}""",
            """{"message":{"eventId":null,"reference":"INV"}}""",
            """{"message":{"reference":"INV","conflict":"no"}}""",
            """{"message":{"state":"Pending","reference":"INV"}}""",
            """{"message":{"reference":"INV","reference":"INV-2"}}""",
            """{"exception":"private","message":{"reference":"INV"}}""",
            """{"message":{"reference":42}}""", """{"message":{"reference":null}}""",
            """{"message":{"reference":"null"}}""", """{"message":{"reference":" "}}""",
            """{"message":{"reference":{"error":"private"}}}""",
            """{"message":{"reference":"INV"}}<html>""", "<html>private</html>", "{", "{}"
        )) assertThrows(UnconfirmedReceipt::class.java) { parse(bad) }
        val rejected = assertThrows(ApiFailure::class.java) {
            parse("""{"message":{"state":"Rejected","conflict":"request","reason":"private"}}""")
        }
        assertTrue(rejected.rejected && rejected.reviewed)
        assertFalse(rejected.detail!!.contains("private"))
    }

    @Test fun csrfOnlyDeniesAccessOnTypedAuthErrors() {
        for (code in listOf(400,417)) {
            val denied = failure("""{"exc_type":"frappe.exceptions.CSRFTokenError","exception":"private"}""",code)
            assertTrue(denied.denied)
            assertFalse(denied.retryable)
            assertNull(denied.detail)
            assertFalse(failure("""{"message":"CSRFTokenError"}""",code).denied)
        }
        val start = System.currentTimeMillis()
        val busy = failure("private",503,"120")
        assertTrue(busy.retryable && busy.serverRetryAt!! >= start + 120_000)
        assertEquals(61_000L,RetryPolicy.retryAfter("Wed, 21 Oct 2015 07:29:00 GMT","Wed, 21 Oct 2015 07:28:00 GMT",1000L))
        for (input in listOf("-1","", "NaN","9999999999999999999"))
            assertNull(RetryPolicy.retryAfter(input,null,1000))
        for (attempt in 1..30) {
            val base = minOf(15_000L shl minOf(6,attempt-1),900_000L)
            assertTrue(RetryPolicy.delay(attempt) in base until base+base/4)
        }
    }
}
