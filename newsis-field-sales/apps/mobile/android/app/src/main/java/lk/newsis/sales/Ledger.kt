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

// ERPNext checks the vehicle empties balance when a bottle transfer arrives.
// Collected bottles reach it only with their sale. Keep in step with web-outbox.ts.
internal fun movesEmpties(event: JSONObject): Boolean = when (event.optString("type")) {
    "bottle_transfer" -> true
    "sale" -> (event.optJSONObject("payload")?.optJSONArray("bottleReturns")?.length() ?: 0) > 0
    else -> false
}

internal class Ledger(context: Context, private val nowMs: () -> Long = System::currentTimeMillis) : AutoCloseable {
    companion object {
        init { System.loadLibrary("sqlcipher") }
        // WebView calls and WorkManager share this Android process. Serialize only DB access.
        private val mutex = Any()
        const val lifetime = 12 * 60 * 60 * 1000L

        // Older clients could accept a blank or malformed receipt. Quarantine
        // before any worker, evidence expiry or upgrade check trusts that status.
        // Never re-post blindly: the server may already have committed the event.
        private fun verifyReceipts(db: SQLiteDatabase) {
            val suspect = mutableListOf<Long>()
            db.rawQuery("SELECT rowid,substr(reference,1,141) FROM outbox WHERE status='Synced'",
                emptyArray<String>()).use {
                while (it.moveToNext()) if (!validReference(it.getString(1))) suspect.add(it.getLong(0))
            }
            for (row in suspect) {
                db.execSQL("""UPDATE ledger SET last_sync=NULL WHERE EXISTS (
                    SELECT 1 FROM outbox WHERE rowid=? AND user=ledger.user AND device=ledger.device)""",arrayOf<Any?>(row))
                db.execSQL("""UPDATE outbox SET status='Failed',issue='damaged',next_run=0,
                    error='Receipt missing. Ask support to verify the original. Do not re-enter it.'
                    WHERE rowid=?""",arrayOf<Any?>(row))
            }
        }
    }

