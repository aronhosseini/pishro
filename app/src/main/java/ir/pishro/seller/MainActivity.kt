package ir.pishro.seller

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import kotlin.math.abs

/**
 * بالا: وب‌سایت کارگزاری (WebView)   |   پایین / کنار: پنل افزونه (همان رابط و همان کدها)
 * کد افزونه (content.js) داخل صفحه‌ی سایت تزریق می‌شود و پنل با آن از طریق پل بومی پیام رد و بدل می‌کند.
 */
class MainActivity : ComponentActivity() {

    private lateinit var site: WebView
    private lateinit var panel: WebView
    private lateinit var content: LinearLayout
    private lateinit var grip: TextView
    private lateinit var prefs: SharedPreferences
    private val main = Handler(Looper.getMainLooper())

    private var panelVisible = true
    private var desktop = false          // پیش‌فرض: موبایل‌ویو (mobile.pishrobroker.ir)
    private var panelSize = 0            // اندازه‌ی پنل به پیکسل (۰ = پیش‌فرض)
    private var theme = "dark"
    private var keepAlive = false
    private var idleChecks = 0
    private var shimJs = ""
    private var contentJs = ""
    @Volatile private var lastTitle = ""

    private val notifPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        prefs = getSharedPreferences("pishro", Context.MODE_PRIVATE)
        desktop = prefs.getBoolean("desktop", false)
        panelSize = prefs.getInt("panelSize", 0)
        panelVisible = prefs.getBoolean("panel", true)

        shimJs = assets.open("site/shim_site.js").bufferedReader().use { it.readText() }
        contentJs = assets.open("site/content.js").bufferedReader().use { it.readText() }

