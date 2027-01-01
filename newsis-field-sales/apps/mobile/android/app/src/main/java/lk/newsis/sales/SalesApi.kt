package lk.newsis.sales

import android.util.JsonReader
import android.util.JsonToken
import java.io.StringReader
import okhttp3.Cookie
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

internal class ApiFailure(
    val code: Int, val detail: String? = null, val serverRetryAt: Long? = null,
    val rejected: Boolean = false, val reviewed: Boolean = false, val csrf: Boolean = false,
) : Exception() {
    val denied get() = code == 401 || code == 403 || csrf
    val limited get() = code == 429 || serverRetryAt != null
    val retryable get() = !denied && (limited || code in 300..399 || code == 408 || code in 500..599)
}

internal class UnconfirmedReceipt : IOException()

internal fun validReference(value: Any?): Boolean = value is String && value.length in 1..140 &&
    value.isNotBlank() && value.trim() == value && !value.equals("null", ignoreCase = true) &&
    value.none { it.isISOControl() || it == '<' || it == '>' }

// No WebView cookies, auto-followed login redirects, logs, global cookie manager or HTTP fallback.
internal interface Delivery {
    fun confirmDevice(s: Session)
    fun registration(s: Session): JSONObject { confirmDevice(s); return JSONObject() }
    fun backup(s: Session, payload: String, conflict: Boolean): Boolean = false
    fun checkpoint(s: Session, payload: String, conflict: Boolean): String =
        if (backup(s, payload, conflict)) "Saved" else "Disabled"
    fun push(s: Session, payload: String): String
}

internal object SalesApi : Delivery {
    private const val host = BuildConfig.SALES_API_BASE
    private const val api = "newsis_field_sales.api.v1."
    private val client = OkHttpClient.Builder()
        .callTimeout(45,TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).build()

    private fun call(path: String, sid: String? = null, csrf: String? = null,
                     body: JSONObject? = null, http: OkHttpClient = client,
                     receiveCookie: ((String) -> Unit)? = null): JSONObject {
        val request = Request.Builder().url(host+path).header("Accept","application/json")
        if (BuildConfig.LIVE_SALES) request.header("X-Newsis-Workspace", "production")
        if (sid != null) request.header("Cookie","sid=$sid")
        if (csrf != null) request.header("X-Frappe-CSRF-Token",csrf)
        if (body != null) request.post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
        http.newCall(request.build()).execute().use { response ->
            if (response.code == 400 || response.code == 417) {
                val type = try {
                    JSONObject(response.peekBody(16384).string()).optString("exc_type").substringAfterLast('.')
                } catch (_: org.json.JSONException) { "" }
                if (type == "CSRFTokenError") throw ApiFailure(response.code, csrf = true)
            }
            if (response.code == 409) {
                val bodyText = try { response.peekBody(16384L).string() } catch (_: IOException) { "" }
                throw ApiFailure(409, ConflictMessage.http(path.substringBefore('?').substringAfterLast('.'), bodyText))
            }
            if (!response.isSuccessful) throw ApiFailure(response.code, serverRetryAt =
                RetryPolicy.retryAfter(response.header("Retry-After"),response.header("Date")))
            if (receiveCookie != null) {
                val cookie = Cookie.parseAll(response.request.url,response.headers)
                    .firstOrNull { it.name == "sid" && it.value != "Guest" && it.value.isNotBlank() }
                    ?: throw FieldError("Online sign-in was not completed. Check your account.")
                receiveCookie(cookie.value)
            }
            if (path == api+"push" || path == api+"backup_pending") {
                // Keep replies bounded and parse a single strict JSON object. Android
                // JSONObject alone accepts duplicate keys, bare words and trailing HTML.
                val bytes = response.peekBody(65537).bytes()
                if (bytes.size > 65536) throw UnconfirmedReceipt()
                return acknowledgement(bytes.toString(Charsets.UTF_8),body!!.getJSONObject("event").getString("id"))
            }
            if (path.substringBefore('?') in setOf(api+"expense_submit", api+"expense_snapshot", api+"expense_receipt")) {
                val limit = when (path.substringBefore('?')) {
                    api+"expense_submit" -> 65_536L
                    api+"expense_receipt" -> 4_100_000L
                    else -> ExpenseWire.maxJournal.toLong()
                }
                val bytes = response.peekBody(limit + 1).bytes()
                if (bytes.size.toLong() > limit) throw UnconfirmedReceipt()
                return JSONObject().put("message", ExpenseWire.response(bytes.toString(Charsets.UTF_8)))
            }
            return JSONObject(response.body.string())
        }
    }

    internal fun acknowledgement(text: String, id: String): JSONObject {
        try {
            JsonReader(StringReader(text)).use { reader ->
                val result = JSONObject()
                val keys = mutableSetOf<String>()
                reader.beginObject()
                while (reader.hasNext()) {
                    val key = reader.nextName()
                    if (!keys.add(key) || key in setOf("exc", "exc_type", "exception", "error")) throw UnconfirmedReceipt()
                    if (key != "message") {
                        reader.skipValue()
                        continue
                    }
                    reader.beginObject()
                    val fields = mutableSetOf<String>()
                    while (reader.hasNext()) {
                        val field = reader.nextName()
                        if (!fields.add(field) || field in setOf("error","exception","exc","exc_type")) throw UnconfirmedReceipt()
                        if (field !in setOf("reference","eventId","conflict","reason","state")) {
                            reader.skipValue()
                            continue
                        }
                        if (reader.peek() != JsonToken.STRING) throw UnconfirmedReceipt()
                        result.put(field,reader.nextString())
                    }
                    reader.endObject()
                }
                reader.endObject()
                if (reader.peek() != JsonToken.END_DOCUMENT || !keys.contains("message") ||
                    (result.has("eventId") && result.getString("eventId") != id)) throw UnconfirmedReceipt()
                return result
            }
        } catch (_: IllegalStateException) { throw UnconfirmedReceipt() }
          catch (_: IOException) { throw UnconfirmedReceipt() }
    }