    private val db = synchronized(mutex) {
        val file = File(context.noBackupFilesDir, "sales.db")
        val key = Vault.open(context, file)
        try {
            // Default corruption handler may delete the file; field data must survive investigation.
            val connection = SQLiteDatabase.openOrCreateDatabase(file, key, null) { _, error -> throw error }
            try {
                connection.execSQL("PRAGMA synchronous=FULL")
                connection.beginTransaction()
                try {
                    when (connection.version) {
                        0 -> {
                            connection.execSQL("CREATE TABLE auth(id INTEGER PRIMARY KEY CHECK(id=1),user TEXT,device TEXT,sid TEXT,csrf TEXT,expires INTEGER,roles TEXT)")
                            connection.execSQL("CREATE TABLE ledger(user TEXT,device TEXT,version INTEGER,state TEXT,last_sync INTEGER, PRIMARY KEY(user,device))")
                            connection.execSQL("""CREATE TABLE outbox(
                                id TEXT PRIMARY KEY,user TEXT NOT NULL,device TEXT NOT NULL,body TEXT NOT NULL,
                                dependency TEXT,status TEXT NOT NULL,tries INTEGER DEFAULT 0,next_run INTEGER DEFAULT 0,
                                error TEXT,reference TEXT)""")
                            connection.execSQL("CREATE INDEX user_queue ON outbox(user,device,status)")
                            connection.version = 1
                        }
                        1, 2, 3 -> Unit
                        else -> throw FieldError("A newer version of NEWSIS Sales is required.")
                    }
                    if (connection.version == 1) {
                        // Additive migration: do not reconstruct the queue or change its FIFO rowids.
                        connection.execSQL("ALTER TABLE outbox ADD COLUMN backed_up INTEGER NOT NULL DEFAULT 0")
                        connection.version = 2
                    }
                    if (connection.version == 2) {
                        // Never rebuild the table: preserve row order, existing leases,
                        // immutable UUIDs, receipts and any in-flight encrypted evidence.
                        connection.execSQL("ALTER TABLE outbox ADD COLUMN last_attempt INTEGER")
                        connection.execSQL("ALTER TABLE outbox ADD COLUMN server_retry INTEGER")
                        connection.execSQL("ALTER TABLE outbox ADD COLUMN issue TEXT")
                        connection.execSQL("UPDATE outbox SET issue='review' WHERE status='Conflict'")
                        connection.execSQL("UPDATE outbox SET issue='validation' WHERE status='Failed'")
                        connection.execSQL("""CREATE TABLE sync_pause(user TEXT,device TEXT,attempts INTEGER,
                            last_attempt INTEGER,next_run INTEGER,server_limit INTEGER,PRIMARY KEY(user,device))""")
                        connection.version = 3
                    }
                    // Separate cache so background updates never invalidate an in-flight ledger commit.
                    connection.execSQL("""CREATE TABLE IF NOT EXISTS bank_directory(
                        user TEXT,device TEXT,revision INTEGER,body TEXT,PRIMARY KEY(user,device))""")
                    // Expenses have a separate encrypted CAS journal. Sales ledger/state
                    // versions, queues, FIFO and stock validation remain unchanged.
                    connection.execSQL("""CREATE TABLE IF NOT EXISTS expense_journal(
                        user TEXT,device TEXT,version INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(user,device))""")
                    verifyReceipts(connection)
                    connection.setTransactionSuccessful()
                } finally { connection.endTransaction() }
                connection
            } catch (failure: Exception) {
                connection.close()
                throw failure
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
        db.execSQL("""UPDATE outbox SET next_run=0 WHERE user=? AND device=? AND status IN ('Pending','Conflict')
            AND issue='auth' AND coalesce(server_retry,0)<=?""",arrayOf<Any?>(s.user,s.device,nowMs()))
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

    fun expenseLoad(s: Session): JSONObject = transaction {
        requireOwner(s)
        expenseStored(s)
    }

    fun expenseCheckOwner(s: Session) = synchronized(mutex) { requireOwner(s) }

    private fun expenseStored(s: Session): JSONObject {
        val args = arrayOf(s.user, s.device)
        val version = db.rawQuery("SELECT version FROM expense_journal WHERE user=? AND device=?",args).use {
            if (it.moveToFirst()) it.getLong(0) else 0L
        }
        val body = if (version == 0L) "" else text(
            "SELECT substr(body,?,100000) FROM expense_journal WHERE user=? AND device=?",args)
        return JSONObject().put("version",version).put("body",body)
    }

    fun expenseSave(s: Session, version: Long, body: String): JSONObject = transaction {
        requireOwner(s)
        require(body.length <= ExpenseWire.maxJournal)
        JSONObject(body)
        val args = arrayOf(s.user,s.device)
        val actual = db.rawQuery("SELECT version FROM expense_journal WHERE user=? AND device=?",args).use {
            if (it.moveToFirst()) it.getLong(0) else 0L
        }
        if (actual != version) throw FieldError("Expense changed on another screen. Reload.", "EXPENSE_CAS")
        db.execSQL("INSERT OR REPLACE INTO expense_journal(user,device,version,body) VALUES(?,?,?,?)",
            arrayOf<Any>(s.user,s.device,version+1L,body))
        JSONObject().put("version",version+1L)
    }

    // Merge acknowledgements and retry decisions into the latest journal
    // under the DB mutex, independently of the sales ledger version. A
    // foreground save may commit while the worker is waiting on HTTP.
    fun expenseUpdate(s: Session, change: (JSONObject) -> Unit) = transaction {
        requireOwner(s)
        val stored = expenseStored(s)
        val raw = stored.getString("body")
        val journal = ExpenseWire.journal(raw, s.user)
        val before = journal.toString()
        change(journal)
        val body = journal.toString()
        if (before != body) {
            if (body.length > ExpenseWire.maxJournal) throw FieldError("Expense storage is full. Keep saved work.", "EXPENSE_FULL")
            db.execSQL("INSERT OR REPLACE INTO expense_journal(user,device,version,body) VALUES(?,?,?,?)",
                arrayOf<Any>(s.user,s.device,stored.getLong("version")+1L,body))
        }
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
               OR (excluded.revision = bank_directory.revision AND excluded.body <> bank_directory.body)""", arrayOf<Any?>(s.user,s.device,revision,body))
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
        snapshot.put("syncHealth",health(s))
        db.rawQuery("""SELECT id,status,error,substr(reference,1,141),tries,last_attempt,next_run,backed_up,issue,server_retry
            FROM outbox WHERE user=? AND device=? ORDER BY rowid""", args).use {
            while (it.moveToNext()) {
                val row = JSONObject().put("id",it.getString(0)).put("status",it.getString(1))
                    .put("error",it.getString(2))
                    .put("attempts",it.getInt(4)).put("backedUp",it.getInt(7) == 1).put("issue",it.getString(8))
                if (it.getString(1) == "Synced" && validReference(it.getString(3))) row.put("reference",it.getString(3))
                if (!it.isNull(5)) row.put("lastAttempt",it.getLong(5))
                if (it.getLong(6) > 0 && (it.getString(1) == "Pending" || it.getString(8) == "backup"))
                    row.put("retryAt",it.getLong(6))
                if (!it.isNull(9)) row.put("serverRetryAt",it.getLong(9))
                queue.put(row)
            }
        }
        snapshot.put("queue",queue)
    }

    data class Download(val sid: String, val route: String, val warehouse: String, val received: Long)

    fun commit(version: Long, state: String, events: JSONArray, download: Download? = null): Long = transaction {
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
            val dependency = if (row.isNull("dependsOn")) null else row.optString("dependsOn").takeIf { it.isNotEmpty() }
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
        if (download != null && download.sid == s.sid && data.opt("route") == download.route &&
            data.opt("warehouse") == download.warehouse && data.optLong("downloadedAt") in download.received..nowMs()) {
            db.execSQL("UPDATE ledger SET last_sync=? WHERE user=? AND device=? AND coalesce(last_sync,0)<?",
                arrayOf<Any?>(download.received,s.user,s.device,download.received))
        }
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

    private fun bottleCredit(before: JSONObject, sale: JSONObject): Long {
        if (!sale.has("bottleReturns")) return 0
        val rows = sale.getJSONArray("bottleReturns")
        val types = before.optJSONObject("policy")?.optJSONArray("bottleTypes")
            ?: throw FieldError("Bottle returns are not enabled for this vehicle.")
        val base = (0 until types.length()).map { types.getJSONObject(it) }
            .associate { it.getString("sku") to it.units("baseValue", 10_000_000L) }
        require(rows.length() in 1..20)
        val allowed = setOf("sku", "qty", "baseValue", "value", "reason")
        val seen = mutableSetOf<String>()
        var credit = 0L
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            require(row.keys().asSequence().all { it in allowed })
            val sku = row.getString("sku")
            require(seen.add(sku) && base.containsKey(sku) && base[sku] == row.units("baseValue", 10_000_000L))
            val qty = row.units("qty", 100_000L)
            require(qty >= 1)
            if (row.has("reason")) require(row.get("reason") is String && row.getString("reason").length <= 140)
            credit += qty * row.units("value", 10_000_000L)
        }
        return credit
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
            // Empty bottle credit is quantity x the value edited for this sale only.
            val bottles = bottleCredit(before, sale)
            require(cash + credit + bottles <= total && invoice.units("paid") == cash + credit + bottles)
            require(total == sale.units("total") && total == invoice.units("total"))
        }
        require(available == catalogue(after).mapValues { it.value.stockBalance() })
    }

    data class Claim(val id: String, val body: String, val attempt: Int)

    private fun requireOwner(s: Session) {
        val current = session()
        if (current.user != s.user || current.device != s.device || current.sid != s.sid)
            throw FieldError("Sign in again to resume synchronisation.", "AUTH_REQUIRED")
    }

    private fun health(s: Session): JSONObject? = db.rawQuery("""SELECT attempts,last_attempt,next_run,server_limit
        FROM sync_pause WHERE user=? AND device=?""",arrayOf(s.user,s.device)).use {
        if (!it.moveToFirst()) null else JSONObject().put("attempts",it.getInt(0)).put("lastAttempt",it.getLong(1))
            .put("retryAt",it.getLong(2)).put("serverLimit",it.getInt(3)==1)
    }

    fun paused(s: Session, manual: Boolean = false): Boolean = synchronized(mutex) {
        requireOwner(s)
        val pause = health(s) ?: return@synchronized false
        val now = nowMs()
        pause.getLong("retryAt") > now && (pause.getBoolean("serverLimit") ||
            (!manual && pause.getLong("lastAttempt") <= now))
    }

    fun pause(s: Session, serverLimit: Boolean, until: Long? = null) = transaction {
        val now = nowMs()
        val previous = health(s)
        val tries = (previous?.optInt("attempts") ?: 0) + 1
        val deadline = maxOf(until ?: 0,now + RetryPolicy.delay(tries),previous?.optLong("retryAt") ?: 0)
        val limited = serverLimit || (previous?.optBoolean("serverLimit") == true && previous.getLong("retryAt") > now)
        db.execSQL("INSERT OR REPLACE INTO sync_pause VALUES(?,?,?,?,?,?)",
            arrayOf<Any?>(s.user,s.device,tries,now,deadline,if (limited) 1 else 0))
    }

    fun registered(s: Session) = transaction {
        requireOwner(s)
        db.execSQL("DELETE FROM sync_pause WHERE user=? AND device=? AND (server_limit=0 OR next_run<=?)",
            arrayOf<Any?>(s.user,s.device,nowMs()))
    }

    fun retry(s: Session, approved: Set<String> = emptySet(), manual: Boolean = true) = transaction {
        requireOwner(s)
        val now = nowMs()
        // A process can die between a remote commit and a local finish. Reclaim
        // its lease, including wall-clock rollback, without reusing its attempt.
        db.execSQL("""UPDATE outbox SET status='Pending',next_run=0,issue='temporary',
            error='Checking the original receipt. Do not re-enter this transaction.'
            WHERE user=? AND device=? AND status='Syncing' AND (next_run<=? OR next_run>?)""",
            arrayOf<Any?>(s.user,s.device,now,now+RetryPolicy.lease))
        if (manual) db.execSQL("""UPDATE outbox SET next_run=0,status='Pending',error=NULL,issue=NULL
            WHERE user=? AND device=? AND status IN ('Pending','Failed')
            AND coalesce(issue,'')!='damaged' AND coalesce(server_retry,0)<=?""",arrayOf<Any?>(s.user,s.device,now))
        if (manual) db.execSQL("""UPDATE outbox SET next_run=0,issue='review'
            WHERE user=? AND device=? AND status='Conflict' AND issue='backup'
            AND backed_up=0 AND coalesce(server_retry,0)<=?""",arrayOf<Any?>(s.user,s.device,now))
        for (id in approved)
            db.execSQL("""UPDATE outbox SET next_run=0,status='Pending',error=NULL,issue=NULL
                WHERE user=? AND device=? AND id=? AND status='Conflict' AND coalesce(server_retry,0)<=?""",
                arrayOf<Any?>(s.user,s.device,id,now))
    }

    fun unprotected(s: Session, recovery: Boolean): List<Pair<String,Boolean>> = synchronized(mutex) {
        requireOwner(s)
        val now = nowMs()
        db.rawQuery("""SELECT id,status FROM outbox WHERE user=? AND device=? AND backed_up=0
            AND (status='Conflict' OR (?='1' AND status='Pending'))
            AND (server_retry IS NULL OR server_retry<=?) AND (next_run<=? OR last_attempt>? OR (status='Conflict' AND issue='review'))
            AND NOT (status='Conflict' AND coalesce(issue,'')='backup' AND next_run=0)
            ORDER BY last_attempt,rowid LIMIT 24""",arrayOf(s.user,s.device,if (recovery) "1" else "0",now.toString(),now.toString(),now.toString())).use {
            buildList { while (it.moveToNext()) add(it.getString(0) to (it.getString(1) == "Conflict")) }
        }
    }

    fun pendingBody(s: Session, id: String): String = synchronized(mutex) {
        requireOwner(s)
        text("SELECT substr(body,?,100000) FROM outbox WHERE id=? AND user=? AND device=?", arrayOf(id,s.user,s.device))
    }

    private fun reviewMessage(issue: String?) = when (issue) {
        "rejected" -> "Supervisor rejected this record. Contact your manager. Do not re-enter it."
        "review" -> "Waiting for supervisor approval. Keep this record on the device."
        else -> null
    }

    fun backedUp(s: Session, id: String, state: String) = transaction {
        requireOwner(s)
        val issue = when (state) {
            "Pending" -> "review"
            "Rejected" -> "rejected"
            "Recorded" -> {
                // The server already has this UUID. Replay it to fetch the
                // actual reference, never acknowledge from checkpoint state.
                db.execSQL("""UPDATE outbox SET status='Pending',backed_up=1,issue=NULL,error=NULL,
                    next_run=0,server_retry=NULL,last_attempt=? WHERE id=? AND user=? AND device=?
                    AND status IN ('Pending','Conflict')""",arrayOf<Any?>(nowMs(),id,s.user,s.device))
                return@transaction
            }
            "Approved", "Saved" -> null
            else -> throw UnconfirmedReceipt()
        }
        db.execSQL("""UPDATE outbox SET backed_up=1, next_run=0,server_retry=NULL,last_attempt=?,
            status=CASE WHEN ? IS NOT NULL THEN 'Conflict' ELSE status END,
            issue=CASE WHEN ? IS NOT NULL THEN ? WHEN issue='backup' THEN NULL ELSE issue END,
            error=CASE WHEN ? IS NOT NULL THEN coalesce(?,error) WHEN issue='backup' THEN NULL ELSE error END
            WHERE id=? AND user=? AND device=? AND status IN ('Pending','Conflict')""",
            arrayOf<Any?>(nowMs(),issue,issue,issue,issue,reviewMessage(issue),id,s.user,s.device))
    }

    fun backupFailed(s: Session, id: String, retry: Boolean, serverRetryAt: Long? = null, auth: Boolean = false) = transaction {
        val now = nowMs()
        val tries = db.rawQuery("SELECT tries FROM outbox WHERE user=? AND device=? AND id=?",
            arrayOf(s.user,s.device,id)).use { if (it.moveToFirst()) it.getInt(0) + 1 else return@transaction }
        val retryAt = if (retry) maxOf(serverRetryAt ?: 0,now+RetryPolicy.delay(tries)) else 0L
        val error = when {
            auth -> "Sign in again to resume synchronisation."
            retry -> "Backup not confirmed. Saved on this device. Retrying automatically."
            else -> "Backup rejected. Ask your supervisor to review the original. Do not re-enter it."
        }
        db.execSQL("""UPDATE outbox SET tries=?,last_attempt=?,next_run=?,server_retry=?,issue=?,error=?,
            status=CASE WHEN status='Conflict' THEN status ELSE ? END
            WHERE user=? AND device=? AND id=? AND backed_up=0 AND status IN ('Pending','Conflict')""",
            arrayOf<Any?>(tries,now,retryAt,serverRetryAt,if (auth) "auth" else "backup",error,
                if (retry) "Pending" else "Failed",s.user,s.device,id))
    }

    // The only caller receives this record directly from the authenticated ERP endpoint,
    // never from WebView input. It cannot enter the new-sale path or replace a local row.
    fun restore(s: Session, version: Long, id: String, response: JSONObject) = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        val event = response.getJSONObject("event")
        require(response.opt("state") in setOf("Saved","Approved","Pending","Rejected"))
        require(validBody(event,s,id) && event.has("type"))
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
        val issue = when (response.getString("state")) {
            "Pending" -> "review"
            "Rejected" -> "rejected"
            else -> null
        }
        db.execSQL("INSERT INTO outbox(id,user,device,body,dependency,status,backed_up,issue,error) VALUES(?,?,?,?,?,?,1,?,?)",
            arrayOf(id,s.user,s.device,event.toString(),previous,status,issue,reviewMessage(issue)))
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
            .filter { it.getString("status") == "Synced" && validReference(it.opt("reference")) }.map { it.getString("id") }.toSet()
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

    private fun validBody(event: JSONObject, s: Session, id: String): Boolean {
        if (event.opt("id") != id || event.opt("deviceId") != s.device) return false
        // The pilot v1 upgrade fixture contains only id and deviceId. Leave
        // that immutable legacy envelope for server validation.
        if (!event.has("type")) return !event.has("payload")
        val payload = event.optJSONObject("payload") ?: return false
        if (event.opt("type") !in setOf("sale","payment","return","order","customer","visit",
                "transfer","load","checkin","checkout","bottle_transfer")) return false
        if (event.optString("type") == "payment") {
            val lines = payload.optJSONArray("allocations") ?: return false
            for (i in 0 until lines.length())
                if (lines.optJSONObject(i)?.opt("invoiceId") !is String) return false
        }
        return true
    }

    private fun parse(body: String) = try { JSONObject(body) } catch (_: org.json.JSONException) { null }

    private fun intact(s: Session, id: String, event: JSONObject?): Boolean {
        if (event != null && validBody(event,s,id)) return true
        db.execSQL("""UPDATE outbox SET status='Failed',issue='damaged',next_run=0,
            error='Local record incomplete. Keep this device and contact support. Do not re-enter it.'
            WHERE id=? AND user=? AND device=? AND status!='Synced' AND coalesce(issue,'')!='damaged'""",
            arrayOf(id,s.user,s.device))
        return false
    }

    fun backupBody(s: Session, id: String): String? = transaction {
        val body = pendingBody(s,id)
        if (intact(s,id,parse(body))) body else null
    }

    private fun awaiting(s: Session, id: String): Boolean = db.rawQuery(
        "SELECT 1 FROM outbox WHERE id=? AND user=? AND device=? AND status!='Synced'",
        arrayOf(id,s.user,s.device)).use { it.moveToFirst() }

    private fun waitForLink(s: Session,id: String) {
        db.execSQL("""UPDATE outbox SET issue='dependency',
            error='Waiting for a linked transaction. If this persists, contact your supervisor.'
            WHERE id=? AND user=? AND device=? AND status='Pending' AND issue IS NULL""",arrayOf(id,s.user,s.device))
    }

    private data class Head(val id: String, val body: String, val tries: Int, val ready: Boolean)

    // Distinguish a blocked link from ordinary FIFO order. An unresolved shift
    // boundary or unrecognisable body cannot safely be passed.
    private fun head(s: Session, recovery: Boolean): Head? {
        requireOwner(s)
        val now = nowMs()
        val waiting = Head("","",0,false)
        val holds = InvoiceHolds()
        // Shifts with an earlier unsent bottle collection or transfer.
        val empties = mutableSetOf<String>()
        var delayed: Head? = null
        // A manual retry or approval can make an EARLIER row eligible while a
        // later worker owns a live lease. Check for that lease before scanning.
        db.rawQuery("""SELECT 1 FROM outbox WHERE user=? AND device=? AND status='Syncing'
            AND next_run>? AND next_run<=? LIMIT 1""",
            arrayOf(s.user,s.device,now.toString(),(now+RetryPolicy.lease).toString())).use {
            if (it.moveToFirst()) return waiting
        }
        db.rawQuery("""SELECT o.id,o.status,o.next_run,o.tries,o.backed_up,o.last_attempt,o.server_retry,o.issue,
            o.dependency IS NOT NULL AND (p.rowid IS NULL OR p.rowid>=o.rowid)
            FROM outbox o LEFT JOIN outbox p ON p.id=o.dependency AND p.user=o.user AND p.device=o.device
            WHERE o.user=? AND o.device=? AND o.status!='Synced' ORDER BY o.rowid""",arrayOf(s.user,s.device)).use {
            while (it.moveToNext()) {
                val id = it.getString(0)
                val status = it.getString(1)
                val body = pendingBody(s,id)
                val event = parse(body)
                if (!intact(s,id,event) || event == null) {
                    if (event?.opt("id") == id && event.opt("deviceId") == s.device && holds.isolatePayment(event)) continue
                    return delayed
                }
                val shift = event.optString("sessionId")
                val awaitsEmpties = event.optString("type") == "bottle_transfer" && shift in empties
                if (movesEmpties(event)) empties.add(shift)
                when (holds.next(event)) {
                    InvoiceHolds.Action.STOP -> return delayed
                    InvoiceHolds.Action.WAIT -> {
                        if (it.isNull(7)) waitForLink(s,id)
                        continue
                    }
                    InvoiceHolds.Action.READY -> Unit
                }
                val review = status == "Failed" || status == "Conflict"
                if (review && legacySpecial(body) && it.getString(7) != "damaged") continue
                val linked = it.getInt(8) != 0 || awaitsEmpties || holds.prerequisites(event).any { key -> awaiting(s,key) }
                val deferred = status == "Pending" && (it.getLong(6)>now ||
                    (it.getLong(2)>now && it.getLong(5)<=now) || (recovery && it.getInt(4)==0))
                if (!review && !linked && !deferred) return Head(id,body,it.getInt(3),true)
                if (linked && it.isNull(7)) waitForLink(s,id)
                if (deferred && !linked) delayed = waiting
                if (event.optString("type") !in setOf("sale","payment","return","customer","visit","order","bottle_transfer"))
                    return delayed
                holds.hold(event)
            }
        }
        return delayed
    }

    fun claim(s: Session, recovery: Boolean = false): Claim? = transaction {
        val row = head(s,recovery)?.takeIf { it.ready } ?: return@transaction null
        val now = nowMs()
        db.execSQL("""UPDATE outbox SET status='Syncing',tries=tries+1,next_run=?,last_attempt=?,
            issue=NULL,error=NULL,server_retry=NULL WHERE id=? AND user=? AND device=?""",
            arrayOf<Any?>(now+RetryPolicy.lease,now,row.id,s.user,s.device))
        Claim(row.id,row.body,row.tries+1)
    }

    fun finish(s: Session, item: Claim, reference: String?, retry: Boolean, error: String?,
               conflict: Boolean = false, issue: String? = null, serverRetryAt: Long? = null,
               requireReviewBackup: Boolean = false): Boolean = transaction {
        val now = nowMs()
        val success = error == null && !retry && !conflict && validReference(reference)
        val status = when { success -> "Synced"; retry || error == null -> "Pending"; conflict -> "Conflict"; else -> "Failed" }
        val problem = issue ?: when (status) {
            "Pending" -> "temporary"
            "Failed" -> "validation"
            "Conflict" -> "review"
            else -> null
        }
        val nextRun = if (status == "Pending") maxOf(serverRetryAt ?: 0,now+RetryPolicy.delay(item.attempt)) else 0L
        val message = if (success) null else error ?: "Receipt not confirmed. Retrying the original transaction automatically."
        db.execSQL("""UPDATE outbox SET status=?,reference=?,error=?,next_run=?,issue=?,server_retry=?,
            backed_up=CASE WHEN ?=1 THEN 0 ELSE backed_up END
            WHERE id=? AND user=? AND device=? AND tries=? AND status='Syncing' AND next_run>? AND next_run<=?""",
            arrayOf<Any?>(status,reference.takeIf { success },message,nextRun,problem,serverRetryAt,if (requireReviewBackup) 1 else 0,
                item.id,s.user,s.device,item.attempt,now,now+RetryPolicy.lease))
        // Same connection, inside the write transaction. Losing a lease must
        // never update last_sync, even when the response was a valid receipt.
        val changed = db.rawQuery("SELECT changes()",emptyArray<String>()).use { it.moveToFirst() && it.getInt(0)==1 }
        if (changed && success) db.execSQL("UPDATE ledger SET last_sync=? WHERE user=? AND device=?",
            arrayOf<Any?>(now,s.user,s.device))
        changed
    }

    fun pending(s: Session, recovery: Boolean = false): Boolean = transaction { head(s,recovery) != null }

    override fun close() = synchronized(mutex) { db.close() }
}
