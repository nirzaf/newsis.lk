package lk.newsis.sales

import android.os.Bundle
import android.view.WindowManager
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        registerPlugin(FieldSalesPlugin::class.java)
        super.onCreate(savedInstanceState)
        OutboxWorker.restore(applicationContext)
    }
}
