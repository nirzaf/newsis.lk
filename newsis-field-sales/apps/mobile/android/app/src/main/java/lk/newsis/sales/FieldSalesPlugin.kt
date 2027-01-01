package lk.newsis.sales

import android.Manifest
import android.content.Intent
import android.content.Context
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import android.os.Build
import android.provider.Settings
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.Executors

@CapacitorPlugin(name = "FieldSales", permissions = [
    Permission(alias = "printer", strings = [Manifest.permission.BLUETOOTH_CONNECT]),
    Permission(alias = "scan", strings = [Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT]),
    Permission(alias = "legacyScan", strings = [Manifest.permission.ACCESS_FINE_LOCATION])
])
class FieldSalesPlugin : Plugin() {
    private val shareLabel = if (BuildConfig.LIVE_SALES) "NEWSIS" else "NEWSIS TRAINING ONLY"
    private val io = Executors.newSingleThreadExecutor()
    private val printing = Executors.newSingleThreadExecutor()
    private val network = Executors.newSingleThreadExecutor()
    private val expenses = Executors.newSingleThreadExecutor()
    private val expenseNetwork = Executors.newSingleThreadExecutor()

    private val preferences get() = context.getSharedPreferences("screen",Context.MODE_PRIVATE)
    private val isProtected get() = preferences.getBoolean("biometric",false)
    @Volatile private var unlockedSession: String? = null
    private var prompting = false
    @Volatile private var download: Ledger.Download? = null

    // Restrict interactive methods, independently from native background delivery.
    private fun run(call: PluginCall, background: Boolean = false, allowLocked: Boolean = false, printerJob: Boolean = false, expenseJob: Boolean = false, expenseRemote: Boolean = false, action: (Ledger) -> JSONObject?) {
        val app = context.applicationContext
        (if (printerJob) printing else if (expenseRemote) expenseNetwork else if (expenseJob) expenses else if (background) network else io).execute {
            try {
                val result = Ledger(app).use { db ->
                    if (!allowLocked && isProtected && unlockedSession != db.session().sid)
                        throw FieldError("Unlock NEWSIS Sales to continue.", "AUTH_REQUIRED")
                    action(db)
                }
                if (result == null) call.resolve() else call.resolve(JSObject.fromJSONObject(result))
            } catch (e: FieldError) {
                call.reject(e.message,e.code)
            } catch (e: ApiFailure) {
                if (expenseJob || expenseRemote) call.reject("Expense request not accepted.", "EXPENSE_HTTP", null,
                    JSObject().put("status", if (e.denied) 401 else e.code).put("retryAt", e.serverRetryAt ?: 0L))
                else if (e.denied) call.reject("Sign-in or device approval required.", "AUTH_REQUIRED")
                else if (e.code == 409) call.reject(e.detail ?: ConflictMessage.http("", ""), "ERP_CONFLICT")
                else if (e.retryable) call.reject("Service temporarily unavailable. Saved records will retry automatically.", "NETWORK_UNAVAILABLE")
                else call.reject("Request rejected. Keep your records and contact your supervisor.")
            } catch (_: UnconfirmedReceipt) {
                call.reject("Response incomplete. Check Sync activity before retrying.", "NETWORK_UNAVAILABLE")
            } catch (_: IOException) {
                call.reject("Connection failed. Check your network or printer and try again.", "NETWORK_UNAVAILABLE")
            } catch (_: Exception) {
                call.reject("Could not verify saved records. Keep app data and check Sync activity with support.")
            }
        }
    }

    @PluginMethod fun login(call: PluginCall) = run(call,allowLocked=true) { db ->
        val id = requireNotNull(call.data.getString("deviceId"))
        require(id.matches(Regex("[A-Za-z0-9_-]{8,100}")))
        val s = SalesApi.login(requireNotNull(call.data.getString("username")),requireNotNull(call.data.getString("password")),id)
        db.activate(s)
        download = null
        unlockedSession = s.sid
        OutboxWorker.request(context)
        ExpenseWorker.restore(context)
        s.publicView()
    }