    internal fun receipt(result: JSONObject): String {
        if (result.has("conflict")) {
            if (result.has("reference") || !validReference(result.opt("conflict")) ||
                result.optString("state") !in setOf("Pending","Rejected")) throw UnconfirmedReceipt()
            throw ApiFailure(409, ConflictMessage.receipt(result), rejected = result.optString("state") == "Rejected", reviewed = true)
        }
        if (!validReference(result.opt("reference")) || (result.has("state") && result.optString("state") != "Synced"))
            throw UnconfirmedReceipt()
        return result.getString("reference")
    }

    fun login(username: String, password: String, device: String): Session {
        var sid = ""
        call("login",body=JSONObject().put("usr",username).put("pwd",password)) { sid = it }
        val user = call(api+"session",sid).getJSONObject("message")
        val csrf = user.getString("csrfToken")
        val session = Session(user.getString("user"),device,sid,csrf,System.currentTimeMillis()+Ledger.lifetime,user.getJSONArray("roles"))
        try { confirmDevice(session) }
        catch (failure: Exception) {
            runCatching { logout(session) }
            throw failure
        }
        return session
    }

    override fun confirmDevice(s: Session) { registration(s) }

    override fun registration(s: Session): JSONObject {
        val result = call(api+"register",s.sid,s.csrf,JSONObject().put("deviceId",s.device)).getJSONObject("message")
        val status = result.opt("status") as? String ?: throw UnconfirmedReceipt()
        for (flag in listOf("readOnly","recovery")) {
            if (result.has(flag) && result.opt(flag) !is Boolean) throw UnconfirmedReceipt()
        }
        for (key in listOf("approvedIds","pendingIds")) {
            if (!result.has(key)) continue
            val ids = result.optJSONArray(key) ?: throw UnconfirmedReceipt()
            val unique = mutableSetOf<String>()
            for (i in 0 until ids.length()) {
                val id = ids.opt(i) as? String ?: throw UnconfirmedReceipt()
                if (id.isBlank() || !unique.add(id)) throw UnconfirmedReceipt()
            }
        }
        if (status != "Active") throw FieldError(if (status=="Pending") "Device approval required." else "Device access denied.", "AUTH_REQUIRED")
        return result
    }

    override fun backup(s: Session, payload: String, conflict: Boolean): Boolean =
        checkpoint(s,payload,conflict) != "Disabled"

    override fun checkpoint(s: Session, payload: String, conflict: Boolean): String {
        val request = JSONObject().put("event", JSONObject(payload)).put("conflict", conflict)
        val result = call(api+"backup_pending",s.sid,s.csrf,request)
        if (result.has("conflict") || result.has("reference")) throw UnconfirmedReceipt()
        return when (val state = result.optString("state")) {
            "Saved", "Recorded", "Pending", "Rejected", "Approved", "Disabled" -> state
            else -> throw UnconfirmedReceipt()
        }
    }

    fun expense(s: Session, method: String, args: JSONObject): JSONObject {
        // This is not a generic network bridge; only the three representative
        // endpoints and the authenticated device are exposed.
        val path = api + method
        val response = when (method) {
            "expense_snapshot" -> call(path+"?deviceId="+s.device,s.sid)
            "expense_submit" -> call(path,s.sid,s.csrf,JSONObject().put("deviceId",s.device).put("entry",args.getJSONObject("entry")))
            "expense_receipt" -> {
                val id = args.getString("expenseId")
                require(id.matches(Regex("[0-9a-f-]{36}")))
                call(path+"?deviceId="+s.device+"&expenseId="+id,s.sid)
            }
            else -> throw FieldError("Unsupported expense operation.")
        }
        if (setOf("error","exception","exc","exc_type").any { response.has(it) }) throw UnconfirmedReceipt()
        return response.optJSONObject("message") ?: throw UnconfirmedReceipt()
    }

    fun invoiceChanges(s: Session, route: String): JSONObject {
        val path = api + "bootstrap?deviceId=" + s.device + "&pricingVersion=2&invoiceChanges=1&route=" +
            java.net.URLEncoder.encode(route, "UTF-8")
        return call(path, s.sid).getJSONObject("message")
    }

    fun restore(s: Session, id: String): JSONObject {
        val request = JSONObject().put("deviceId",s.device).put("eventId",id)
        return call(api+"restore_pending",s.sid,s.csrf,request).getJSONObject("message")
    }

    fun logout(s: Session) { call("logout", s.sid,s.csrf,JSONObject()) }
    fun bootstrap(s: Session, http: OkHttpClient = client, route: String? = null, revisions: String = "full"): String {
        val path = api + "bootstrap?deviceId=" + s.device + "&pricingVersion=2&browse=1&revisions=" + java.net.URLEncoder.encode(revisions, "UTF-8") +
            (route?.let { "&route=" + java.net.URLEncoder.encode(it, "UTF-8") } ?: "")
        return call(path, s.sid, http = http).getJSONObject("message").toString()
    }
    override fun push(s: Session, payload: String): String {
        return receipt(call(api+"push",s.sid,s.csrf,JSONObject().put("event",JSONObject(payload))))
    }
}
