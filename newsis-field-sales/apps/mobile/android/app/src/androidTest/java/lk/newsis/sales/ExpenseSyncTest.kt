package lk.newsis.sales

import android.content.ContextWrapper
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** Real encrypted native store, synthetic HTTP only. No ERP/real receipt requests. */
class ExpenseSyncTest {
    private val app = InstrumentationRegistry.getInstrumentation().targetContext
    private val sandbox = object : ContextWrapper(app) {
        private val folder = File(app.cacheDir, "expense-" + UUID.randomUUID()).apply { mkdirs() }
        override fun getNoBackupFilesDir() = folder
    }
    private val owner = Session("expense-rep@example.invalid", "test-device", UUID.randomUUID().toString(),
        UUID.randomUUID().toString(), System.currentTimeMillis() + 600_000, JSONArray())
    private var clock = System.currentTimeMillis()
    private val now: () -> Long = { clock }
    private fun entry(revision: Int = 0) = JSONObject().put("id", UUID.randomUUID().toString())
        .put("mutationId", UUID.randomUUID().toString()).put("revision", revision).put("category", "fuel")
        .put("date", "2026-12-31").put("amount", 15000).put("description", "Synthetic expense")
        .put("receipt", "data:image/jpeg;base64," + "a".repeat(2_100_000))
    private fun queued(entry: JSONObject, paused: Boolean = false) = JSONObject().put("entry", entry)
        .put("attempts", 0).put("retryAt", 0L).put("review", false).put("paused", paused)
    private fun snapshot(open: Boolean = true) = JSONObject().put("enabled", true).put("newEntriesAllowed", open)
        .put("categories", JSONArray()).put("expenses", JSONArray())
    private fun accepted(entry: JSONObject, user: String = owner.user) = JSONObject()
        .put("mutationId", entry.getString("mutationId")).put("expense", JSONObject()
            .put("id", entry.getString("id")).put("agent", user).put("salesperson", "Training")
            .put("category", "fuel").put("categoryLabel", "Fuel").put("date", "2026-12-31")
            .put("amount", 15000).put("description", "Synthetic expense").put("status", "Pending")
            .put("revision", entry.getInt("revision") + 1).put("hasReceipt", true).put("reason", "Review required"))
    private fun stored(db: Ledger, s: Session = owner) = db.expenseLoad(s)
    private fun journal(db: Ledger, s: Session = owner) = ExpenseWire.journal(stored(db, s).getString("body"), s.user)
    private fun queue(db: Ledger) = journal(db).getJSONArray("queue")
    private fun seed(db: Ledger, vararg entries: JSONObject, paused: Boolean = false) {
        db.activate(owner)
        val q = JSONArray()
        entries.forEach { q.put(queued(it, paused)) }
        db.expenseSave(owner, 0, ExpenseWire.empty().put("snapshot", snapshot(!paused)).put("queue", q).toString())
    }

    @Test fun coldReopenAfterLostAcknowledgementReplaysIdenticalMutationAndPreservesSales() {
        val original = entry()
        Ledger(sandbox).use { db ->
            seed(db, original)
            val sales = JSONObject().put("user", owner.user).put("deviceId", owner.device).put("products", JSONArray())
            db.commit(0, sales.toString(), JSONArray())
            val fail = ExpenseDelivery { _, method, args ->
                assertEquals("expense_submit", method)
                assertEquals(original.toString(), args.getJSONObject("entry").toString())
                throw IOException("Simulated response loss after commit")
            }
            assertTrue(ExpenseSync.drain(db, owner, api=fail, now=now).retry)
            assertEquals(original.toString(), queue(db).getJSONObject(0).getJSONObject("entry").toString())
        }
        Ledger(sandbox).use { db ->
            clock = queue(db).getJSONObject(0).getLong("retryAt") + 1
            val replay = ExpenseDelivery { s, _, args ->
                assertEquals(owner.sid, s.sid)
                assertEquals(original.toString(), args.getJSONObject("entry").toString())
                accepted(original)
            }
            val result = ExpenseSync.drain(db, owner, api=replay, now=now)
            assertFalse(result.retry); assertEquals(1, result.progress)
            assertEquals(0, queue(db).length())
            assertEquals(original.getString("id"), journal(db).getJSONObject("snapshot").getJSONArray("expenses").getJSONObject(0).getString("id"))
            assertEquals(1L, db.load().getLong("version")); assertEquals(0, db.load().getJSONArray("queue").length())
            assertFalse(db.load().has("lastSync"))
        }
    }