    private fun prompt(call: PluginCall, done: () -> Unit) {
        activity.runOnUiThread {
            val strength = BiometricManager.Authenticators.BIOMETRIC_STRONG
            if (prompting || BiometricManager.from(context).canAuthenticate(strength) != BiometricManager.BIOMETRIC_SUCCESS) {
                call.reject("Biometric unlock unavailable. Use online sign-in.")
                return@runOnUiThread
            }
            val callback = object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    prompting = false
                    done()
                }
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    prompting = false
                    call.reject("Unlock cancelled. Use online sign-in.")
                }
            }
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle("Verify to unlock NEWSIS Sales")
                .setAllowedAuthenticators(strength)
                .setNegativeButtonText("Cancel")
                .build()
            prompting = true
            BiometricPrompt(activity, ContextCompat.getMainExecutor(context), callback).authenticate(info)
        }
    }

    @PluginMethod fun resume(call: PluginCall) {
        if (!isProtected) return run(call) { it.session().publicView() }
        // Do not prompt on the login screen if the cached session has already expired.
        val app = context.applicationContext
        io.execute {
            val cached = runCatching { Ledger(app).use { it.session().sid } }.getOrNull()
            if (cached == null) {
                call.reject("Sign in online to continue.", "AUTH_REQUIRED")
                return@execute
            }
            prompt(call) {
                run(call,allowLocked=true) {
                    val session = it.session()
                    require(cached == session.sid)
                    unlockedSession = session.sid
                    session.publicView()
                }
            }
        }
    }

    @PluginMethod fun biometric(call: PluginCall) {
        val requested = call.data.optBoolean("enabled",isProtected)
        if (isProtected == requested) return run(call) {
            it.session()
            JSONObject().put("enabled",isProtected)
        }
        prompt(call) {
            run(call) {
                val session = it.session()
                check(preferences.edit().putBoolean("biometric",requested).commit())
                unlockedSession = session.sid
                JSONObject().put("enabled",requested)
            }
        }
    }

    @PluginMethod fun logout(call: PluginCall) = run(call,allowLocked=true) { db ->
        val session = runCatching { db.session() }.getOrNull()
        db.logout()
        download = null
        unlockedSession = null
        if (session != null) network.execute { runCatching { SalesApi.logout(session) } }
        null
    }

    private fun <T> online(db: Ledger, s: Session, request: () -> T): T {
        if (db.paused(s,true)) throw ApiFailure(429)
        val value = try { request() } catch (failure: ApiFailure) {
            if (failure.denied) db.logout(s.sid)
            else if (failure.limited) db.pause(s,true,failure.serverRetryAt)
            throw failure
        }
        if (s.sid != db.session().sid) throw FieldError("Session changed. Sign in again.", "AUTH_REQUIRED")
        return value
    }

    @PluginMethod fun bootstrap(call: PluginCall) = run(call, true) { db ->
        val s = db.session()
        require(requireNotNull(call.data.getString("deviceId"))==s.device)
        online(db,s) {
            val data = SalesApi.bootstrap(s, route = call.getString("route"), revisions = call.getString("revisions") ?: "full")
            // Bank master edits need not create a new Field Sales policy revision.
            val route = JSONObject(data)
            if (route.opt("user") != s.user || route.optString("route").isBlank() || route.optString("warehouse").isBlank())
                throw UnconfirmedReceipt()
            route.optJSONObject("policy")?.let { policy ->
                if (policy.has("chequeBanks") && policy.has("version")) {
                    db.cacheBanks(s, JSONObject().put("bankRevision", policy.getLong("version"))
                        .put("banks", policy.optJSONArray("banks"))
                        .put("chequeBanks", policy.optJSONArray("chequeBanks"))
                        .put("checkoutMethods", policy.optJSONArray("checkoutMethods")))
                }
            }
            // Only the later successful, validated snapshot commit advances lastSync.
            download = Ledger.Download(s.sid, route.getString("route"), route.getString("warehouse"), System.currentTimeMillis())
            JSONObject().put("data",data)
        }
    }

    private fun expenseOwner(call: PluginCall, db: Ledger): Session {
        val s = db.session()
        val owner = org.json.JSONArray(requireNotNull(call.getString("owner")))
        if (owner.length() != 2 || owner.getString(0) != s.user || owner.getString(1) != s.device)
            throw FieldError("Expense session changed.", "AUTH_REQUIRED")
        return s
    }

    @PluginMethod fun expenseLoad(call: PluginCall) = run(call, expenseJob=true) { db ->
        db.expenseLoad(expenseOwner(call,db))
    }

    @PluginMethod fun expenseSave(call: PluginCall) = run(call, expenseJob=true) { db ->
        val result = db.expenseSave(expenseOwner(call,db),call.data.getLong("version"),requireNotNull(call.getString("body")))
        // Durable new work must not lose its wake if an earlier worker
        // is finishing. Only successful form commits append a successor.
        ExpenseWorker.request(context, continuation=true)
        result
    }

    @PluginMethod fun expenseSync(call: PluginCall) = run(call, expenseRemote=true) { db ->
        val result = ExpenseSync.drain(db, expenseOwner(call,db), foreground=true, manual=call.data.optBoolean("manual"))
        if (result.retry) ExpenseWorker.request(context)
        JSONObject().put("error", result.error)
    }

    @PluginMethod fun expenseRpc(call: PluginCall) = run(call, expenseRemote=true) { db ->
        val s = expenseOwner(call,db)
        // Only the single native drain submits or refreshes expense state.
        require(call.getString("method") == "expense_receipt")
        val result = SalesApi.expense(s,"expense_receipt",call.data.optJSONObject("arguments") ?: JSONObject())
        if (s.sid != db.session().sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        result
    }

    @PluginMethod fun invoiceChanges(call: PluginCall) = run(call, true) { db ->
        val s = db.session()
        online(db,s) { SalesApi.invoiceChanges(s, requireNotNull(call.getString("route"))) }
    }

    @PluginMethod fun registration(call: PluginCall) = run(call, true) { db ->
        val s = db.session()
        if (db.paused(s)) throw ApiFailure(429)
        OutboxWorker.registration(db,s)
    }

    @PluginMethod fun restorePending(call: PluginCall) = run(call, true) { db ->
        val s = db.session()
        val id = requireNotNull(call.getString("eventId"))
        db.restore(s,call.data.getLong("version"),id,online(db,s) { SalesApi.restore(s,id) })
        null
    }

    @PluginMethod fun load(call: PluginCall) = run(call) { db ->
        db.expireEvidence(db.session())
        db.load()
    }

    @PluginMethod fun commit(call: PluginCall) = run(call) { db ->
        val version = db.commit(call.data.getLong("version"),requireNotNull(call.data.getString("state")),
            call.data.getJSONArray("events"),download)
        // A scheduler failure after commit must not tell the UI that the sale failed.
        OutboxWorker.request(context)
        JSONObject().put("version",version)
    }

    @PluginMethod fun sync(call: PluginCall) = run(call, true) { db ->
        if (OutboxWorker.drain(db,call.data.optBoolean("retry"))) OutboxWorker.request(context)
        null
    }

    @PluginMethod fun shareReceipt(call: PluginCall) = run(call) { db ->
        val saved = db.load()
        val state = JSONObject(saved.getString("state"))
        require(state.getJSONObject("policy").optBoolean("share") && !state.optBoolean("readOnly"))
        val id = requireNotNull(call.getString("id"))
        val queue = saved.getJSONArray("queue")
        val synced = (0 until queue.length()).map { queue.getJSONObject(it) }
            .single { it.getString("id") == id && it.getString("status") == "Synced" && validReference(it.opt("reference")) }
        val events = state.getJSONArray("events")
        val payment = (0 until events.length()).map { events.getJSONObject(it) }
            .single { it.getString("id") == id && it.getString("type") == "payment" }.getJSONObject("payload")
        val customers = state.getJSONArray("customers")
        require((0 until customers.length()).any { customers.getJSONObject(it).getString("id") == payment.getString("customerId") })
        val amount = java.math.BigDecimal.valueOf(payment.getLong("amount"),2).toPlainString()
        val ref = synced.getString("reference")
        val note = if (payment.getString("method") == "Cash") "" else " · Subject to clearance"
        val share = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, "$shareLabel · Receipt $ref · LKR $amount$note")
        }
        activity.runOnUiThread { activity.startActivity(Intent.createChooser(share, "Share receipt")) }
        null
    }

    @PluginMethod fun shareInvoice(call: PluginCall) = run(call) { db ->
        // Share a minimal summary of an assigned, downloaded invoice only.
        val data = JSONObject(db.load().getString("state"))
        if (!data.getJSONObject("policy").optBoolean("share") || data.optBoolean("readOnly"))
            throw FieldError("Sharing is not enabled.")
        val reference = requireNotNull(call.getString("reference"))
        val invoices = data.getJSONArray("invoices")
        val invoice = (0 until invoices.length()).map { invoices.getJSONObject(it) }.single {
            it.getString("reference") == reference && it.has("serverDue")
        }
        val customers = data.getJSONArray("customers")
        require((0 until customers.length()).any {
            customers.getJSONObject(it).getString("id") == invoice.getString("customerId")
        })
        val total = invoice.getLong("total")
        require(total == call.data.getLong("total"))
        val amount = java.math.BigDecimal.valueOf(total, 2).toPlainString()
        val share = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, "$shareLabel · Invoice $reference · LKR $amount")
        }
        activity.runOnUiThread { activity.startActivity(Intent.createChooser(share, "Share invoice summary")) }
        null
    }

    @PluginMethod fun checkForUpdates(call: PluginCall) {
        val host = activity as? MainActivity
        if (host == null || !BuildConfig.LIVE_SALES) {
            call.reject("Updates are available in NEWSIS Sales Live.")
            return
        }
        host.runOnUiThread { host.checkForUpdates() }
        call.resolve()
    }

    @PluginMethod fun pair(call: PluginCall) {
        activity.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
        call.resolve()
    }

    private fun hasPrinterPermission() = Build.VERSION.SDK_INT < 31 ||
        getPermissionState("printer") == PermissionState.GRANTED

    private val scanAlias get() = if (Build.VERSION.SDK_INT >= 31) "scan" else "legacyScan"

    @PluginMethod fun scanBle(call: PluginCall) {
        if (getPermissionState(scanAlias) == PermissionState.GRANTED) scanResults(call)
        else requestPermissionForAlias(scanAlias, call, "scanResults")
    }

    @PermissionCallback private fun scanResults(call: PluginCall) = run(call, printerJob=true) { db ->
        if (BuildConfig.LIVE_SALES) db.session()
        if (getPermissionState(scanAlias) != PermissionState.GRANTED || !hasPrinterPermission())
            throw FieldError("Allow Nearby devices or location access to scan for BLE printers.")
        BlePrinter.scan(context)
    }

    @PluginMethod fun printers(call: PluginCall) {
        if (hasPrinterPermission()) listPrinters(call)
        else requestPermissionForAlias("printer",call,"listPrinters")
    }

    @PermissionCallback private fun listPrinters(call: PluginCall) = run(call) { db ->
        if (BuildConfig.LIVE_SALES) db.session()
        if (!hasPrinterPermission()) throw FieldError("Allow Nearby devices to list paired printers.")
        Receipt.paired(context)
    }

    @PluginMethod fun invoice(call: PluginCall) {
        val html = call.getString("html")
        if (html.isNullOrBlank() || html.length > 500000) {
            call.reject("Invoice layout is unavailable.")
            return
        }
        io.execute {
            try {
                Ledger(context.applicationContext).use { db ->
                    if (isProtected && unlockedSession != db.session().sid)
                        throw FieldError("Unlock NEWSIS Sales to continue.")
                    db.session()
                }
                activity.runOnUiThread {
                    val host = activity
                    if (host.isFinishing || host.isDestroyed) {
                        call.reject("Open NEWSIS Sales and retry.")
                        return@runOnUiThread
                    }
                    val view = android.webkit.WebView(host)
                    view.settings.apply {
                        blockNetworkLoads = true
                        allowFileAccess = false
                        allowContentAccess = false
                        javaScriptEnabled = false
                    }
                    view.webViewClient = object : android.webkit.WebViewClient() {
                        private var submitted = false
                        override fun onPageFinished(page: android.webkit.WebView, url: String) {
                            if (submitted) return
                            submitted = true
                            try {
                                val title = "NEWSIS Invoice - Epson LQ-310"
                                val manager = host.getSystemService(Context.PRINT_SERVICE) as android.print.PrintManager
                                val paper = android.print.PrintAttributes.MediaSize("NEWSIS_55_11", "5.5 x 11 in", 5500, 11000)
                                val attributes = android.print.PrintAttributes.Builder()
                                    .setMediaSize(paper)
                                    .setMinMargins(android.print.PrintAttributes.Margins.NO_MARGINS)
                                    .setColorMode(android.print.PrintAttributes.COLOR_MODE_MONOCHROME)
                                    .build()
                                manager.print(title, page.createPrintDocumentAdapter(title), attributes)
                                call.resolve()
                            } catch (_: Exception) {
                                page.destroy()
                                call.reject("Enable an Android print service for the Epson LQ-310.")
                            }
                        }
                    }
                    view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
                }
            } catch (_: Exception) {
                call.reject("Unlock NEWSIS Sales to print an invoice.")
            }
        }
    }

    @PluginMethod fun print(call: PluginCall) {
        if (hasPrinterPermission()) sendReceipt(call)
        else requestPermissionForAlias("printer", call, "sendReceipt")
    }

    @PermissionCallback private fun sendReceipt(call: PluginCall) = run(call, printerJob=true) { db ->
        // Sample routes have no ERP session. Only the training package can print without one.
        if (BuildConfig.LIVE_SALES || !call.data.optString("text").contains("SAMPLE - NO COMMERCIAL VALUE"))
            db.session()
        if (!hasPrinterPermission()) throw FieldError("Allow Nearby devices to print with the CX80B.")
        Receipt.send(context,call.data)
        null
    }

    override fun handleOnDestroy() {
        io.shutdown()
        printing.shutdownNow()
        network.shutdown()
        expenses.shutdown()
        expenseNetwork.shutdown()
        super.handleOnDestroy()
    }
}
