package lk.newsis.sales

import okhttp3.Cookie
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

internal class ApiFailure(val code: Int, val detail: String? = null) : Exception() {
    val denied get() = code == 401 || code == 403
    val retryable get() = code == 408 || code == 429 || code in 500..599
}

// No WebView cookies, auto-followed login redirects, logs, global cookie manager or HTTP fallback.
internal interface Delivery {
    fun confirmDevice(s: Session)
    fun registration(s: Session): JSONObject { confirmDevice(s); return JSONObject() }
    fun backup(s: Session, payload: String, conflict: Boolean): Boolean = false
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
            if (response.code == 409) {
                val bodyText = try { response.peekBody(16384L).string() } catch (_: IOException) { "" }
                throw ApiFailure(409, ConflictMessage.http(path.substringBefore('?').substringAfterLast('.'), bodyText))
            }
            if (!response.isSuccessful) throw ApiFailure(response.code)
            if (receiveCookie != null) {
                val cookie = Cookie.parseAll(response.request.url,response.headers)
                    .firstOrNull { it.name == "sid" && it.value != "Guest" && it.value.isNotBlank() }
                    ?: throw FieldError("Online sign-in was not completed. Check your account.")
                receiveCookie(cookie.value)
            }
            return JSONObject(response.body.string())
        }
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
        val status = result.getString("status")
        if (status != "Active") throw FieldError(if (status=="Pending") "Device approval required." else "Device access denied.", "AUTH_REQUIRED")
        return result
    }

    override fun backup(s: Session, payload: String, conflict: Boolean): Boolean {
        val request = JSONObject().put("event", JSONObject(payload)).put("conflict", conflict)
        return call(api+"backup_pending",s.sid,s.csrf,request).getJSONObject("message").getString("state") != "Disabled"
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
        val receipt = call(api+"push",s.sid,s.csrf,JSONObject().put("event",JSONObject(payload))).getJSONObject("message")
        if (receipt.has("conflict")) throw ApiFailure(409, ConflictMessage.receipt(receipt))
        return receipt.getString("reference").takeIf { it.isNotBlank() && it != "null" } ?: throw IOException()
    }
}