    @Test fun serverPauseRetainsUnacceptedOriginalWhilePermittedCorrectionDrains() {
        val original = entry()
        val correction = entry(2)
        Ledger(sandbox).use { db ->
            seed(db, original, correction)
            val sent = mutableListOf<String>()
            var open = false
            val api = ExpenseDelivery { _, method, args ->
                if (method == "expense_snapshot") snapshot(open) else {
                    val item = args.getJSONObject("entry")
                    sent.add(item.getString("mutationId"))
                    if (!open && item.getInt("revision") == 0) throw ApiFailure(423)
                    accepted(item)
                }
            }
            val first = ExpenseSync.drain(db, owner, api=api, now=now)
            assertFalse(first.retry); assertEquals(1, first.progress)
            assertEquals(1, queue(db).length())
            assertTrue(queue(db).getJSONObject(0).getBoolean("paused"))
            assertEquals(original.toString(), queue(db).getJSONObject(0).getJSONObject("entry").toString())
            assertFalse(journal(db).getJSONObject("snapshot").getBoolean("newEntriesAllowed"))
            ExpenseSync.drain(db, owner, api=api, now=now)
            assertEquals(2, sent.size) // policy check, not a repeated POST
            open = true
            clock += 61_000
            ExpenseSync.drain(db, owner, api=api, now=now)
            assertEquals(listOf(original.getString("mutationId"), correction.getString("mutationId"), original.getString("mutationId")), sent)
            assertEquals(0, queue(db).length())
        }
    }

    @Test fun rateLimitCannotBeBypassedByManualRefreshOrReopen() {
        val first = entry()
        val second = entry()
        val deadline = clock + 120_000
        var calls = 0
        val limited = ExpenseDelivery { _, _, _ -> calls++; throw ApiFailure(429, serverRetryAt=deadline) }
        Ledger(sandbox).use { db ->
            seed(db, first, second)
            assertTrue(ExpenseSync.drain(db, owner, api=limited, now=now).retry)
            assertEquals(deadline, journal(db).getLong("serverPauseUntil"))
            assertEquals(1, calls)
        }
        Ledger(sandbox).use { db ->
            assertTrue(ExpenseSync.drain(db, owner, foreground=true, manual=true, api=limited, now=now).retry)
            assertEquals(1, calls); assertEquals(2, queue(db).length())
            clock = deadline + 1
            val recover = ExpenseDelivery { _, method, args ->
                if (method == "expense_snapshot") snapshot() else accepted(args.getJSONObject("entry"))
            }
            assertEquals(2, ExpenseSync.drain(db, owner, api=recover, now=now).progress)
            assertEquals(0, queue(db).length())
        }
    }

    @Test fun malformedAcknowledgementAndValidationAreDifferentAndIndependentRowsProgress() {
        val invalid = entry()
        val ambiguous = entry()
        val valid = entry()
        Ledger(sandbox).use { db ->
            seed(db, invalid, ambiguous, valid)
            val api = ExpenseDelivery { _, _, args ->
                val original = args.getJSONObject("entry")
                when (original.getString("id")) {
                    invalid.getString("id") -> throw ApiFailure(422)
                    ambiguous.getString("id") -> accepted(original, "other@example.invalid")
                    else -> accepted(original)
                }
            }
            assertEquals(1, ExpenseSync.drain(db, owner, api=api, now=now).progress)
            assertEquals(2, queue(db).length())
            assertTrue(queue(db).getJSONObject(0).getBoolean("review"))
            assertFalse(queue(db).getJSONObject(1).getBoolean("review"))
            assertEquals(ambiguous.toString(), queue(db).getJSONObject(1).getJSONObject("entry").toString())
            assertTrue(queue(db).getJSONObject(1).getLong("retryAt") > clock)
        }
    }

