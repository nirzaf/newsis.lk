package lk.newsis.sales

import android.content.Context
import java.io.File
import net.zetetic.database.sqlcipher.SQLiteDatabase
import org.json.JSONArray
import org.json.JSONObject

internal class FieldError(message: String, val code: String = "FIELD_ERROR") : Exception(message)
internal data class Session(val user: String, val device: String, val sid: String, val csrf: String, val expires: Long, val roles: JSONArray) {
    fun publicView() = JSONObject().put("user", user).put("deviceId", device).put("expiresAt", expires).put("roles", roles)
}

internal fun legacySpecial(body: String): Boolean {
    val event = JSONObject(body)
    val payload = event.optJSONObject("payload") ?: return false
    return event.optString("type") == "order" && payload.opt("special") == true && payload.isNull("review")
}

internal class Ledger(context: Context) : AutoCloseable {
    companion object {
        init { System.loadLibrary("sqlcipher") }
        // WebView calls and WorkManager share this Android process. Serialize only DB access.
        private val mutex = Any()
        const val lifetime = 12 * 60 * 60 * 1000L
    }

    private val db = synchronized(mutex) {
        val file = File(context.noBackupFilesDir, "sales.db")
        val key = Vault.open(context, file)
        try {
            // Default corruption handler may delete the file; field data must survive investigation.
            SQLiteDatabase.openOrCreateDatabase(file, key, null) { _, error -> throw error }.also {
                it.execSQL("PRAGMA synchronous=FULL")
                it.beginTransaction()
                try {
                    when (it.version) {
                        0 -> {
                            it.execSQL("CREATE TABLE auth(id INTEGER PRIMARY KEY CHECK(id=1),user TEXT,device TEXT,sid TEXT,csrf TEXT,expires INTEGER,roles TEXT)")
                            it.execSQL("CREATE TABLE ledger(user TEXT,device TEXT,version INTEGER,state TEXT,last_sync INTEGER, PRIMARY KEY(user,device))")
                            it.execSQL("""CREATE TABLE outbox(
                                id TEXT PRIMARY KEY,user TEXT NOT NULL,device TEXT NOT NULL,body TEXT NOT NULL,
                                dependency TEXT,status TEXT NOT NULL,tries INTEGER DEFAULT 0,next_run INTEGER DEFAULT 0,
                                error TEXT,reference TEXT)""")
                            it.execSQL("CREATE INDEX user_queue ON outbox(user,device,status)")
                            it.version = 1
                        }
                        1, 2 -> Unit
                        else -> throw FieldError("A newer version of NEWSIS Sales is required.")
                    }
                    if (it.version == 1) {
                        // Additive migration: do not reconstruct the queue or change its FIFO rowids.
                        it.execSQL("ALTER TABLE outbox ADD COLUMN backed_up INTEGER NOT NULL DEFAULT 0")
                        it.version = 2
                    }
                    // Separate cache so background updates never invalidate an in-flight ledger commit.
                    it.execSQL("""CREATE TABLE IF NOT EXISTS bank_directory(
                        user TEXT,device TEXT,revision INTEGER,body TEXT,PRIMARY KEY(user,device))""")
                    it.setTransactionSuccessful()
                } finally { it.endTransaction() }
            }
        } finally { key.fill(0) }
    }

    private fun <R> transaction(action: () -> R): R = synchronized(mutex) {
        db.beginTransaction()
        try { action().also { db.setTransactionSuccessful() } }
        finally { db.endTransaction() }
    }

    fun session(): Session = synchronized(mutex) {
        db.rawQuery("SELECT user,device,sid,csrf,expires,roles FROM auth", emptyArray<String>()).use {
            if (!it.moveToFirst() || it.getLong(4) - System.currentTimeMillis() !in 1..lifetime)
                throw FieldError("Sign in online to continue.", "AUTH_REQUIRED")
            Session(it.getString(0),it.getString(1),it.getString(2),it.getString(3),it.getLong(4),JSONArray(it.getString(5)))
        }
    }

    fun activate(s: Session) = transaction {
        db.execSQL("INSERT OR REPLACE INTO auth VALUES(1,?,?,?,?,?,?)",
            arrayOf<Any?>(s.user,s.device,s.sid,s.csrf,s.expires,s.roles.toString()))
        db.execSQL("INSERT OR IGNORE INTO ledger(user,device,version) VALUES(?,?,0)", arrayOf(s.user,s.device))
    }

