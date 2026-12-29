package lk.newsis.sales

import android.os.SystemClock
import android.view.WindowManager
import androidx.test.core.app.ActivityScenario
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class LaunchTest {
    @Test fun bundledLoginAndNativePluginsLoadOnColdStart() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                assertEquals(0, activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE)
                for (plugin in listOf("FieldSales","App","Camera","Geolocation"))
                    assertNotNull(plugin,activity.bridge.getPlugin(plugin))
            }
            val deadline = SystemClock.elapsedRealtime() + 45000
            while (SystemClock.elapsedRealtime() < deadline) {
                val result = CountDownLatch(1)
                var ready = false
                scenario.onActivity { activity ->
                    activity.bridge.webView.evaluateJavascript(
                        """location.origin === 'https://localhost' &&
                           window.Capacitor?.getPlatform() === 'android' &&
                           document.querySelector('form input[name="username"]') !== null &&
                           document.querySelector('form input[type="password"]') !== null"""
                    ) {
                        ready = it == "true"
                        result.countDown()
                    }
                }
                if (result.await(2,TimeUnit.SECONDS) && ready) return
                SystemClock.sleep(250)
            }
            fail("The packaged login did not render on the local Android origin")
        }
    }
}