    @Test fun concurrentForegroundSaveMergesLatestQueueAndCompetingDrainCannotPost() {
        val first = entry()
        val second = entry()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val error = AtomicReference<Throwable?>()
        Ledger(sandbox).use { db -> seed(db, first) }
        val worker = Thread {
            try {
                Ledger(sandbox).use { db ->
                    ExpenseSync.drain(db, owner, api=ExpenseDelivery { _, _, args ->
                        val item = args.getJSONObject("entry")
                        if (item.getString("id") == first.getString("id")) {
                            entered.countDown(); assertTrue(release.await(10, TimeUnit.SECONDS))
                        }
                        accepted(item)
                    }, now=now, stopped={ release.count == 0L })
                }
            } catch (t: Throwable) { error.set(t) }
        }
        worker.start()
        try {
            assertTrue(entered.await(10, TimeUnit.SECONDS))
            Ledger(sandbox).use { db ->
                val stored = stored(db)
                db.expenseSave(owner, stored.getLong("version"), journal(db).apply { getJSONArray("queue").put(queued(second)) }.toString())
                assertTrue(ExpenseSync.drain(db, owner, foreground=true, api=ExpenseDelivery { _, _, _ ->
                    throw AssertionError("Competing drain performed HTTP")
                }, now=now).retry)
            }
        } finally { release.countDown(); worker.join(10_000) }
        assertFalse(worker.isAlive); assertNull(error.get())
        Ledger(sandbox).use { db ->
            assertEquals(1, queue(db).length())
            assertEquals(second.toString(), queue(db).getJSONObject(0).getJSONObject("entry").toString())
            assertEquals(first.getString("id"), journal(db).getJSONObject("snapshot").getJSONArray("expenses").getJSONObject(0).getString("id"))
            assertEquals(1, ExpenseSync.drain(db, owner, api=ExpenseDelivery { _, _, a -> accepted(a.getJSONObject("entry")) }, now=now).progress)
            assertEquals(0, queue(db).length())
        }
    }

    @Test fun logoutOrIdentitySwitchDuringResponseCannotAcknowledgeOrSendUnderNewOwner() {
        val original = entry()
        Ledger(sandbox).use { db ->
            seed(db, original)
            val other = owner.copy(user="other@example.invalid", sid=UUID.randomUUID().toString())
            assertThrows(FieldError::class.java) {
                ExpenseSync.drain(db, owner, api=ExpenseDelivery { _, _, _ ->
                    db.logout(owner.sid); db.activate(other)
                    accepted(original)
                }, now=now)
            }
            assertEquals(0L, stored(db, other).getLong("version"))
            assertThrows(FieldError::class.java) { ExpenseSync.drain(db, owner, api=ExpenseDelivery { _, _, _ ->
                throw AssertionError("Old owner was sent")
            }, now=now) }
            db.activate(owner.copy(sid=UUID.randomUUID().toString()))
            val newSession = db.session()
            assertEquals(original.toString(), journal(db, newSession).getJSONArray("queue").getJSONObject(0).getJSONObject("entry").toString())
            assertEquals(1, ExpenseSync.drain(db, newSession, api=ExpenseDelivery { s, _, _ ->
                assertEquals(newSession.sid, s.sid); accepted(original)
            }, now=now).progress)
        }
    }