    fun logout(sid: String? = null) = transaction {
        if (sid == null) db.execSQL("DELETE FROM auth")
        else db.execSQL("DELETE FROM auth WHERE sid=?", arrayOf(sid))
    }

    // Android cursor windows can be smaller than a selfie plus other pending attachments.
    private fun text(query: String, args: Array<String>): String {
        val output = StringBuilder()
        var offset = 1
        while (true) {
            val fragment = db.rawQuery(query, arrayOf(offset.toString(), *args)).use {
                check(it.moveToFirst())
                it.getString(0).orEmpty()
            }
            output.append(fragment)
            if (fragment.codePointCount(0, fragment.length) < 100000) break
            offset += 100000
        }
        return output.toString()
    }

    // Inspect every device owner, even when their session has expired.
    fun updateBlocked(): Boolean = transaction {
        db.rawQuery("SELECT 1 FROM outbox WHERE status!='Synced' LIMIT 1", emptyArray<String>()).use {
            if (it.moveToFirst()) return@transaction true
        }
        db.rawQuery("SELECT user,device FROM ledger WHERE state IS NOT NULL", emptyArray<String>()).use { owners ->
            while (owners.moveToNext()) {
                val args = arrayOf(owners.getString(0), owners.getString(1))
                val state = JSONObject(text("SELECT substr(state,?,100000) FROM ledger WHERE user=? AND device=?", args))
                if (!state.isNull("draft") || !state.isNull("recovery") || state.optBoolean("pendingRecovery"))
                    return@transaction true
            }
        }
        false
    }

