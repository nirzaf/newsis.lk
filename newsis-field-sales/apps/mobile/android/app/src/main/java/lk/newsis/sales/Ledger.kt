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
                        1 -> Unit
                        else -> throw FieldError("A newer version of NEWSIS Sales is required.")
                    }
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

    fun recordDownload(s: Session) = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.", "AUTH_REQUIRED")
        db.execSQL("UPDATE ledger SET last_sync=? WHERE user=? AND device=?",
            arrayOf<Any>(System.currentTimeMillis(),s.user,s.device))
    }

    fun load(): JSONObject = transaction {
        val s = session()
        val args = arrayOf(s.user,s.device)
        val snapshot = JSONObject()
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
        for (i in 0 until products.length()) require(products.getJSONObject(i).getDouble("stock") >= 0)
        db.rawQuery("SELECT version FROM ledger WHERE user=? AND device=?", arrayOf(s.user,s.device)).use {
            if (!it.moveToFirst() || it.getLong(0) != version) throw FieldError("Sales changed. Refresh before trying again.")
        }
        val sales = mutableListOf<JSONObject>()
        for (i in 0 until events.length()) {
            val row = events.getJSONObject(i)
            val id = row.getString("id")
            val body = row.getString("payload")
            val event = JSONObject(body)
            require(id.isNotBlank() && event.getString("id") == id && event.getString("deviceId") == s.device)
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
    private fun lineTotal(product: JSONObject, line: JSONObject, qty: Long, customer: String): Long {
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
            return 0
        }
        val cap = product.units("maxDiscountBps", 10000, 0)
        require(rate <= cap && fixed * 10000 <= price * cap && (fixed == 0L || rate == 0L))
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
        val available = products.mapValues { it.value.units("stock") }.toMutableMap()
        val invoices = objects(after.getJSONArray("invoices"))
        for (event in sales) {
            require(before.getString("sessionId") == event.getString("sessionId") && !before.isNull("sessionId"))
            val sale = event.getJSONObject("payload")
            val invoice = invoices.single { it.getString("id") == event.getString("id") }
            require(invoice.getString("reference") == sale.getString("reference"))
            require(invoice.getString("customerId") == sale.getString("customerId"))
            require(invoice.getJSONArray("lines").toString() == sale.getJSONArray("lines").toString())
            val lines = objects(sale.getJSONArray("lines"))
            require(lines.size in 1..200)
            val seen = mutableSetOf<Pair<String, Boolean>>()
            var total = 0L
            for (line in lines) {
                val sku = line.getString("sku")
                require(seen.add(sku to line.flag("freeIssue")))
                val qty = line.units("qty", 100000)
                val old = available.getValue(sku)
                if (qty !in 1..old) throw FieldError("Insufficient vehicle stock or invalid quantity.")
                // Paid and free issues consume the same physical allocation.
                available[sku] = old - qty
                total += lineTotal(products.getValue(sku), line, qty, sale.getString("customerId"))
            }
            val cash = sale.units("cash")
            require(cash <= total && invoice.units("paid") == cash)
            require(total == sale.units("total") && total == invoice.units("total"))
        }
        require(available == catalogue(after).mapValues { it.value.units("stock") })
    }

    data class Claim(val id: String, val body: String, val attempt: Int)

    fun retry(s: Session) = transaction {
        db.execSQL("UPDATE outbox SET next_run=0,status='Pending',error=NULL WHERE user=? AND device=? AND status IN ('Pending','Failed','Conflict')",
            arrayOf(s.user,s.device))
    }

    fun claim(s: Session): Claim? = transaction {
        if (session().sid != s.sid) throw FieldError("Session changed.")
        val now = System.currentTimeMillis()
        // FIFO enforces check-in, sale, payment and checkout ordering. A failed head needs human review.
        db.rawQuery("""SELECT id,status,next_run,tries FROM outbox
            WHERE user=? AND device=? AND status!='Synced' ORDER BY rowid LIMIT 1""",
            arrayOf(s.user,s.device)).use {
            if (!it.moveToFirst() || it.getString(1) in setOf("Failed", "Conflict") || it.getLong(2) > now) return@transaction null
            val id = it.getString(0)
            val body = text("SELECT substr(body,?,100000) FROM outbox WHERE id=?", arrayOf(id))
            db.execSQL("UPDATE outbox SET status='Syncing',tries=tries+1,next_run=? WHERE id=?",arrayOf<Any?>(now+120000,id))
            Claim(id,body,it.getInt(3)+1)
        }
    }

    fun finish(s: Session, item: Claim, reference: String?, retry: Boolean, error: String?, conflict: Boolean = false) = transaction {
        val delay = (15000L shl item.attempt.coerceAtMost(8)) + kotlin.random.Random.nextLong(10000)
        val status = when { error == null -> "Synced"; retry -> "Pending"; conflict -> "Conflict"; else -> "Failed" }
        db.execSQL("UPDATE outbox SET status=?,reference=?,error=?,next_run=? WHERE id=? AND tries=? AND status='Syncing'",
            arrayOf<Any?>(status,reference,error,System.currentTimeMillis()+delay,item.id,item.attempt))
        if (error==null) db.execSQL("UPDATE ledger SET last_sync=? WHERE user=? AND device=?",
            arrayOf<Any?>(System.currentTimeMillis(),s.user,s.device))
    }

    fun pending(s: Session): Boolean = synchronized(mutex) {
        db.rawQuery("SELECT status FROM outbox WHERE user=? AND device=? AND status!='Synced' ORDER BY rowid LIMIT 1",
            arrayOf(s.user,s.device)).use { it.moveToFirst() && it.getString(0) !in setOf("Failed", "Conflict") }
    }

    override fun close() = synchronized(mutex) { db.close() }
}
