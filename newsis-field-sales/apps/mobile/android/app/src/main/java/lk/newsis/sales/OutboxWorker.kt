package lk.newsis.sales

import android.content.Context
import androidx.work.*
import java.io.IOException
import org.json.JSONObject
import java.util.concurrent.TimeUnit

internal class OutboxWorker(context: Context, params: WorkerParameters) : Worker(context,params) {
    companion object {
        private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        private inline fun schedule(action: () -> Unit): Boolean = try {
            action()
            true
        } catch (_: RuntimeException) {
            // Scheduler failure cannot undo a durable commit. Manual/foreground
            // sync and the next launch can retry registration without a new UUID.
            android.util.Log.w("FieldSales","Background sync scheduling unavailable. Retry on foreground sync.")
            false
        }

        fun restore(context: Context) {
            schedule {
                val periodic = PeriodicWorkRequestBuilder<OutboxWorker>(15,TimeUnit.MINUTES).setConstraints(network).build()
                WorkManager.getInstance(context).enqueueUniquePeriodicWork("route-recovery", ExistingPeriodicWorkPolicy.KEEP, periodic)
            }
            request(context)
        }

        fun request(context: Context, continuation: Boolean = false): Boolean = schedule {
            val work = OneTimeWorkRequestBuilder<OutboxWorker>().setConstraints(network)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build()
            val policy = if (continuation) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.KEEP
            WorkManager.getInstance(context).enqueueUniqueWork("route-push", policy, work)
        }

        // Native foreground calls and WorkManager run in this process. Serialize
        // registration, backup and delivery, but never hold the DB lock over I/O.
        private val running = java.util.concurrent.atomic.AtomicBoolean()

        fun drain(db: Ledger, manual: Boolean = false, api: Delivery = SalesApi,
                  onProgress: () -> Unit = {}, stopped: () -> Boolean = { false }): Boolean {
            if (!running.compareAndSet(false,true)) return true
            try {
                val session = db.session()
                if (stopped() || db.paused(session,manual)) return true
                try {
                    val access = registration(db,session,api)
                    val approved = mutableSetOf<String>()
                    val reviews = access.optJSONArray("approvedIds")
                    if (reviews != null) for (i in 0 until reviews.length()) approved.add(reviews.getString(i))
                    val readOnly = access.optBoolean("readOnly")
                    val recovery = access.optBoolean("recovery")
                    db.retry(session,if (readOnly) emptySet() else approved,manual && !readOnly)
                    var consecutiveFailures = 0
                    for ((id, conflict) in db.unprotected(session,recovery)) {
                        if (stopped()) return true
                        val body = db.backupBody(session,id) ?: continue
                        val state = try {
                            val result = api.checkpoint(session,body,conflict)
                            if (result !in setOf("Saved","Recorded","Pending","Rejected","Approved"))
                                throw UnconfirmedReceipt()
                            result
                        } catch (e: ApiFailure) {
                            db.backupFailed(session,id,e.retryable || e.denied,e.serverRetryAt,e.denied)
                            if (e.denied) throw e
                            if (e.limited) {
                                db.pause(session,true,e.serverRetryAt)
                                return true
                            }
                            if (e.retryable && ++consecutiveFailures >= 3) break
                            continue
                        } catch (_: org.json.JSONException) {
                            db.backupFailed(session,id,true)
                            if (++consecutiveFailures >= 3) break
                            continue
                        } catch (_: IOException) {
                            db.backupFailed(session,id,true)
                            if (++consecutiveFailures >= 3) break
                            continue
                        }
                        db.backedUp(session,id,state)
                        onProgress()
                        consecutiveFailures = 0
                    }
                    // A held shift can stop posting before the next eligible
                    // checkpoint batch. Protect the unsent tail independently.
                    val moreBackups = db.unprotected(session,recovery).isNotEmpty()
                    if (readOnly) return moreBackups
                    consecutiveFailures = 0
                    repeat(24) {
                        if (stopped()) return true
                        val claim = db.claim(session,recovery) ?: return moreBackups || db.pending(session,recovery)
                        val reference = try {
                            api.push(session,claim.body).also { if (!validReference(it)) throw UnconfirmedReceipt() }
                        } catch (e: ApiFailure) {
                            val issue = when {
                                e.denied -> "auth"
                                e.retryable -> "temporary"
                                e.rejected -> "rejected"
                                e.code == 409 -> "review"
                                else -> "validation"
                            }
                            val message = when {
                                e.denied -> "Sign in again to resume synchronisation."
                                e.retryable -> "Saved on this device. Retrying automatically."
                                e.code == 409 -> e.detail ?: ConflictMessage.http("push", "")
                                else -> "Request rejected. Ask your supervisor to check the original. Do not re-enter it."
                            }
                            db.finish(session,claim,null,e.retryable || e.denied,message,conflict=e.code==409,
                                issue=issue,serverRetryAt=e.serverRetryAt,requireReviewBackup=e.code==409 && !e.reviewed)
                            if (e.denied) throw e
                            if (e.limited) {
                                db.pause(session,true,e.serverRetryAt)
                                return true
                            }
                            if (e.retryable && ++consecutiveFailures >= 3) return true
                            return@repeat
                        } catch (_: org.json.JSONException) {
                            db.finish(session,claim,null,true,unconfirmed)
                            if (++consecutiveFailures >= 3) return true
                            return@repeat
                        } catch (_: IOException) {
                            db.finish(session,claim,null,true,unconfirmed)
                            if (++consecutiveFailures >= 3) return true
                            return@repeat
                        }
                        // Never convert a failure of local acknowledgement persistence
                        // into a remote rejection. The leased UUID can be replayed.
                        if (!db.finish(session,claim,reference,false,null)) return true
                        onProgress()
                        consecutiveFailures = 0
                    }
                    return moreBackups || db.pending(session,recovery)
                } catch (e: FieldError) {
                    if (e.code == "AUTH_REQUIRED") db.logout(session.sid)
                    throw e
                } catch (e: ApiFailure) {
                    if (e.denied) db.logout(session.sid)
                    throw e
                }
            } finally { running.set(false) }
        }

        private const val unconfirmed = "Receipt not confirmed. Retrying the original automatically. Do not re-enter it."

        fun registration(db: Ledger, session: Session, api: Delivery = SalesApi): JSONObject {
            val access = try {
                api.registration(session)
            } catch (e: ApiFailure) {
                if (e.denied) db.logout(session.sid)
                else if (e.retryable) db.pause(session,e.limited,e.serverRetryAt)
                throw e
            } catch (e: FieldError) {
                if (e.code == "AUTH_REQUIRED") db.logout(session.sid)
                throw e
            } catch (_: org.json.JSONException) {
                db.pause(session,false)
                throw UnconfirmedReceipt()
            } catch (e: IOException) {
                db.pause(session,false)
                throw e
            }
            db.registered(session)
            if (access.optString("status") == "Active")
                access.optJSONObject("bankDirectory")?.let { db.cacheBanks(session,it) }
            return access
        }
    }

    override fun doWork(): Result = try {
        var progress = 0
        val more = Ledger(applicationContext).use { drain(it,onProgress = { progress++ }) { isStopped } }
        when {
            !more -> Result.success()
            // Returning retry after every healthy batch applies WorkManager's
            // exponential failure penalty to a large, healthy offline queue.
            progress >= 24 && !isStopped && request(applicationContext,continuation=true) -> Result.success()
            else -> Result.retry()
        }
    } catch (_: FieldError) {
        // Sign-in or approval is needed. Data remains in the encrypted outbox.
        Result.success()
    } catch (_: Exception) { Result.retry() }
}