    @Test fun deniedDeviceDoesNotDiscardAnyQueueOrLogOutSales() {
        Ledger(sandbox).use { db ->
            seed(db, entry(), entry())
            var calls = 0
            val result = ExpenseSync.drain(db, owner, api=ExpenseDelivery { _, _, _ -> calls++; throw ApiFailure(403) }, now=now)
            assertFalse(result.retry); assertEquals(1, calls); assertEquals(2, queue(db).length())
            assertEquals(owner.sid, db.session().sid)
            assertFalse(queue(db).getJSONObject(0).getBoolean("review"))
            assertFalse(journal(db).getJSONObject("snapshot").getBoolean("enabled"))
            assertFalse(journal(db).getJSONObject("snapshot").getBoolean("newEntriesAllowed"))
            clock = journal(db).getLong("serverPauseUntil") + 1
            val reopened = ExpenseDelivery { _, method, args ->
                if (method == "expense_snapshot") snapshot() else accepted(args.getJSONObject("entry"))
            }
            assertEquals(2, ExpenseSync.drain(db, owner, api=reopened, now=now).progress)
            assertTrue(journal(db).getJSONObject("snapshot").getBoolean("enabled"))
        }
    }

    @Test fun strictResponseRejectsDuplicateOrMalformedAcknowledgement() {
        val original = entry()
        val ack = accepted(original)
        assertEquals(ack.toString(), ExpenseWire.response(JSONObject().put("message", ack).toString()).toString())
        for (bad in listOf(
            """{"message":{},"message":{}}""",
            """{"message":{"mutationId":"one","mutationId":"two"}}""",
            """{"message":{},"exc_type":"PermissionError"}""",
            """{"message":{}}trailing""",
            """{"message":{"mutationId":bare}}"""
        )) assertThrows(UnconfirmedReceipt::class.java) { ExpenseWire.response(bad) }
        assertThrows(UnconfirmedReceipt::class.java) { ExpenseWire.decode(byteArrayOf(0xc3.toByte(), 0x28)) }
        val badId = accepted(original).getJSONObject("expense").put("id", "11111111-1111-0111-0111-111111111111")
        assertThrows(IllegalArgumentException::class.java) {
            ExpenseWire.snapshot(snapshot().put("expenses", JSONArray().put(badId)), owner.user)
        }
    }

    @Test fun cancelledPassAndEmptyJournalPerformNoHttpAndKeepOriginal() {
        Ledger(sandbox).use { db ->
            db.activate(owner)
            val api = ExpenseDelivery { _, _, _ -> throw AssertionError("No network work expected") }
            assertFalse(ExpenseSync.drain(db, owner, api=api, now=now).retry)
            val e = entry()
            db.expenseSave(owner, 0, ExpenseWire.empty().put("queue", JSONArray().put(queued(e))).toString())
            ExpenseSync.drain(db, owner, api=api, now=now, stopped={true})
            assertEquals(e.toString(), queue(db).getJSONObject(0).getJSONObject("entry").toString())
        }
    }

    @Test fun backgroundWorkerConstraintsRequireNetworkAndBatteryWithoutCredentials() {
        assertEquals(androidx.work.NetworkType.CONNECTED, ExpenseWorker.constraints.requiredNetworkType)
        assertTrue(ExpenseWorker.constraints.requiresBatteryNotLow())
    }

    @Test fun workManagerPersistsUniqueRecoveryAndImmediateWork() {
        // Dedicated fresh test emulator only; never use a handset that has
        // real route credentials. Before scheduling, verify no active owner.
        Ledger(app).use { assertThrows(FieldError::class.java) { it.session() } }
        ExpenseWorker.restore(app)
        ExpenseWorker.restore(app)
        val manager = androidx.work.WorkManager.getInstance(app)
        val periodic = manager.getWorkInfosForUniqueWork("expense-recovery").get(10, TimeUnit.SECONDS)
        assertEquals(1, periodic.count { !it.state.isFinished })
        assertTrue(manager.getWorkInfosForUniqueWork("expense-push").get(10, TimeUnit.SECONDS).isNotEmpty())
        manager.cancelUniqueWork("expense-recovery").result.get(10, TimeUnit.SECONDS)
        manager.cancelUniqueWork("expense-push").result.get(10, TimeUnit.SECONDS)
    }
}
