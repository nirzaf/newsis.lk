package lk.newsis.sales

import android.content.Context
import androidx.work.*
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONArray
import org.json.JSONObject

internal fun interface ExpenseDelivery {
    fun call(session: Session, method: String, args: JSONObject): JSONObject
}

/** Same expense drain for the visible app and WorkManager. Sales use OutboxWorker only. */
internal object ExpenseSync {
    private val running = AtomicBoolean()
    private const val batch = 3
    data class Result(val retry: Boolean = false, val progress: Int = 0, val error: String = "")

    private fun rows(journal: JSONObject): List<JSONObject> {
        val queue = journal.getJSONArray("queue")
        return (0 until queue.length()).map(queue::getJSONObject)
    }
    private fun pending(row: JSONObject) = !row.getBoolean("review") && !row.getBoolean("paused")
    private fun ready(row: JSONObject, now: Long) = pending(row) && row.getLong("retryAt") <= now
    private fun denied(journal: JSONObject) {
        // Explicit revoked/unauthorized access is not just offline: prevent
        // new local forms and corrections until the server permits them again.
        // Preserve all history, immutable originals and independent sales auth.
        journal.optJSONObject("snapshot")?.put("enabled", false)?.put("newEntriesAllowed", false)
    }
    private fun matching(journal: JSONObject, original: JSONObject) = rows(journal).firstOrNull {
        it.getJSONObject("entry").getString("mutationId") == original.getString("mutationId")
    }

    // No credentials in WorkManager input/output. All calls use the current
    // encrypted session, then revalidate it before committing any response.
    fun drain(db: Ledger, session: Session, foreground: Boolean = false, manual: Boolean = false,
              api: ExpenseDelivery = ExpenseDelivery(SalesApi::expense),
              now: () -> Long = System::currentTimeMillis, stopped: () -> Boolean = { false }): Result {
        if (!running.compareAndSet(false, true)) return Result(retry = true)
        try {
            fun read() = ExpenseWire.journal(db.expenseLoad(session).getString("body"), session.user)
            fun update(change: (JSONObject) -> Unit) = db.expenseUpdate(session, change)
            fun call(method: String, args: JSONObject = JSONObject()): JSONObject {
                // Check ownership immediately before HTTP, and after in update/read.
                // Logout/rotation during HTTP leaves the exact original for replay.
                db.expenseCheckOwner(session)
                return api.call(session, method, args)
            }
            var journal = read()
            val queue = rows(journal)
            if (stopped() || (!foreground && queue.none { !it.getBoolean("review") })) return Result()
            if (journal.getLong("serverPauseUntil") > now())
                return Result(retry = queue.any(::pending), error = "Expense delivery delayed. Original records will retry.")

            var error = ""
            // Fetch history and policies on the foreground cadence, or when a
            // paused original needs confirmation that entry has reopened.
            val refresh = (foreground && (manual || journal.getLong("nextSnapshotAt") <= now())) ||
                (queue.any { it.getBoolean("paused") || pending(it) && journal.optJSONObject("snapshot")?.optBoolean("enabled") == false } &&
                    journal.getLong("nextSnapshotAt") <= now())
            if (refresh) {
                val next = now() + 60_000
                val snapshot = try {
                    ExpenseWire.snapshot(call("expense_snapshot"), session.user)
                } catch (failure: Exception) {
                    if (failure is FieldError) throw failure
                    val http = failure as? ApiFailure
                    update { j ->
                        j.put("nextSnapshotAt", next)
                        if (http?.denied == true) denied(j)
                        if (http?.limited == true || http?.denied == true) j.put("serverPauseUntil", maxOf(j.getLong("serverPauseUntil"),
                            http?.serverRetryAt ?: next))
                    }
                    error = "Expense refresh unavailable. Saved work is preserved."
                    if (http?.denied == true || http?.limited == true)
                        return Result(retry = http?.limited == true && queue.any(::pending), error = error)
                    null
                }
                if (snapshot != null) {
                    try {
                        update { j ->
                            j.put("snapshot", snapshot)
                            j.put("nextSnapshotAt", if (!snapshot.getBoolean("enabled") && rows(j).isEmpty())
                                now() + 900_000 else next)
                            if (snapshot.getBoolean("enabled") && snapshot.getBoolean("newEntriesAllowed")) {
                                rows(j).filter { it.getBoolean("paused") }.forEach { it.put("paused", false).put("retryAt", 0L) }
                            }
                        }
                    } catch (failure: FieldError) {
                        if (failure.code != "EXPENSE_FULL") throw failure
                        // A large history response must not starve existing
                        // uploads or evict receipt evidence. Keep old history.
                        update { it.put("nextSnapshotAt", next) }
                        error = "Expense history is too large to refresh. Saved uploads are preserved."
                    }
                }
            }

            var progress = 0
            repeat(batch) {
                if (stopped()) return Result(retry = true, progress = progress, error = error)
                journal = read()
                if (journal.getLong("serverPauseUntil") > now()) return Result(retry = true, progress = progress, error = error)
                val row = rows(journal).firstOrNull { ready(it, now()) }
                    ?: return Result(retry = rows(journal).any(::pending), progress = progress, error = error)
                val original = JSONObject(row.getJSONObject("entry").toString())
                val acknowledged = try {
                    ExpenseWire.acknowledgement(call("expense_submit", JSONObject().put("entry", original)), original, session.user)
                } catch (failure: Exception) {
                    if (failure is FieldError) throw failure
                    val http = failure as? ApiFailure
                    val held = http?.code == 423 && original.getLong("revision") == 0L
                    val review = !held && http != null && !http.denied && !http.limited &&
                        http.code in setOf(400, 409, 413, 417, 422)
                    // Preserve attempt identity, evidence, and Retry-After. A
                    // rejected acknowledgement is not proof a write failed.
                    update { j ->
                        if (http?.denied == true) {
                            denied(j)
                            j.put("nextSnapshotAt", 0L)
                        }
                        matching(j, original)?.let { current ->
                            if (held) {
                                current.put("paused", true).put("review", false).put("retryAt", 0L)
                                j.optJSONObject("snapshot")?.put("newEntriesAllowed", false)
                            } else {
                                val attempt = (current.getLong("attempts") + 1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
                                val delay = RetryPolicy.delay(attempt).coerceAtMost(RetryPolicy.maxDelay)
                                val at = maxOf(now() + delay, http?.serverRetryAt ?: 0L)
                                current.put("attempts", attempt).put("review", review).put("retryAt", at).put("paused", false)
                                if (http?.limited == true || http?.denied == true) j.put("serverPauseUntil", maxOf(j.getLong("serverPauseUntil"), at))
                            }
                        }
                    }
                    error = when {
                        held -> "New expense entry is paused. Original saved work will resume after authorised reopening."
                        review -> "An expense needs review. Open it to check the current policy."
                        http?.denied == true -> "Expense access needs attention. Saved records are preserved."
                        else -> "Expense delivery delayed. Original records will retry."
                    }
                    if (http?.denied == true || http?.limited == true)
                        return Result(retry = http?.limited == true, progress = progress, error = error)
                    return@repeat
                }

                // Never classify a local persistence failure as an ERP rejection.
                // Ack removal and the accepted record are one encrypted commit;
                // if the process dies before commit the same UUID replays.
                update { j ->
                    if (matching(j, original) == null) return@update
                    val snapshot = j.optJSONObject("snapshot")
                    if (snapshot != null) {
                        val old = snapshot.getJSONArray("expenses")
                        val next = JSONArray()
                        val id = acknowledged.getString("id")
                        val existing = (0 until old.length()).map(old::getJSONObject)
                            .firstOrNull { it.getString("id") == id }
                        next.put(if (existing != null && existing.getLong("revision") > acknowledged.getLong("revision"))
                            existing else acknowledged)
                        for (i in 0 until old.length()) if (old.getJSONObject(i).getString("id") != id) next.put(old.getJSONObject(i))
                        snapshot.put("expenses", next)
                    } else {
                        // Must retain a confirmed record even if the last
                        // policy refresh failed. Entry is disabled until a
                        // fresh authoritative snapshot permits it.
                        j.put("snapshot", JSONObject().put("enabled", false).put("newEntriesAllowed", false)
                            .put("categories", JSONArray()).put("expenses", JSONArray().put(acknowledged)))
                    }
                    val remaining = JSONArray()
                    rows(j).filter { it.getJSONObject("entry").getString("mutationId") != original.getString("mutationId") }
                        .forEach { remaining.put(it) }
                    j.put("queue", remaining)
                }
                progress++
            }
            return Result(retry = rows(read()).any(::pending), progress = progress, error = error)
        } finally { running.set(false) }
    }
}

internal class ExpenseWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    companion object {
        internal val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build()

