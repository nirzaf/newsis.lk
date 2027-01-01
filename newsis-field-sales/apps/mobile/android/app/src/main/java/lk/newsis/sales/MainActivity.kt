package lk.newsis.sales

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private val updates by lazy { LiveUpdates(this) }

    override fun onResume() {
        super.onResume()
        if (BuildConfig.LIVE_SALES) updates.check()
    }

    fun checkForUpdates() {
        if (BuildConfig.LIVE_SALES) updates.check(manual = true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(FieldSalesPlugin::class.java)
        super.onCreate(savedInstanceState)
        OutboxWorker.restore(applicationContext)
        ExpenseWorker.restore(applicationContext)
    }
}
