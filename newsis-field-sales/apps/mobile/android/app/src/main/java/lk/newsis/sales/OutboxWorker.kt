package lk.newsis.sales

import android.content.Context
import androidx.work.*
import java.io.IOException
import org.json.JSONObject
import java.util.concurrent.TimeUnit

internal class OutboxWorker(context: Context, params: WorkerParameters) : Worker(context,params) {
    companion object {
        private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun restore(context: Context) {
            val periodic = PeriodicWorkRequestBuilder<OutboxWorker>(15,TimeUnit.MINUTES).setConstraints(network).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("route-recovery", ExistingPeriodicWorkPolicy.KEEP, periodic)
            request(context)
        }

        fun request(context: Context) {
            val work = OneTimeWorkRequestBuilder<OutboxWorker>().setConstraints(network)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build()
            WorkManager.getInstance(context).enqueueUniqueWork("route-push", ExistingWorkPolicy.KEEP, work)
        }

        private fun invoiceRejection(body: String, error: ApiFailure) =
            !error.denied && error.code >= 400 && error.code !in listOf(408,429) &&
                JSONObject(body).optString("type") == "sale"

        fun drain(db: Ledger, manual: Boolean = false, api: Delivery = SalesApi, stopped: () -> Boolean = { false }): Boolean {
            val session = db.session()
            val approved = mutableSetOf<String>()
            val blockedBackups = mutableSetOf<String>()
            try {
                val access = api.registration(session)
                val reviews = access.optJSONArray("approvedIds")
                if (reviews != null) for (i in 0 until reviews.length()) approved.add(reviews.getString(i))
                for ((id, conflict) in db.unprotected(session)) {
                    if (stopped()) return true
                    if (!conflict && !access.optBoolean("recovery")) continue
                    val body = db.pendingBody(session,id)
                    try {
                        if (api.backup(session, body, conflict)) db.backedUp(session,id)
                    } catch (e: ApiFailure) {
                        if (e.retryable || !invoiceRejection(body,e)) throw e
                        blockedBackups.add(id)
                    }
                }
                if (access.optBoolean("readOnly")) return false
                if (access.optString("status") == "Active") {
                    access.optJSONObject("bankDirectory")?.let { db.cacheBanks(session, it) }
                }
            } catch (e: FieldError) {
                db.logout(session.sid)
                throw e
            } catch (e: ApiFailure) {
                if (e.denied) db.logout(session.sid)
                throw e
            }
            if (manual || approved.isNotEmpty() || blockedBackups.isNotEmpty())
                db.retry(session, approved, manual, blockedBackups)
            repeat(24) {
                if (stopped()) return true
                val claim = db.claim(session) ?: return db.pending(session)
                try {
                    val reference = api.push(session,claim.body)
                    db.finish(session,claim,reference,false,null)
                } catch (e: ApiFailure) {
                    val retry = e.retryable || e.denied
                    db.finish(session,claim,null,retry,when {
                        e.denied -> "Sign in online and confirm device access."
                        retry -> "Server unavailable. Retry scheduled."
                        e.code == 409 -> e.detail ?: ConflictMessage.http("push", "")
                        else -> "ERP review required (HTTP ${e.code})."
                    }, conflict = e.code == 409)
                    if (e.denied) {
                        db.logout(session.sid)
                        throw FieldError("Sign in online and confirm device approval.", "AUTH_REQUIRED")
                    }
                    if (invoiceRejection(claim.body,e) || (!retry && legacySpecial(claim.body))) return@repeat
                    return retry
                } catch (_: IOException) {
                    db.finish(session,claim,null,true,"Connection interrupted. Retry scheduled.")
                    return true
                } catch (_: org.json.JSONException) {
                    db.finish(session,claim,null,false,"Invalid server receipt. Review before retrying.")
                    if (JSONObject(claim.body).optString("type") == "sale") return@repeat
                    return false
                }
            }
            return db.pending(session)
        }
    }

    override fun doWork(): Result = try {
        val more = Ledger(applicationContext).use { drain(it) { isStopped } }
        if (more) Result.retry() else Result.success()
    } catch (_: FieldError) {
        // Sign-in or approval is needed. Data remains in the encrypted outbox.
        Result.success()
    } catch (_: Exception) { Result.retry() }
}
