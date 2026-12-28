package lk.newsis.sales

import android.os.Bundle
import android.view.WindowManager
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
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        registerPlugin(FieldSalesPlugin::class.java)
        super.onCreate(savedInstanceState)
        OutboxWorker.restore(applicationContext)
    }
}