        private inline fun schedule(action: () -> Unit): Boolean = try { action(); true }
        catch (_: RuntimeException) {
            // Scheduling is best effort, not part of the durable commit.
            android.util.Log.w("FieldSales", "Expense scheduling unavailable. Will retry on next launch.")
            false
        }

        fun restore(context: Context) {
            schedule {
                val periodic = PeriodicWorkRequestBuilder<ExpenseWorker>(15, TimeUnit.MINUTES)
                    .setConstraints(constraints).build()
                WorkManager.getInstance(context).enqueueUniquePeriodicWork("expense-recovery", ExistingPeriodicWorkPolicy.KEEP, periodic)
            }
            request(context)
        }

        fun request(context: Context, continuation: Boolean = false): Boolean = schedule {
            val work = OneTimeWorkRequestBuilder<ExpenseWorker>().setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build()
            val policy = if (continuation) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.KEEP
            WorkManager.getInstance(context).enqueueUniqueWork("expense-push", policy, work)
        }
    }

    override fun doWork(): Result = try {
        val result = Ledger(applicationContext).use { db -> ExpenseSync.drain(db, db.session(), stopped = { isStopped }) }
        when {
            !result.retry -> Result.success()
            result.progress >= 3 && !isStopped && request(applicationContext, continuation = true) -> Result.success()
            else -> Result.retry()
        }
    } catch (_: FieldError) {
        // No valid signed-in owner. Keep the encrypted journal for that owner.
        Result.success()
    } catch (_: Exception) { Result.retry() }
}
