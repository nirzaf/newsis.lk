package lk.newsis.sales

import android.content.Context
import androidx.work.*
import java.io.IOException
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

        fun drain(db: Ledger, manual: Boolean = false, api: Delivery = SalesApi, stopped: () -> Boolean = { false }): Boolean {
            val session = db.session()
            // Recheck the registration on reconnect even if this device has no changes to push.
            if (!db.pending(session) || manual) {
                try { api.confirmDevice(session) }
                catch (e: FieldError) {
                    db.logout(session.sid)
                    throw e
                } catch (e: ApiFailure) {
                    if (e.denied) db.logout(session.sid)
                    throw e
                }
            }
            if (manual) db.retry(session)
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
                        e.code == 409 -> "ERPNext conflict. Review the original record with your manager before retrying."
                        else -> "ERP review required (HTTP ${e.code})."
                    }, conflict = e.code == 409)
                    if (e.denied) {
                        db.logout(session.sid)
                        throw FieldError("Sign in online and confirm device approval.", "AUTH_REQUIRED")
                    }
                    return retry
                } catch (_: IOException) {
                    db.finish(session,claim,null,true,"Connection interrupted. Retry scheduled.")
                    return true
                } catch (_: org.json.JSONException) {
                    db.finish(session,claim,null,false,"Invalid server receipt. Review before retrying.")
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