    fun recordDownload(s: Session) = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        db.execSQL("UPDATE ledger SET last_sync=? WHERE user=? AND device=?",
            arrayOf<Any>(System.currentTimeMillis(),s.user,s.device))
    }

    fun cacheBanks(s: Session, directory: JSONObject) = transaction {
        val revision = directory.optLong("bankRevision", -1)
        if (revision < 0 || session().sid != s.sid) return@transaction
        val body = directory.toString()
        if (body.length > 200000) return@transaction
        db.execSQL("""INSERT INTO bank_directory(user,device,revision,body) VALUES(?,?,?,?)
            ON CONFLICT(user,device) DO UPDATE SET revision=excluded.revision,body=excluded.body
            WHERE excluded.revision > bank_directory.revision
               OR (excluded.revision = bank_directory.revision AND excluded.body <> bank_directory.body)""", arrayOf(s.user,s.device,revision,body))
    }

    fun load(): JSONObject = transaction {
        val s = session()
        val args = arrayOf(s.user,s.device)
        val snapshot = JSONObject()
        db.rawQuery("SELECT body FROM bank_directory WHERE user=? AND device=?", args).use {
            if (it.moveToFirst()) snapshot.put("bankDirectory", JSONObject(it.getString(0)))
        }
        db.rawQuery("SELECT version,last_sync FROM ledger WHERE user=? AND device=?", args).use {
            check(it.moveToFirst())
            snapshot.put("version",it.getLong(0))
            if (!it.isNull(1)) snapshot.put("lastSync",it.getLong(1))
        }
        val state = text("SELECT substr(state,?,100000) FROM ledger WHERE user=? AND device=?", args)
        snapshot.put("state",if (state.isEmpty()) JSONObject.NULL else state)
        val queue = JSONArray()
        db.rawQuery("SELECT id,status,error,reference FROM outbox WHERE user=? AND device=? ORDER BY rowid", args).use {
            while (it.moveToNext()) queue.put(JSONObject().put("id",it.getString(0)).put("status",it.getString(1))
                .put("error",it.getString(2)).put("reference",it.getString(3)))
        }
        snapshot.put("queue",queue)
    }

    fun commit(version: Long, state: String, events: JSONArray): Long = transaction {
        val s = session()
        val data = JSONObject(state)
        require(data.getString("user") == s.user && data.getString("deviceId") == s.device)
        val products = data.getJSONArray("products")
        for (i in 0 until products.length()) {
            val product = products.getJSONObject(i)
            // Keep imported signed ERP balances when the policy is later disabled.
            // verifySales below checks all local deductions against the previous policy.
            if (product.stockBalance() < 0) {
                require(data.optJSONObject("policy")?.has("negativeStock") == true)
                require(!product.has("batch") && !product.flag("catalogOnly"))
            }
        }
        db.rawQuery("SELECT version FROM ledger WHERE user=? AND device=?", arrayOf(s.user,s.device)).use {
            if (!it.moveToFirst() || it.getLong(0) != version) throw FieldError("Sales changed. Refresh before trying again.")
        }
        if (events.length() > 0) {
            val now = System.currentTimeMillis()
            val window = data.optJSONObject("workWindow")
            val policyHours = data.optJSONObject("policy")?.optLong("offlineHours", 12) ?: 12L
            val hours = minOf(policyHours, window?.optLong("hours", 12) ?: 12L, 12L)
            val start = window?.optLong("at") ?: (s.expires - lifetime)
            if (hours < 1 || now - start !in 0 until hours * 3600000L)
                throw FieldError("Reconnect to renew offline permission. Pending records are safe.")
            if (data.optBoolean("pendingRecovery"))
                throw FieldError("Sync the recovered queue before recording new work.")
        }
        val sales = mutableListOf<JSONObject>()
        for (i in 0 until events.length()) {
            val row = events.getJSONObject(i)
            val id = row.getString("id")
            val body = row.getString("payload")
            val event = JSONObject(body)
            require(id.isNotBlank() && event.getString("id") == id && event.getString("deviceId") == s.device)
            if (event.optBoolean("offline")) {
                val limit = data.optJSONObject("policy")?.optLong("offlineTransactionLimit") ?: 0L
                val payload = event.getJSONObject("payload")
                if (limit > 0) when (event.getString("type")) {
                    "order", "sale" -> require(payload.units("total", Long.MAX_VALUE) <= limit)
                    "payment" -> require(payload.units("amount", Long.MAX_VALUE) <= limit)
                }
            }
            if (event.optString("type") == "sale") sales.add(event)
            val dependency = row.optString("dependsOn").takeIf { it.isNotEmpty() }
            if (dependency != null) db.rawQuery("SELECT 1 FROM outbox WHERE id=? AND user=? AND device=?",
                arrayOf(dependency,s.user,s.device)).use { require(it.moveToFirst()) }
            db.execSQL("INSERT INTO outbox(id,user,device,body,dependency,status) VALUES(?,?,?,?,?,'Pending')",
                arrayOf(id,s.user,s.device,body,dependency))
        }
        if (sales.isNotEmpty()) {
            // Read the previous allocation under the same write lock as the invoice and outbox inserts.
            val previous = JSONObject(text("SELECT substr(state,?,100000) FROM ledger WHERE user=? AND device=?", arrayOf(s.user,s.device)))
            verifySales(previous, data, sales)
        }
        db.execSQL("UPDATE ledger SET version=?,state=? WHERE user=? AND device=?",arrayOf<Any?>(version+1,state,s.user,s.device))
        version + 1
    }

    private fun JSONObject.units(key: String, max: Long = 1_000_000_000L, default: Long? = null): Long {
        if (!has(key) && default != null) return default
        val n = get(key)
        require(n is Int || n is Long)
        return (n as Number).toLong().also { require(it in 0..max) }
    }

    private fun JSONObject.flag(key: String): Boolean {
        if (!has(key)) return false
        val value = get(key)
        require(value is Boolean)
        return value
    }

    // All money is integer cents. Round the unit discount before extending the line.
    private fun JSONObject.stockBalance(): Long {
        val n = get("stock")
        require(n is Int || n is Long)
        return (n as Number).toLong().also { require(it in -1000000000L..1000000000L) }
    }

    private fun approvedDiscount(before: JSONObject, sale: JSONObject): Boolean {
        if (!sale.has("discountApproval")) return false
        val customers = before.getJSONArray("customers")
        val customer = (0 until customers.length()).map { customers.getJSONObject(it) }
            .single { it.getString("id") == sale.getString("customerId") }
        val approvals = customer.getJSONArray("saleReviews")
        val grant = (0 until approvals.length()).map { approvals.getJSONObject(it) }
            .single { it.getString("id") == sale.getString("discountApproval") }
        require(grant.getString("status") == "Approved" && grant.getString("kind") == "discount" && !grant.flag("consumed"))
        val lines = sale.getJSONArray("lines")
        val allowed = grant.getJSONArray("lines")
        require(lines.length() == allowed.length())
        for (i in 0 until lines.length()) {
            val a = lines.getJSONObject(i)
            val b = allowed.getJSONObject(i)
            for (key in listOf("sku", "qty", "price", "taxBps", "caseSize", "batch", "discountBps")) {
                require(a.opt(key) == b.opt(key))
            }
            require(a.flag("freeIssue") == b.flag("freeIssue"))
            require(a.units("discountAmount", default = 0) == b.units("discountAmount", default = 0))
        }
        return true
    }

    private fun lineTotal(product: JSONObject, line: JSONObject, qty: Long, customer: String, approved: Boolean): Long {
        if (line.has("caseSize")) require(line.units("caseSize") == product.units("caseSize"))
        val offers = product.optJSONObject("customerPrices")
        val price = if (offers != null && offers.has(customer)) offers.units(customer) else product.units("price")
        val tax = product.units("taxBps", 10000, 0)
        require(!product.flag("catalogOnly") && !line.has("amount"))
        require(line.opt("batch") == product.opt("batch"))
        require(price > 0 && line.units("price") == price && line.units("taxBps") == tax)
        val fixed = line.units("discountAmount", default = 0)
        val rate = line.units("discountBps", 9999)
        if (line.flag("freeIssue")) {
            require(product.flag("freeIssueAllowed") && fixed == 0L && rate == 0L)
            require(qty <= product.units("freeLimit", 100000, 100000))
            return 0
        }
        val cap = product.units("maxDiscountBps", 10000, 0)
        require((approved || (rate <= cap && fixed * 10000 <= price * cap)) && (fixed == 0L || rate == 0L))
        val discount = if (fixed > 0) fixed else (price * rate + 5000) / 10000
        require(discount < price)
        val net = (price - discount) * qty
        return net + (net * tax + 5000) / 10000
    }

    private fun verifySales(before: JSONObject, after: JSONObject, sales: List<JSONObject>) {
        fun objects(rows: JSONArray) = (0 until rows.length()).map { rows.getJSONObject(it) }
        fun catalogue(data: JSONObject): Map<String, JSONObject> {
            val products = objects(data.getJSONArray("products"))
            val bySku = products.associateBy { it.getString("sku") }
            require(bySku.size == products.size)
            return bySku
        }
        val products = catalogue(before)
        val available = products.mapValues { it.value.stockBalance() }.toMutableMap()
        val invoices = objects(after.getJSONArray("invoices"))
        for (event in sales) {
            require(before.getString("sessionId") == event.getString("sessionId") && !before.isNull("sessionId"))
            val sale = event.getJSONObject("payload")
            val invoice = invoices.single { it.getString("id") == event.getString("id") }
            require(invoice.getString("reference") == sale.getString("reference"))
            require(invoice.getString("customerId") == sale.getString("customerId"))
            require(invoice.getJSONArray("lines").toString() == sale.getJSONArray("lines").toString())
            val approved = approvedDiscount(before, sale)
            val lines = objects(sale.getJSONArray("lines"))
            require(lines.size in 1..200)
            val seen = mutableSetOf<Pair<String, Boolean>>()
            var total = 0L
            for (line in lines) {
                val sku = line.getString("sku")
                require(seen.add(sku to line.flag("freeIssue")))
                val qty = line.units("qty", 100000)
                val old = available.getValue(sku)
                val product = products.getValue(sku)
                if (qty < 1 || qty > old || product.flag("catalogOnly"))
                    throw FieldError("Insufficient vehicle stock or invalid quantity.")
                // Paid and free issues consume the same physical allocation.
                available[sku] = old - qty
                total += lineTotal(product, line, qty, sale.getString("customerId"), approved)
            }
            val cash = sale.units("cash")
            val credit = sale.optJSONObject("returnCredit")?.units("amount") ?: 0
            require(cash + credit <= total && invoice.units("paid") == cash + credit)
            require(total == sale.units("total") && total == invoice.units("total"))
        }
        require(available == catalogue(after).mapValues { it.value.stockBalance() })
    }

    data class Claim(val id: String, val body: String, val attempt: Int)

    fun retry(s: Session, approved: Set<String> = emptySet(), manual: Boolean = true,
              blockedBackups: Set<String> = emptySet()) = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        if (manual) db.execSQL("UPDATE outbox SET next_run=0,status='Pending',error=NULL WHERE user=? AND device=? AND status IN ('Pending','Failed')",
            arrayOf(s.user,s.device))
        for (id in blockedBackups)
            db.execSQL("""UPDATE outbox SET status='Failed',error='Invoice backup rejected. Review the original with your supervisor.'
                WHERE user=? AND device=? AND id=? AND backed_up=0 AND status IN ('Pending','Failed')""",
                arrayOf(s.user,s.device,id))
        for (id in approved - blockedBackups)
            db.execSQL("UPDATE outbox SET next_run=0,status='Pending',error=NULL WHERE user=? AND device=? AND id=? AND status='Conflict'",
                arrayOf(s.user,s.device,id))
    }

    fun unprotected(s: Session): List<Pair<String,Boolean>> = synchronized(mutex) {
        db.rawQuery("""SELECT id,status FROM outbox WHERE user=? AND device=? AND status!='Synced'
            AND backed_up=0 ORDER BY rowid""", arrayOf(s.user,s.device)).use {
            buildList { while (it.moveToNext()) add(it.getString(0) to (it.getString(1) == "Conflict")) }
        }
    }

    fun pendingBody(s: Session, id: String): String = synchronized(mutex) {
        if (session().sid != s.sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        text("SELECT substr(body,?,100000) FROM outbox WHERE id=? AND user=? AND device=?", arrayOf(id,s.user,s.device))
    }

    fun backedUp(s: Session, id: String) = transaction {
        db.execSQL("UPDATE outbox SET backed_up=1 WHERE id=? AND user=? AND device=?",arrayOf(id,s.user,s.device))
    }

    // The only caller receives this record directly from the authenticated ERP endpoint,
    // never from WebView input. It cannot enter the new-sale path or replace a local row.
    fun restore(s: Session, version: Long, id: String, response: JSONObject) = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        val event = response.getJSONObject("event")
        require(event.getString("deviceId") == s.device && event.getString("id") == id)
        val snapshot = load()
        require(snapshot.getLong("version") == version)
        val state = JSONObject(snapshot.getString("state"))
        require(state.getString("user") == s.user && state.getString("deviceId") == s.device)
        require(state.isNull("draft") && !state.optBoolean("readOnly"))
        val events = state.getJSONArray("events")
        require((0 until events.length()).none { events.getJSONObject(it).getString("id") == id })
        events.put(event)
        state.put("pendingRecovery", true)
        val queue = snapshot.getJSONArray("queue")
        val previous = queue.optJSONObject(queue.length()-1)?.getString("id")
        val status = if (response.getString("state") in setOf("Pending","Rejected")) "Conflict" else "Pending"
        db.execSQL("INSERT INTO outbox(id,user,device,body,dependency,status,backed_up) VALUES(?,?,?,?,?,?,1)",
            arrayOf(id,s.user,s.device,event.toString(),previous,status))
        db.execSQL("UPDATE ledger SET version=?,state=? WHERE user=? AND device=?", arrayOf<Any>(version+1,state.toString(),s.user,s.device))
    }

    // Purge only capture evidence from acknowledged events, including the redundant outbox
    // body. Uploaded financial attachments, pending payloads and the original UUIDs survive.
    fun expireEvidence(s: Session, now: Long = System.currentTimeMillis()) = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        val snapshot = load()
        if (snapshot.isNull("state")) return@transaction
        val state = JSONObject(snapshot.getString("state"))
        val policy = state.optJSONObject("policy")
        if (policy?.optBoolean("legalHold") == true) return@transaction
        val days = policy?.optLong("retentionDays",90L) ?: 90L
        if (days !in 1L..3650L) return@transaction
        val cutoff = now - days * 86400000L
        val events = state.optJSONArray("events") ?: return@transaction
        val queue = snapshot.getJSONArray("queue")
        val synced = (0 until queue.length()).map { queue.getJSONObject(it) }
            .filter { it.getString("status") == "Synced" }.map { it.getString("id") }.toSet()
        var dirty = false
        val expiredCustomers = mutableSetOf<String>()
        for (i in 0 until events.length()) {
            val event = events.getJSONObject(i)
            val id = event.getString("id")
            if (id !in synced) continue
            val occurred = runCatching { java.time.Instant.parse(event.getString("createdAt")).toEpochMilli() }.getOrNull()
            val expired = occurred != null && occurred <= cutoff
            val payload = event.optJSONObject("payload") ?: continue
            val fields = mutableListOf<String>()
            if (event.optString("type") == "customer") fields.addAll(listOf("nic","brNumber"))
            if (expired) {
                fields.addAll(listOf("latitude","longitude","accuracy","location","gps"))
                if (event.optString("type") in setOf("checkin","checkout","customer")) fields.addAll(listOf("photo","qrProof"))
                if (event.optString("type") == "customer") expiredCustomers.add(id)
            }
            if (!(expired && event.has("location")) && !event.has("offlinePermit") && fields.none { payload.has(it) }) continue
            dirty = true
            fields.forEach { payload.remove(it) }
            if (expired) event.remove("location")
            event.remove("offlinePermit")
            db.execSQL("UPDATE outbox SET body=? WHERE id=? AND user=? AND device=? AND status='Synced'",
                arrayOf(event.toString(),id,s.user,s.device))
        }
        val customers = state.optJSONArray("customers")
        if (customers != null && expiredCustomers.isNotEmpty()) for (i in 0 until customers.length()) {
            val row = customers.getJSONObject(i)
            if (row.optString("id") in expiredCustomers && (row.has("latitude") || row.has("longitude"))) {
                row.remove("latitude")
                row.remove("longitude")
                dirty = true
            }
        }
        if (dirty) db.execSQL("UPDATE ledger SET version=version+1,state=? WHERE user=? AND device=?",
            arrayOf(state.toString(),s.user,s.device))
    }

    private data class Head(val id: String, val nextRun: Long, val tries: Int)

    // Only reviewed or delayed invoices and retired special orders can be
    // passed. Never jump a live delivery lease or a shift boundary.
    private fun head(s: Session): Head? {
        val holds = InvoiceHolds()
        var delayed: Head? = null
        val now = System.currentTimeMillis()
        db.rawQuery("""SELECT id,status,next_run,tries FROM outbox
            WHERE user=? AND device=? AND status!='Synced' ORDER BY rowid""",
            arrayOf(s.user,s.device)).use {
            while (it.moveToNext()) {
                val row = Head(it.getString(0),it.getLong(2),it.getInt(3))
                val status = it.getString(1)
                if (status == "Syncing" && row.nextRun > now) return row
                val review = status == "Failed" || status == "Conflict"
                val waiting = status == "Pending" && row.nextRun > now
                if (!holds.active && !review && !waiting) return row
                val body = pendingBody(s,row.id)
                val event = JSONObject(body)
                when (holds.next(event)) {
                    InvoiceHolds.Action.STOP -> return delayed
                    InvoiceHolds.Action.WAIT -> continue
                    InvoiceHolds.Action.READY -> Unit
                }
                if (review && legacySpecial(body)) continue
                if ((review || waiting) && event.optString("type") == "sale") {
                    holds.hold(event)
                    if (waiting && delayed == null) delayed = row
                    continue
                }
                return if (review) delayed else row
            }
            // Keep WorkManager scheduled for a transient failure, never for a
            // supervisor hold alone. Registration is also checked periodically.
            return delayed
        }
    }

    fun claim(s: Session): Claim? = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.")
        val now = System.currentTimeMillis()
        val row = head(s) ?: return@transaction null
        if (row.nextRun > now) return@transaction null
        val body = pendingBody(s,row.id)
        db.execSQL("UPDATE outbox SET status='Syncing',tries=tries+1,next_run=? WHERE id=?",arrayOf<Any?>(now+120000,row.id))
        Claim(row.id,body,row.tries+1)
    }

    fun finish(s: Session, item: Claim, reference: String?, retry: Boolean, error: String?, conflict: Boolean = false) = transaction {
        val delay = (15000L shl item.attempt.coerceAtMost(8)) + kotlin.random.Random.nextLong(10000)
        val status = when { error == null -> "Synced"; retry -> "Pending"; conflict -> "Conflict"; else -> "Failed" }
        db.execSQL("UPDATE outbox SET status=?,reference=?,error=?,next_run=? WHERE id=? AND tries=? AND status='Syncing'",
            arrayOf<Any?>(status,reference,error,System.currentTimeMillis()+delay,item.id,item.attempt))
        if (error==null) db.execSQL("UPDATE ledger SET last_sync=? WHERE user=? AND device=?",
            arrayOf<Any?>(System.currentTimeMillis(),s.user,s.device))
    }

    fun pending(s: Session): Boolean = synchronized(mutex) { head(s) != null }

    override fun close() = synchronized(mutex) { db.close() }
}