        buildUi()
        setupSite()
        setupPanel()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (site.canGoBack()) site.goBack()
                else { isEnabled = false; onBackPressedDispatcher.onBackPressed() }
            }
        })

        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    // ------------------------------------------------------------------ UI
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0f172a"))
            layoutDirection = View.LAYOUT_DIRECTION_LTR
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(Color.parseColor("#1e5eff"))
            gravity = Gravity.CENTER_VERTICAL
        }
        fun button(label: String, onClick: (View) -> Unit) = TextView(this).apply {
            text = label
            setTextColor(Color.WHITE)
            textSize = 18f
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(10))
            setOnClickListener { onClick(it) }
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        bar.addView(button("◀") { if (site.canGoBack()) site.goBack() })
        bar.addView(button("⟳") { site.reload() })
        bar.addView(button("🖥") { toggleDesktop() })
        bar.addView(button("⚡") { togglePanel() })
        bar.addView(button("⋮") { showMenu(it) })

        site = WebView(this)
        panel = WebView(this)
        grip = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 13f
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#1e293b"))
        }
        setupGrip()
        content = LinearLayout(this)
        content.addView(site)
        content.addView(grip)
        content.addView(panel)
        applyOrientation()

        root.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(content, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            insets
        }
    }

    private fun isWide() = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE ||
        resources.configuration.screenWidthDp >= 720

    private fun applyOrientation() {
        val wide = isWide()
        val match = ViewGroup.LayoutParams.MATCH_PARENT
        if (wide) {
            content.orientation = LinearLayout.HORIZONTAL
            site.layoutParams = LinearLayout.LayoutParams(0, match, 1f)
            grip.layoutParams = LinearLayout.LayoutParams(dp(30), match)
            panel.layoutParams = LinearLayout.LayoutParams(if (panelSize > 0) panelSize else dp(360), match)
            grip.text = if (panelVisible) "▶" else "◀"
        } else {
            content.orientation = LinearLayout.VERTICAL
            site.layoutParams = LinearLayout.LayoutParams(match, 0, 1f)
            grip.layoutParams = LinearLayout.LayoutParams(match, dp(34))
            panel.layoutParams =
                if (panelSize > 0) LinearLayout.LayoutParams(match, panelSize)
                else LinearLayout.LayoutParams(match, 0, 1.15f)
            grip.text = if (panelVisible) "▼   بستن پنل   ▼" else "▲   باز کردن پنل   ▲"
        }
        panel.visibility = if (panelVisible) View.VISIBLE else View.GONE
    }

    /** دستگیره‌ی بین سایت و پنل: یک ضربه = بستن/باز کردن ، کشیدن = تغییر اندازه‌ی پنل */
    @SuppressLint("ClickableViewAccessibility")
    private fun setupGrip() {
        var startX = 0f
        var startY = 0f
        var startSize = 0
        var moved = false
        grip.setOnTouchListener { _, e ->
            val wide = isWide()
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startX = e.rawX; startY = e.rawY
                    startSize = if (wide) panel.width else panel.height
                    moved = false
                }
                MotionEvent.ACTION_MOVE -> {
                    val d = if (wide) startX - e.rawX else startY - e.rawY
                    if (!moved && abs(d) > dp(8)) moved = true
                    if (moved && panelVisible) {
                        val total = if (wide) content.width else content.height
                        val max = (total - dp(120) - dp(34)).coerceAtLeast(dp(120))
                        panelSize = (startSize + d).toInt().coerceIn(dp(120), max)
                        applyOrientation()
                    }
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) togglePanel() else prefs.edit().putInt("panelSize", panelSize).apply()
                }
            }
            true
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyOrientation()
    }

    private fun togglePanel() {
        panelVisible = !panelVisible
        prefs.edit().putBoolean("panel", panelVisible).apply()
        applyOrientation()
    }

    private fun toggleDesktop() {
        desktop = !desktop
        prefs.edit().putBoolean("desktop", desktop).apply()
        applyUserAgent()
        site.loadUrl(startUrl())      // آدرس موبایل و دسکتاپ فرق دارد
        Toast.makeText(this, if (desktop) "حالت دسکتاپ" else "حالت موبایل", Toast.LENGTH_SHORT).show()
    }

    private fun showMenu(anchor: View) {
        val pm = PopupMenu(this, anchor)
        pm.menu.add(0, 1, 0, if (desktop) "رفتن به حالت موبایل" else "رفتن به حالت دسکتاپ")
        pm.menu.add(0, 2, 1, "اجازه اجرا در پس‌زمینه (باتری)")
        pm.menu.add(0, 3, 2, "خروج از حساب و پاک‌کردن داده‌ها")
        pm.setOnMenuItemClickListener {
            when (it.itemId) {
                1 -> toggleDesktop()
                2 -> requestIgnoreBattery()
                3 -> clearData()
            }
            true
        }
        pm.show()
    }

    private fun requestIgnoreBattery() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (Build.VERSION.SDK_INT >= 23 && !pm.isIgnoringBatteryOptimizations(packageName)) {
            try {
                startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
            } catch (_: Exception) {
                Toast.makeText(this, "از تنظیمات گوشی، بهینه‌سازی باتری برنامه را خاموش کنید", Toast.LENGTH_LONG).show()
            }
        } else {
            Toast.makeText(this, "بهینه‌سازی باتری برای این برنامه خاموش است", Toast.LENGTH_SHORT).show()
        }
    }

    private fun clearData() {
        CookieManager.getInstance().removeAllCookies(null)
        WebStorage.getInstance().deleteAllData()
        site.clearCache(true)
        site.loadUrl(startUrl())
    }

    // ------------------------------------------------------------------ سایت
    private fun startUrl() = if (desktop) START_URL_DESKTOP else START_URL_MOBILE

    private fun applyUserAgent() {
        site.settings.userAgentString = if (desktop) DESKTOP_UA else null
        site.settings.loadWithOverviewMode = desktop
    }

    private fun isAllowed(uri: Uri?): Boolean {
        val host = uri?.host ?: return false
        return host == "pishrobroker.ir" || host.endsWith(".pishrobroker.ir")
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupSite() {
        val s = site.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        s.useWideViewPort = true
        s.loadWithOverviewMode = true
        s.setSupportZoom(true)
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.mediaPlaybackRequiresUserGesture = false
        applyUserAgent()

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(site, true)
        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true)

        site.addJavascriptInterface(SiteBridge(), "PishroNative")

        site.webChromeClient = object : WebChromeClient() {
            override fun onReceivedTitle(view: WebView?, title: String?) { lastTitle = title ?: "" }
        }
        site.webViewClient = object : WebViewClient() {
            private fun route(uri: Uri?): Boolean {          // true = جلوگیری از بارگذاری داخل برنامه
                if (isAllowed(uri)) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, uri)) } catch (_: Exception) {}
                return true
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = route(request.url)

            @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean = route(Uri.parse(url))

            override fun onPageFinished(view: WebView, url: String?) { inject() }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                main.post { recreate() }
                return true
            }
        }
        site.loadUrl(startUrl())
    }

    /** کد افزونه را داخل صفحه‌ی سایت اجرا می‌کند؛ به‌جای chrome.* از پل بومی استفاده می‌شود. */
    private fun inject() {
        site.evaluateJavascript(shimJs, null)
        site.evaluateJavascript("(function(chrome){\n$contentJs\n})(window.__pishroChrome);", null)
        site.evaluateJavascript("window.__pishroHandle(0,{type:'__theme',theme:'$theme'})", null)
    }

    /** پاسخ‌هایی که از صفحه‌ی سایت برمی‌گردد. */
    inner class SiteBridge {
        @JavascriptInterface
        fun post(json: String) {
            main.post {
                try {
                    val o = JSONObject(json)
                    val id = o.getInt("id")
                    val reply = if (o.isNull("reply")) "null" else o.get("reply").toString()
                    if (id == -1) { handleActive(reply); return@post }
                    panel.evaluateJavascript("window.__pishroReply($id,${JSONObject.quote(reply)})", null)
                } catch (_: Exception) { }
            }
        }
    }

    // ------------------------------------------------------------------ پنل
    @SuppressLint("SetJavaScriptEnabled")
    private fun setupPanel() {
        val s = panel.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.textZoom = 100
        panel.setBackgroundColor(Color.TRANSPARENT)
        panel.addJavascriptInterface(PanelBridge(), "Android")
        panel.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
            @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean = true
        }
        panel.loadUrl("file:///android_asset/panel/popup.html")
    }

    /** پیام‌های پنل به صفحه‌ی سایت. */
    inner class PanelBridge {
        @JavascriptInterface
        fun send(id: Int, json: String) {
            main.post {
                val type = try { JSONObject(json).optString("type") } catch (_: Exception) { "" }
                if (type == "__theme") theme = try { JSONObject(json).optString("theme", "dark") } catch (_: Exception) { "dark" }
                if (type in START_TYPES) startKeepAlive()
                site.evaluateJavascript("window.__pishroHandle($id,$json)", null)
            }
        }

        @JavascriptInterface
        fun getTitle(): String = lastTitle
    }

    // ------------------------------------------------------------------ سرویس پیش‌زمینه
    private val idleRunnable = object : Runnable {
        override fun run() {
            if (!keepAlive) return
            site.evaluateJavascript("window.__pishroHandle(-1,{type:'any_active'})", null)
            main.postDelayed(this, 3000)
        }
    }

    private fun startKeepAlive() {
        idleChecks = 0
        if (keepAlive) return
        keepAlive = true
        try { ContextCompat.startForegroundService(this, Intent(this, KeepAliveService::class.java)) } catch (_: Exception) { }
        main.postDelayed(idleRunnable, 3000)
    }

    private fun stopKeepAlive() {
        keepAlive = false
        main.removeCallbacks(idleRunnable)
        stopService(Intent(this, KeepAliveService::class.java))
    }

    private fun handleActive(reply: String) {
        val active = try { JSONObject(reply).optBoolean("active", false) } catch (_: Exception) { false }
        if (active) idleChecks = 0 else if (++idleChecks >= 3) stopKeepAlive()
    }

    override fun onDestroy() {
        stopKeepAlive()
        super.onDestroy()
    }

    companion object {
        private const val START_URL_DESKTOP = "https://online.pishrobroker.ir/"
        private const val START_URL_MOBILE = "https://mobile.pishrobroker.ir/"
        private const val DESKTOP_UA =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        private val START_TYPES = setOf("start", "del_start", "buy_start", "buy_now")
    }
}
