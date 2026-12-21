package lk.newsis.sales

import android.content.ContextWrapper
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.UUID

/**
 * With no arguments this tests a cold reopen. The two explicit phases let a host
 * reboot an isolated test emulator between writing the invoice and reading it.
 */
class RecoveryTest {
    @Test fun restart() {
        val mode = InstrumentationRegistry.getArguments().getString("newsisRecovery", "both")
        val app = InstrumentationRegistry.getInstrumentation().targetContext
        val sandbox = object : ContextWrapper(app) {
            private val folder = File(app.noBackupFilesDir, "instrumentation-reboot").apply { mkdirs() }
            override fun getNoBackupFilesDir() = folder
        }
        require(mode in setOf("write", "read", "readLegacy", "both"))
        val owner = Session("reboot@example.invalid", "reboot-test", UUID.randomUUID().toString(),
            UUID.randomUUID().toString(), System.currentTimeMillis()+600000, JSONArray())
        val sale = MixedSale(owner)
        if (mode == "write" || mode == "both") {
            Ledger(sandbox).use { db ->
                db.activate(owner)
                db.commit(0, sale.snapshot(3), JSONArray())
                db.commit(1, sale.snapshot(0, true), sale.rows())
            }
        }
        if (mode != "write") {
            Ledger(sandbox).use { db ->
                val snapshot = db.load()
                val queue = snapshot.getJSONArray("queue")
                assertEquals(1, queue.length())
                assertEquals("Pending", queue.getJSONObject(0).getString("status"))
                val claim = requireNotNull(db.claim(db.session()))
                assertEquals(claim.id, queue.getJSONObject(0).getString("id"))
                if (mode == "readLegacy") {
                    // Written by the original pilot's versionCode 1 recovery test.
                    val expected = JSONObject().put("user", owner.user).put("deviceId", owner.device)
                        .put("products", JSONArray().put(JSONObject().put("sku", "N045").put("stock", 2)))
                    assertEquals(1, snapshot.getInt("version"))
                    assertEquals(expected.toString(), snapshot.getString("state"))
                    assertEquals("reboot-scenario", claim.id)
                    assertEquals(JSONObject().put("deviceId", owner.device).put("id", claim.id).toString(), claim.body)
                } else {
                    assertEquals(2, snapshot.getInt("version"))
                    assertEquals(sale.snapshot(0, true), snapshot.getString("state"))
                    assertEquals(sale.id, claim.id)
                    assertEquals(sale.payload(), claim.body)
                }
            }
            // Only the synthetic recovery fixture, after verification.
            sandbox.noBackupFilesDir.deleteRecursively()
        }
    }
}
