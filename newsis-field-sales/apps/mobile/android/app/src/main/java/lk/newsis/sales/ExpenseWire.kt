package lk.newsis.sales

import android.util.JsonReader
import android.util.JsonToken
import java.io.StringReader
import org.json.JSONArray
import org.json.JSONObject

/** Validate native responses before removing a receipt from the encrypted journal. */
internal object ExpenseWire {
    const val maxJournal = 12_000_000
    private const val maxCents = 999_999_999_999_999L
    // Match the WebView's RFC UUID validator, including its nil/max forms.
    private val idPattern = Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff")
    fun decode(bytes: ByteArray): String = try {
        Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString()
    } catch (_: java.nio.charset.CharacterCodingException) { throw UnconfirmedReceipt() }
    private val datePattern = Regex("\\d{4}-\\d{2}-\\d{2}")
    private val errorKeys = setOf("error", "exception", "exc", "exc_type")

    // JSONObject by itself accepts duplicate keys, unquoted values and trailing
    // bytes. Use the strict streaming parser for an entire bounded response.
    fun response(text: String): JSONObject = try {
        JsonReader(StringReader(text)).use { reader ->
            val top = value(reader, 0) as? JSONObject ?: throw UnconfirmedReceipt()
            if (reader.peek() != JsonToken.END_DOCUMENT || errorKeys.any(top::has))
                throw UnconfirmedReceipt()
            val message = top.optJSONObject("message") ?: throw UnconfirmedReceipt()
            if (errorKeys.any(message::has)) throw UnconfirmedReceipt()
            message
        }
    } catch (_: Exception) { throw UnconfirmedReceipt() }

    private fun value(reader: JsonReader, depth: Int): Any {
        require(depth <= 12)
        return when (reader.peek()) {
            JsonToken.BEGIN_OBJECT -> JSONObject().also { result ->
                reader.beginObject()
                while (reader.hasNext()) {
                    val name = reader.nextName()
                    require(!result.has(name))
                    result.put(name, value(reader, depth + 1))
                }
                reader.endObject()
            }
            JsonToken.BEGIN_ARRAY -> JSONArray().also { result ->
                reader.beginArray()
                while (reader.hasNext()) result.put(value(reader, depth + 1))
                reader.endArray()
            }
            JsonToken.STRING -> reader.nextString()
            JsonToken.NUMBER -> reader.nextString().let { raw ->
                raw.toLongOrNull() ?: raw.toDouble().also { require(it.isFinite()) }
            }
            JsonToken.BOOLEAN -> reader.nextBoolean()
            JsonToken.NULL -> { reader.nextNull(); JSONObject.NULL }
            else -> throw UnconfirmedReceipt()
        }
    }

    private fun JSONObject.string(key: String): String = get(key) as? String ?: throw UnconfirmedReceipt()
    private fun JSONObject.bool(key: String): Boolean = get(key) as? Boolean ?: throw UnconfirmedReceipt()
    internal fun JSONObject.integer(key: String, min: Long, max: Long): Long {
        val n = get(key)
        require(n is Int || n is Long)
        return (n as Number).toLong().also { require(it in min..max) }
    }
    private fun JSONObject.uuid(key: String): String = string(key).also { require(idPattern.matches(it)) }
    private fun JSONObject.date() = string("date").also { require(datePattern.matches(it)) }

    fun entry(entry: JSONObject): JSONObject = entry.also {
        require(it.keys().asSequence().all { key -> key in setOf("id", "mutationId", "revision", "category", "date", "amount", "description", "receipt") })
        it.uuid("id"); it.uuid("mutationId"); it.integer("revision", 0, 999_999)
        require(it.string("category").isNotBlank()); it.date(); it.integer("amount", 1, maxCents)
        require(it.string("description").length in 1..1000)
        if (it.has("receipt")) require(it.string("receipt").let { r -> r.startsWith("data:image/jpeg;base64,") && r.length < 2_800_000 })
    }

    private fun expense(row: JSONObject, user: String): JSONObject = row.also {
        it.uuid("id"); require(it.string("agent") == user)
        it.string("salesperson"); it.string("category"); it.string("categoryLabel")
        it.date(); it.integer("amount", 1, maxCents); it.string("description")
        require(it.string("status") in setOf("Pending", "Approved", "Rejected"))
        it.integer("revision", 1, 9_007_199_254_740_991L); it.bool("hasReceipt"); it.string("reason")
    }

    fun snapshot(data: JSONObject, user: String): JSONObject = data.also {
        it.bool("enabled")
        if (it.has("newEntriesAllowed")) it.bool("newEntriesAllowed") else it.put("newEntriesAllowed", false)
        val cats = it.getJSONArray("categories")
        val ids = mutableSetOf<String>()
        for (i in 0 until cats.length()) {
            val cat = cats.getJSONObject(i)
            require(ids.add(cat.string("id")))
            cat.string("label")
            for (field in listOf("enabled", "approvalRequired", "receiptRequired", "editPending", "resubmitRejected")) cat.bool(field)
            for (field in listOf("limit", "autoApprove")) {
                require(cat.has(field))
                if (!cat.isNull(field)) cat.integer(field, 1, maxCents)
            }
        }
        val rows = it.getJSONArray("expenses")
        require(rows.length() <= 10_000)
        val expenses = mutableSetOf<String>()
        for (i in 0 until rows.length()) require(expenses.add(expense(rows.getJSONObject(i), user).string("id")))
    }

    fun acknowledgement(data: JSONObject, original: JSONObject, user: String): JSONObject {
        require(data.uuid("mutationId") == original.uuid("mutationId"))
        val row = expense(data.getJSONObject("expense"), user)
        require(row.uuid("id") == original.uuid("id") &&
            row.integer("revision", 1, Long.MAX_VALUE) > original.integer("revision", 0, 999_999))
        return row
    }

    fun empty() = JSONObject().put("snapshot", JSONObject.NULL).put("queue", JSONArray())
        .put("serverPauseUntil", 0L).put("nextSnapshotAt", 0L)

    fun journal(raw: String, user: String): JSONObject {
        if (raw.isEmpty()) return empty()
        require(raw.length <= maxJournal)
        val doc = JSONObject(raw)
        if (!doc.isNull("snapshot")) snapshot(doc.getJSONObject("snapshot"), user)
        if (!doc.has("serverPauseUntil")) doc.put("serverPauseUntil", 0L)
        if (!doc.has("nextSnapshotAt")) doc.put("nextSnapshotAt", 0L)
        doc.integer("serverPauseUntil", 0, Long.MAX_VALUE)
        doc.integer("nextSnapshotAt", 0, Long.MAX_VALUE)
        val queue = doc.getJSONArray("queue")
        val ids = mutableSetOf<String>()
        val mutations = mutableSetOf<String>()
        for (i in 0 until queue.length()) {
            val row = queue.getJSONObject(i)
            val item = entry(row.getJSONObject("entry"))
            require(ids.add(item.uuid("id")) && mutations.add(item.uuid("mutationId")))
            row.integer("attempts", 0, Int.MAX_VALUE.toLong())
            row.integer("retryAt", 0, Long.MAX_VALUE)
            row.bool("review")
            if (row.has("paused")) row.bool("paused") else row.put("paused", false)
        }
        return doc
    }
}
