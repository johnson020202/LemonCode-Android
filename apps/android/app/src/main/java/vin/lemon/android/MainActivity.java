package vin.lemon.android;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerController;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 唯一的原生界面。启动时解包内置运行时、在手机内启动上游本地服务端，
 * 然后由 WebView 直接访问 127.0.0.1 上的完整共享客户端。
 *
 * <p>与远控模式的区别：这里没有桌面 Host，Agent、终端、Git、文件与插件都由本机
 * 运行时执行；不保存任何一次性配对凭据。
 */
public final class MainActivity extends Activity {
    private static final String PREFERENCES = "runtime";
    private static final String PERMISSION_PREFERENCES = "permissions";
    private static final String NOTIFICATION_PERMISSION_REQUESTED = "notification_permission_requested";
    private static final String LAST_PAGE = "last_page";
    private static final int FILE_PICKER = 31;
    private static final int SCAN_REQUEST = 32;
    private static final int NOTIFICATION_PERMISSION = 33;
    /** 一次性弹窗 WebView 的回收时限：页面 window.open 后不导航也要释放。 */
    private static final long POPUP_PROBE_MS = 3000L;
    private static final int MAX_UPLOAD_FILES = 32;
    private static final int MAX_MIME_TYPES = 32;
    private static final String PROBE_SCRIPT =
            "window.__lcodeRemoteWakeProbe&&window.__lcodeRemoteWakeProbe()";
    private static final String LOCAL_WAKE_SCRIPT =
            "window.__lcodeLocalWakeProbe&&window.__lcodeLocalWakeProbe()";
    /** 旧 Worker 的兼容看门狗；静态复用，避免每次导航重复拼接整段脚本。 */
    private static final String MIRROR_LIVENESS_FALLBACK = "(function(){"
            + "if(window.__lcodeRemoteWakeProbe)return;"
            + "var items=[];"
            + "function clearTimer(s){if(s.timer!==null){clearTimeout(s.timer);s.timer=null;}}"
            + "function expire(s){clearTimer(s);try{s.ws.close(4001,'heartbeat');}catch(e){}}"
            + "function schedule(s){clearTimer(s);if(window.__lcodeNativeBridgeProbeActive)return;"
            + "if(s.ws.readyState!==1)return;"
            + "var now=Date.now();var delay=Math.max(250,Math.min(s.inbound+30000,s.inbound+45000)-now);"
            + "s.timer=setTimeout(function(){s.timer=null;if(window.__lcodeNativeBridgeProbeActive||s.ws.readyState!==1)return;"
            + "try{s.ws.send('{\"type\":\"ping\"}');if(!s.probeAt)s.probeAt=Date.now();}catch(e){}"
            + "if(Date.now()-s.inbound>=45000){s.timer=setTimeout(function(){"
            + "if(s.probeAt&&Date.now()-s.probeAt>=4000)expire(s);else schedule(s);},4050);return;}"
            + "schedule(s);},delay);}"
            + "function probe(){if(window.__lcodeNativeBridgeProbeActive)return;var now=Date.now();"
            + "for(var i=items.length-1;i>=0;i--){var s=items[i];"
            + "if(s.ws.readyState>1){clearTimer(s);items.splice(i,1);continue;}"
            + "if(s.ws.readyState!==1)continue;"
            + "if(s.probeAt&&now-s.probeAt>=4000){"
            + "expire(s);items.splice(i,1);continue;}"
            + "try{s.ws.send('{\"type\":\"ping\"}');s.probeAt=now;}catch(e){}"
            + "clearTimer(s);s.timer=setTimeout(function(){"
            + "if(s.probeAt&&Date.now()-s.probeAt>=4000)expire(s);else schedule(s);},4050);}}"
            + "window.__lcodeRemoteWakeProbe=probe;"
            + "window.__lcodeRemotePingTick=probe;"
            + "window.addEventListener('online',probe);"
            + "document.addEventListener('visibilitychange',function(){"
            + "if(document.visibilityState==='visible')probe();});"
            + "var NativeWebSocket=window.WebSocket;"
            + "function TrackedWebSocket(url,protocols){"
            + "var ws=protocols===undefined?new NativeWebSocket(url):new NativeWebSocket(url,protocols);"
            + "var item={ws:ws,inbound:Date.now(),probeAt:0,timer:null};items.push(item);"
            + "ws.addEventListener('message',function(){item.inbound=Date.now();item.probeAt=0;schedule(item);});"
            + "ws.addEventListener('open',function(){schedule(item);});"
            + "return ws;}"
            + "TrackedWebSocket.prototype=NativeWebSocket.prototype;"
            + "TrackedWebSocket.CONNECTING=NativeWebSocket.CONNECTING;"
            + "TrackedWebSocket.OPEN=NativeWebSocket.OPEN;"
            + "TrackedWebSocket.CLOSING=NativeWebSocket.CLOSING;"
            + "TrackedWebSocket.CLOSED=NativeWebSocket.CLOSED;"
            + "window.WebSocket=TrackedWebSocket;})();";

    private SharedPreferences preferences;
    private SharedPreferences permissionPreferences;
    private View homePanel;
    private View webPanel;
    private android.widget.FrameLayout webContainer;
    private TextView status;
    private TextView version;
    private Button connectButton;
    private Button scanButton;
    private TextView previousOrigin;
    private ProgressBar loadProgress;
    private WebView webView;
    private UrlPolicy.LocalOrigin activeOrigin;
    private volatile int activePort;
    private AlertDialog prompt;
    private ValueCallback<Uri[]> pendingFiles;
    private WebView fileOwner;
    private boolean multipleFiles;
    private boolean pickerInFlight;
    private OnBackInvokedCallback backCallback;
    private Thread starter;
    /** 已有启动线程时登记的页面唤醒回调；启动成功后只执行一次。 */
    private Runnable afterRuntimeReady;
    private boolean syncing;
    private volatile int resetGeneration;
    private boolean resetting;
    private java.io.File pendingInstallApk;
    private boolean installPermissionRequested;
    private String pendingRestore;
    private SystemBarHelper systemBarHelper;
    /** 已到达但页面尚未就绪的 OAuth 回调；页面确认收到后清除。 */
    private String pendingOAuthCallback;
    /** 最近一次已注入页面的回调；用于丢弃同一页面内的重复投递。 */
    private String deliveredOAuthCallback;
    private int deliveredOAuthGeneration = -1;
    /** 页面代际：每次主框架导航自增，用于区分「同一回调在新页面上的合法重投」。 */
    private int pageGeneration;
    private Button resumeMirrorButton;
    private ConnectivityManager.NetworkCallback networkCallback;
    /** 原生壳仅持有待恢复地址；socket 代际仍归页面的 MirrorSessionGate。 */
    private String pendingMirrorRecovery;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        preferences = getSharedPreferences(PREFERENCES, MODE_PRIVATE);
        permissionPreferences = getSharedPreferences(PERMISSION_PREFERENCES, MODE_PRIVATE);
        // MIRROR 由 Worker 托管，不必等待本机 Node；local 记录仍等真实端口。
        pendingRestore = preferences.getString(LAST_PAGE, null);
        homePanel = findViewById(R.id.home_panel);
        webPanel = findViewById(R.id.web_panel);
        webContainer = findViewById(R.id.web_container);
        status = findViewById(R.id.status);
        version = findViewById(R.id.version);
        connectButton = findViewById(R.id.connect);
        scanButton = findViewById(R.id.scan_sync);
        // 扫码不依赖本机 Node：MIRROR 可直接进入，COPY 在导入前才检查端口。
        // 运行时启动中或失败时仍允许打开扫码页。
        scanButton.setEnabled(true);
        resumeMirrorButton = findViewById(R.id.resume_mirror);
        previousOrigin = findViewById(R.id.previous_address);
        loadProgress = findViewById(R.id.load_progress);
        // 排障通道：默认关闭。以 `--ez debug_webview true` 启动时打开 WebView 调试，
        // 便于在真机上查看 DOM、控制台错误与 WebSocket 帧（仅本机 adb 可连）。
        boolean debugWebView = BuildConfig.DEBUG
                || getIntent().getBooleanExtra("debug_webview", false);
        WebView.setWebContentsDebuggingEnabled(debugWebView);
        // release 包无法用 run-as 读取应用私有目录；排障模式下把日志复制到
        // external files（adb 可读），否则真机上的 agent 错误只能靠猜。
        if (debugWebView) exportDiagnostics();
        configureInsets();
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::navigateBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
        connectButton.setOnClickListener(view -> launchRuntime());
        scanButton.setOnClickListener(view -> startScan());
        resumeMirrorButton.setOnClickListener(view -> {
            String saved = RestorablePage.restore(null, preferences.getString(LAST_PAGE, null));
            if (saved != null) launchRuntime(saved);
        });
        findViewById(R.id.forget).setOnClickListener(view -> confirmReset());
        version.setText(getString(R.string.version, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE));
        findViewById(R.id.check_update).setOnClickListener(view -> checkForUpdates(true));
        findViewById(R.id.report_logs).setOnClickListener(view -> Diagnostics.prompt(
                this,
                new java.io.File(getFilesDir(), "runtime.log"),
                this::agentLogFile));
        findViewById(R.id.notification_settings)
                .setOnClickListener(view -> openNotificationSettings());
        // 即开即连：本机 Node 的解包与启动不能阻塞已授权的远控页面。
        String savedMirror = RestorablePage.restore(null, pendingRestore);
        if (savedMirror != null) {
            pendingRestore = null;
            launchRuntime(savedMirror);
        }
        startRuntime();
        registerNetworkRecovery();
        // 启动即检查（含 6 小时间隔节流）；发现新版本弹出更新日志。
        autoCheckForUpdates();
        requestNotificationPermission();
        // 进程被杀后常驻的进行中通知不会自行消失；启动时清掉上一次的残留。
        TaskNotifications.clearStaleProgress(this);
        // 应用被授权回调冷启动时，页面还没建好，先存下来等 onPageFinished 再投递。
        String oauthCallback = OAuthCallback.accept(intentData(getIntent()));
        if (oauthCallback != null) pendingOAuthCallback = oauthCallback;
    }

    /** 浏览器授权完成后会以 singleTask 复用本实例，回调从这里进来。 */
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String callback = OAuthCallback.accept(intentData(intent));
        if (callback == null) {
            // 已有承载工作区的 WebView 正在运行：回前台/点通知/点桌面图标只需复用当前实例，
            // 绝不能销毁并重载整个页面（否则会打断 WebSocket 触发整页重连耗时）。
            if (webView != null) return;
            // 未创建页面（如原生首页状态下点击通知）才按记忆恢复一次。
            String saved = RestorablePage.restore(null, preferences.getString(LAST_PAGE, null));
            if (saved != null) launchRuntime(saved);
            return;
        }
        pendingOAuthCallback = callback;
        // 授权期间可能停在官网套餐页等远程页面，那些页面没有回调钩子，
        // 直接注入等于丢弃。先切回本机页面，由它完成登录后再回到原页面。
        if (webView != null && activeOrigin != null
                && !activeOrigin.allows(webView.getUrl())) {
            launchRuntime();
            return;
        }
        deliverOAuthCallback();
    }

    private static String intentData(Intent intent) {
        return intent == null || intent.getData() == null ? null : intent.getData().toString();
    }

    /**
     * 把 {@code lcode://oauth/callback?…} 交给页面内的 OAuth 服务。
     *
     * <p>同一个回调可能经 onNewIntent、页面内导航拦截和 onPageFinished 多次到达；
     * 重复投递会让页面里的 OAuth 服务在首次成功后再抛「state 不匹配」，
     * 界面于是把成功覆盖成失败。这里按 URL 去重，只有页面确认收到（oauth-ack）
     * 后才允许投递下一条。
     */
    private void deliverOAuthCallback() {
        WebView view = webView;
        String callback = pendingOAuthCallback;
        if (view == null || callback == null) return;
        if (callback.equals(deliveredOAuthCallback)
                && deliveredOAuthGeneration == pageGeneration) {
            return;
        }
        deliveredOAuthCallback = callback;
        deliveredOAuthGeneration = pageGeneration;
        // 只记录投递事实与页面代际，不写 URL/code/state，避免路径与凭据进入系统日志。
        android.util.Log.i("LemonCodeOAuth", "deliver oauth callback, generation="
                + pageGeneration);
        view.evaluateJavascript(
                "window.__lcodeDeliverOAuthCallback&&window.__lcodeDeliverOAuthCallback("
                        + org.json.JSONObject.quote(callback) + ");",
                null);
    }

    /**
     * 任务提醒所需的通知权限。用户拒绝后不重复打扰：任务本身在应用内仍正常完成，
     * 只是不再发系统通知。
     */
    private void requestNotificationPermission() {
        TaskNotifications.ensureChannels(this);
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                == android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        // 请求标记独立于本机数据，清除工作区后也不该反复打扰用户。
        if (permissionPreferences.getBoolean(NOTIFICATION_PERMISSION_REQUESTED, false)) return;
        permissionPreferences.edit().putBoolean(NOTIFICATION_PERMISSION_REQUESTED, true).apply();
        requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},
                NOTIFICATION_PERMISSION);
    }

    /**
     * 打开系统通知设置页，让用户开启「实时动态」。
     *
     * <p>Android 16 起该开关位于应用通知设置页；优先跳到 promoted 通知专属页
     * （compileSdk 35 没有该常量，用字符串），失败再回退到通用应用通知设置。
     */
    private void openNotificationSettings() {
        // 先如实报出本机的岛支持情况：用户与排障都需要知道卡在哪一层
        // （系统不支持 / 协议达标但焦点通知未授权 / 已放行）。
        String diagnostic = XiaomiFocus.describe(this);
        if (!diagnostic.isEmpty()) toast(diagnostic);
        if (Build.VERSION.SDK_INT >= 36) {
            try {
                startActivity(new Intent("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS")
                        .setData(android.net.Uri.parse("package:" + getPackageName())));
                return;
            } catch (ActivityNotFoundException ignored) {
                // 部分 ROM 没有独立页面，回退到应用通知设置。
            }
        }
        try {
            startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
        } catch (ActivityNotFoundException exception) {
            toast(R.string.notification_settings_unavailable);
        }
    }

    /**
     * 应用内升级入口。manual=false 时静默检查：无更新或失败都不打扰用户；
     * 有更新才弹出下载确认，下载完成后由系统安装器要求用户确认。
     */
    private void checkForUpdates(boolean manual) {
        final TextView updateStatus = findViewById(R.id.update_status);
        if (manual) updateStatus.setText(R.string.update_checking);
        Updater.check(this, new Updater.Callback() {
            @Override public void onStatus(String message) {
                updateStatus.setText(message);
            }

            @Override public void onChecked(Updater.Release release) {
                String current = Updater.currentVersion(MainActivity.this);
                markUpdateChecked();
                if (!AppVersion.isNewer(release.version, current)) {
                    updateStatus.setText(getString(R.string.update_latest, current));
                    if (manual) toast(getString(R.string.update_latest, current));
                    return;
                }
                updateStatus.setText(getString(R.string.update_available, release.version, current));
                // 用户点过「稍后」的版本不再自动弹窗，只在手动检查时再提示。
                if (!manual && release.version.equals(dismissedUpdateVersion())) {
                    return;
                }
                showUpdateDialog(release, current);
            }

            @Override public void onError(String message) {
                markUpdateChecked();
                updateStatus.setText(getString(R.string.update_failed, message));
                if (manual) toast(message);
            }

            @Override public void onDownloaded(java.io.File apk) {
                updateStatus.setText(R.string.update_idle);
                installDownloadedApk(apk);
            }
        });
    }

    private void installDownloadedApk(java.io.File apk) {
        pendingInstallApk = apk;
        installPermissionRequested = false;
        startPendingInstall();
    }

    private void startPendingInstall() {
        java.io.File apk = pendingInstallApk;
        if (apk == null) return;
        Updater.InstallResult result = Updater.install(this, apk,
                () -> installPermissionRequested = true);
        if (result != Updater.InstallResult.PERMISSION_REQUIRED) pendingInstallApk = null;
    }

    private void resumePendingInstall() {
        if (pendingInstallApk == null || !installPermissionRequested) return;
        installPermissionRequested = false;
        if (Build.VERSION.SDK_INT >= 26
                && !getPackageManager().canRequestPackageInstalls()) return;
        startPendingInstall();
    }

    /** 发现新版本时展示更新日志并给出下载/稍后两条路（对齐主流客户端的更新体验）。 */
    private void showUpdateDialog(Updater.Release release, String current) {
        String notes = release.notes == null ? "" : release.notes.trim();
        String body = notes.isEmpty()
                ? getString(R.string.update_available, release.version, current)
                : getString(R.string.update_dialog_body, release.version, current, notes);
        showPrompt(new AlertDialog.Builder(this)
                .setTitle(getString(R.string.update_dialog_title, release.version))
                .setMessage(body)
                .setNegativeButton(R.string.update_later, (dialog, which) ->
                        rememberDismissedUpdate(release.version))
                // 必须先关掉本弹窗再开始下载：showPrompt 有「已有弹窗在显示就直接
                // 返回」的去重守卫，而 Android 是按钮回调跑完才关闭弹窗，回调里再弹
                // 第二层确认框会被静默丢弃，用户看到的就是「点下载没反应」。
                .setPositiveButton(R.string.update_download, (dialog, which) -> {
                    dialog.dismiss();
                    downloadUpdate(release);
                }));
    }

    private static final String LAST_UPDATE_CHECK_AT = "last_update_check_at";
    private static final String DISMISSED_UPDATE_VERSION = "dismissed_update_version";
    /** 自动检查间隔：6 小时。启动、回前台都会触发，但不会频繁请求。 */
    private static final long AUTO_UPDATE_INTERVAL_MS = 6L * 60L * 60L * 1000L;

    private void markUpdateChecked() {
        preferences.edit().putLong(LAST_UPDATE_CHECK_AT, System.currentTimeMillis()).apply();
    }

    private String dismissedUpdateVersion() {
        return preferences.getString(DISMISSED_UPDATE_VERSION, "");
    }

    private void rememberDismissedUpdate(String version) {
        preferences.edit().putString(DISMISSED_UPDATE_VERSION, version).apply();
    }

    /**
     * 回到前台时按间隔自动检查更新。
     *
     * <p>以前只有首页那个「检查更新」按钮能触发，用户几乎不会主动点，等于没有更新通道。
     * 这里改成启动 + 回前台自动检查，发现新版本直接弹更新日志。
     */
    private void autoCheckForUpdates() {
        long last = preferences.getLong(LAST_UPDATE_CHECK_AT, 0L);
        if (System.currentTimeMillis() - last < AUTO_UPDATE_INTERVAL_MS) return;
        checkForUpdates(false);
    }

    /**
     * 开始下载并显示进度。
     *
     * <p>不再弹第二层确认框：更新对话框本身就是确认（「下载更新 / 稍后」），
     * 再叠一层既多余，又会撞上 showPrompt 的去重守卫导致点了没反应。
     * 下载状态统一显示在这个进度框里——首页那张 update_status 文本只在原生
     * 首页可见，用户停在 WebView 工作区时看不到任何反馈。
     */
    private void downloadUpdate(Updater.Release release) {
        final TextView updateStatus = findViewById(R.id.update_status);
        final AlertDialog progress = new AlertDialog.Builder(this)
                .setTitle(getString(R.string.update_dialog_title, release.version))
                .setMessage(R.string.update_downloading)
                // 允许关闭：下载在后台线程继续，卡住时用户不至于被弹窗困住。
                .setCancelable(true)
                .create();
        // 下载权在 Updater 里单飞；拿不到就不要再建一个永远等不到回调的进度框。
        boolean accepted = Updater.download(this, release, new Updater.Callback() {
            @Override public void onStatus(String message) {
                updateStatus.setText(message);
                if (progress.isShowing()) progress.setMessage(message);
            }

            @Override public void onChecked(Updater.Release ignored) {
                // 下载阶段不重复检查。
            }

            @Override public void onError(String message) {
                updateStatus.setText(getString(R.string.update_failed, message));
                dismissQuietly(progress);
                toast(message);
            }

            @Override public void onDownloaded(java.io.File apk) {
                updateStatus.setText(R.string.update_idle);
                dismissQuietly(progress);
                installDownloadedApk(apk);
            }
        });
        if (!accepted) {
            toast(R.string.update_download_busy);
            return;
        }
        progress.show();
    }

    private void dismissQuietly(AlertDialog dialog) {
        try {
            if (dialog.isShowing()) dialog.dismiss();
        } catch (RuntimeException ignored) {
            // 窗口已销毁：无需处理。
        }
    }

    /**
     * 镜像页窄屏布局修正：远控镜像直接加载桌面端构建产物，这里把容器查询隐藏的供应商导航改为顶部横滑栏，
     * 并让单行已添加模型与二级模型菜单在窄屏下折行/横滑，避免长模型名被挤成 0px。
     */
    private void injectMirrorNarrowLayoutFix(WebView view) {
        String css = "@media (max-width:767px){"
                + "[class*='provider-settings:grid-cols-'],[data-model-provider-split-panel]{"
                + "grid-template-columns:minmax(0,1fr)!important"
                + "}"
                + "[class*='provider-settings:block']{display:block!important}"
                + "[class*='provider-settings:hidden']{display:none!important}"
                + "[class*='provider-settings:block'] aside,[data-model-provider-navigation-scroll] aside{"
                + "display:flex!important;flex-direction:row!important;overflow-x:auto!important;"
                + "gap:6px!important;padding-bottom:6px!important"
                + "}"
                + "[data-model-provider-model-id]>div>div{"
                + "flex-wrap:wrap!important;row-gap:8px!important"
                + "}"
                + "[data-model-provider-model-id]>div>div>div:first-child{"
                + "flex:1 1 100%!important;width:100%!important;flex-wrap:wrap!important"
                + "}"
                + "[data-model-provider-model-id] [data-testid^='model-provider-model-input-']{"
                + "flex:1 1 100%!important;min-width:100%!important;max-width:100%!important;"
                + "display:block!important;overflow-x:auto!important;text-overflow:clip!important;"
                + "white-space:nowrap!important"
                + "}"
                + "[data-slot='dropdown-menu-sub-content']{"
                + "max-width:calc(100vw - 1.5rem)!important;"
                + "min-width:min(17rem,calc(100vw - 1.5rem))!important"
                + "}"
                + "}";
        String script = "(function(){"
                + "var id='lcode-mirror-narrow-fix';"
                + "var s=document.getElementById(id);"
                + "if(!s){s=document.createElement('style');s.id=id;(document.head||document.documentElement).appendChild(s);}"
                + "s.textContent=" + org.json.JSONObject.quote(css) + ";"
                + "return 'ok';"
                + "})();";
        try {
            view.evaluateJavascript(script, null);
        } catch (RuntimeException ignored) {
            // 页面正在销毁：下次 onPageFinished 会重新注入。
        }
    }

    private java.io.File agentLogFile() {
        java.io.File dir = new java.io.File(getFilesDir(), "home/.lcode/cli/log");
        java.io.File[] files = dir.listFiles((d, name) -> name.endsWith(".jsonl"));
        if (files == null || files.length == 0) return new java.io.File(dir, "missing.jsonl");
        java.util.Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        return files[0];
    }


    /**
     * 排障模式下把服务端与 Agent 日志复制到 external files，供 adb pull。
     * release 包没有 run-as 权限，不导出就无法读取真机上的真实错误。
     */
    private void exportDiagnostics() {
        new Thread(() -> {
            try {
                java.io.File out = new java.io.File(getExternalFilesDir(null), "diagnostics");
                //noinspection ResultOfMethodCallIgnored
                out.mkdirs();
                copyIfPresent(new java.io.File(getFilesDir(), "runtime.log"),
                        new java.io.File(out, "runtime.log"));
                copyIfPresent(agentLogFile(), new java.io.File(out, "agent.jsonl"));
                writePathFacts(new java.io.File(out, "paths.txt"));
            } catch (IOException | RuntimeException ignored) {
                // 导出失败不阻断启动；排障通道本就不是必需能力。
            }
        }, "lcode-diagnostics-export").start();
    }

    private static void copyIfPresent(java.io.File source, java.io.File target) throws IOException {
        if (source == null || !source.isFile()) return;
        try (java.io.InputStream input = new java.io.FileInputStream(source);
             java.io.OutputStream output = new java.io.FileOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
        }
    }

    /**
     * 记录 App、HOME、记忆目录的真实文件系统身份。
     * Android 上 /data/user/0 与 /data/data 互为别名，Node 的 realpath 结果取决于厂商实现；
     * 只凭日志里的一条 “must not be a symlink” 无法判断是哪一段路径触发的。
     */
    private void writePathFacts(java.io.File out) throws IOException {
        java.util.List<java.io.File> dirs = new java.util.ArrayList<>();
        dirs.add(getFilesDir());
        dirs.add(new java.io.File(getFilesDir(), "home"));
        dirs.add(new java.io.File(getFilesDir(), "home/.lcode"));
        dirs.add(new java.io.File(getFilesDir(), "home/.lcode/cli"));
        dirs.add(new java.io.File(getFilesDir(), "home/.lcode/cli/memories"));
        dirs.add(new java.io.File(getFilesDir(), "home/.lcode/cli/memories/projects"));
        StringBuilder builder = new StringBuilder();
        builder.append("packageName=").append(getPackageName()).append('\n');
        builder.append("preferredPort=").append(AndroidRuntime.PREFERRED_PORT).append('\n');
        builder.append("androidDataDir=").append(getDataDir().getAbsolutePath()).append('\n');
        builder.append("filesDir=").append(getFilesDir().getAbsolutePath()).append('\n');
        for (java.io.File dir : dirs) {
            builder.append(dir.getAbsolutePath())
                    .append(" exists=").append(dir.exists())
                    .append(" canonical=").append(canonicalOrSelf(dir))
                    .append('\n');
        }
        try (java.io.OutputStream output = new java.io.FileOutputStream(out)) {
            output.write(builder.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
    }

    private static String canonicalOrSelf(java.io.File file) {
        try {
            return file.getCanonicalPath();
        } catch (IOException | RuntimeException exception) {
            return "<error:" + exception.getClass().getSimpleName() + ">";
        }
    }

    private void startRuntime() {
        startRuntime(null);
    }

    /**
     * 唯一的本机运行时启动路径。回前台发现服务已死时也走这里，避免第二条
     * prepare/startServer 路径与用户点「打开工作区」并发拉起两个 Node 进程。
     * 已有启动在进行时只登记 {@code onReady}，不重复启动。
     */
    private void startRuntime(Runnable onReady) {
        if (starter != null || resetting) {
            if (onReady != null) afterRuntimeReady = onReady;
            return;
        }
        connectButton.setEnabled(false);
        if (homePanel.getVisibility() == View.VISIBLE) status.setText(R.string.starting_runtime);
        final int generation = resetGeneration;
        starter = new Thread(() -> {
            try {
                final int port = AndroidRuntime.prepareAndStartServer(this);
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed() || generation != resetGeneration) return;
                    activePort = port;
                    activeOrigin = new UrlPolicy.LocalOrigin(port);
                    connectButton.setEnabled(true);
                    scanButton.setEnabled(true);
                    previousOrigin.setText(getString(R.string.local_origin, activeOrigin.origin()));
                    status.setText(R.string.runtime_ready);
                    starter = null;
                    updateHomeActions();
                    Runnable ready = afterRuntimeReady;
                    afterRuntimeReady = null;
                    if (ready != null) ready.run();
                    // 远控已打开时仅初始化本机能力，不能覆盖用户的工作现场。
                    if (mirrorSessionHost != null) {
                        pendingRestore = null;
                        return;
                    }
                    // 首次使用仍停留选择页；只有此前确实进入过工作区才恢复一次。
                    if (pendingRestore != null) {
                        String target = RestorablePage.restore(activeOrigin, pendingRestore);
                        pendingRestore = null;
                        if (target != null) launchRuntime(target);
                    }
                });
            } catch (Exception exception) {
                final String message = exception.getMessage() == null
                        ? exception.getClass().getSimpleName() : exception.getMessage();
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed() || generation != resetGeneration) return;
                    starter = null;
                    afterRuntimeReady = null;
                    connectButton.setEnabled(true);
                    // 本机运行时失败不影响扫码：MIRROR 仍可直接打开，COPY 会提示重试。
                    scanButton.setEnabled(true);
                    if (mirrorSessionHost == null) {
                        status.setText(getString(R.string.runtime_failed, message));
                    } else {
                        // 本机能力降级不应拆除由 Worker 托管的远控会话。
                        android.util.Log.w("LemonCodeRuntime", "local runtime unavailable", exception);
                    }
                });
            }
        }, "lcode-runtime-start");
        starter.start();
    }

    private void configureInsets() {
        if (systemBarHelper == null) systemBarHelper = new SystemBarHelper(this);
        systemBarHelper.configureInsets(findViewById(R.id.root));
    }

    private void applyPageTheme(boolean light) {
        if (systemBarHelper == null) systemBarHelper = new SystemBarHelper(this);
        systemBarHelper.applyPageTheme(light, findViewById(R.id.root), findViewById(R.id.web_panel));
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void launchRuntime() {
        launchRuntime(null);
    }

    /**
     * initialUrl 为空时打开本机工作区；镜像配对链接与拷贝完成后的
     * `?task=` 页面由调用方传入，仍按同一套来源策略校验。
     */
    @SuppressLint("SetJavaScriptEnabled")
    private void launchRuntime(String initialUrl) {
        UrlPolicy.LocalOrigin origin = activeOrigin;
        if (origin == null && (initialUrl == null
                || UrlPolicy.localNavigation(null, mirrorSessionHost, initialUrl)
                        != UrlPolicy.Navigation.MIRROR)) {
            startRuntime();
            return;
        }
        String target = initialUrl == null ? origin.launchUrl() : initialUrl;
        UrlPolicy.Navigation action = UrlPolicy.localNavigation(origin, mirrorSessionHost, target);
        if (action != UrlPolicy.Navigation.IN_APP && action != UrlPolicy.Navigation.MIRROR) {
            toast(R.string.navigation_blocked);
            return;
        }
        // 模式或精确 host 变化时必须重建唯一 WebView，WebMessage 白名单不能沿用旧会话。
        String targetMirrorHost = action == UrlPolicy.Navigation.MIRROR ? mirrorHostOf(target) : null;
        if (action == UrlPolicy.Navigation.MIRROR && targetMirrorHost == null) {
            toast(R.string.navigation_blocked);
            return;
        }
        disposeWebView();
        // 每次重新加载页面都要重置文件选择器状态，避免残留拒绝。
        pickerInFlight = false;
        pendingFiles = null;
        fileOwner = null;
        mirrorSessionHost = targetMirrorHost;
        pendingMirrorRecovery = null;
        // 只有镜像页需要后台保活：本机工作区的会话跑在手机内部，进程被杀不影响电脑。
        // 首次页面加载仍处于前台。补拍只由 onPause/onStop 的真实后台边界启动，
        // 避免前台 startForegroundService 留下超时杀进程的待执行请求。
        MirrorKeepAliveService.stop(this);
        WebView view = new WebView(this);
        webView = view;
        // 前台服务据此向镜像页推送心跳拍点；本机工作区不需要，置空即停止注入。
        MirrorKeepAliveService.setTarget(mirrorSessionHost != null ? view : null);
        view.setSaveEnabled(false);
        view.setSaveFromParentEnabled(false);
        view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true); // 真实 React 客户端需要；不注册任何原生 JS 桥。
        settings.setDomStorageEnabled(true); // 客户端自身状态与会话草稿。
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(true);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
        // 本地运行时已由应用自己启动；Service Worker 不作为额外的代码加载通道。
        android.webkit.ServiceWorkerWebSettings serviceWorkerSettings =
                ServiceWorkerController.getInstance().getServiceWorkerWebSettings();
        serviceWorkerSettings.setAllowContentAccess(false);
        serviceWorkerSettings.setAllowFileAccess(false);
        serviceWorkerSettings.setBlockNetworkLoads(false);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            // 镜像页（远程控制）由 Worker 以 https 托管，来源不是本机回环；只注册本机
            // origin 会让该页面拿不到 window.lemonAndroid，任务通知在远控模式下永远发不出去。
            // 这里把镜像 host 也注册进白名单，由 LocalBridgePolicy 逐条命令再校验：
            // 只有 notify 允许来自镜像页，扫码/打开浏览器/主题等仍限本机。
            java.util.Set<String> bridgeOrigins = new java.util.LinkedHashSet<>();
            if (origin != null && mirrorSessionHost == null) bridgeOrigins.add(origin.origin());
            if (mirrorSessionHost != null) bridgeOrigins.add("https://" + mirrorSessionHost);
            WebViewCompat.addWebMessageListener(view, "lemonAndroid",
                    bridgeOrigins,
                    (source, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (source != webView || message.getType() != WebMessageCompat.TYPE_STRING) return;
                        String data = message.getData();
                        String command = LocalBridgePolicy.commandOf(data);
                        if (!LocalBridgePolicy.allows(origin, command, source.getUrl(),
                                String.valueOf(sourceOrigin), isMainFrame, mirrorSessionHost)) return;
                        // WebMessageListener 可能在 Binder 线程回调；原生 UI 操作统一切回主线程。
                        runOnUiThread(() -> {
                            if ("scan".equals(command)) startScan();
                            else if ("url".equals(command)) showRemoteUrlDialog();
                            else if ("open".equals(command)) openInBrowser(data);
                            else if ("theme".equals(command)) {
                                Boolean light = LocalBridgePolicy.themeIsLight(data);
                                if (light != null) applyPageTheme(light);
                            }
                            else if ("oauth-pending".equals(command)) deliverOAuthCallback();
                            else if ("oauth-ack".equals(command)) {
                                // 只清待发；保留已投递标记，避免同一页面内重复投递。
                                pendingOAuthCallback = null;
                            }
                            else TaskNotifications.post(this, NotificationPayload.parse(data));
                        });
                    });
        }
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView ignored, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                if ("http".equalsIgnoreCase(scheme) || "file".equalsIgnoreCase(scheme)
                        || "content".equalsIgnoreCase(scheme)) {
                    if (request.isForMainFrame()
                            && (origin == null || !origin.allows(request.getUrl().toString()))) {
                        return errorResponse(403, "Forbidden");
                    }
                }
                // 不要在这里把镜像页的主框架替换成 APK 内置的 index.html。
                // 实测会白屏（真机 READY=false）：内置界面依赖的启动前置条件
                // 与 Worker 托管的页面不同。镜像页保持原样加载。
                return null;
            }

            @Override public boolean shouldOverrideUrlLoading(WebView source, WebResourceRequest request) {
                if (source != webView) return true;
                return handleNavigation(request.getUrl().toString());
            }

            @Override public boolean shouldOverrideUrlLoading(WebView source, String url) {
                return source != webView || handleNavigation(url);
            }

            @Override public void onPageStarted(WebView source, String url, android.graphics.Bitmap icon) {
                if (source != webView) return;
                if (!UrlPolicy.isInApp(origin, mirrorSessionHost, url)) {
                    source.stopLoading();
                    failSession(source, R.string.navigation_blocked);
                    return;
                }
                if (!navigationMatchesSession(origin, url)) {
                    source.stopLoading();
                    source.post(() -> {
                        if (webView == source) launchRuntime(url);
                    });
                    return;
                }
                if (UrlPolicy.localNavigation(origin, mirrorSessionHost, url)
                        == UrlPolicy.Navigation.MIRROR) {
                    // 尽早包装；加载完成后再幂等确认，新 Worker 使用页面自身实现。
                    injectMirrorLivenessFallback(source);
                }
                // 新页面等于新 JS 上下文：允许同一条回调在这个页面上重新投递。
                pageGeneration += 1;
            }

            @Override public void onPageFinished(WebView source, String url) {
                if (source != webView) return;
                rememberPage(url);
                if (mirrorSessionHost != null) {
                    // 镜像页加载桌面构建产物，需要补窄屏供应商导航/模型列表样式与旧 Worker 探活。
                    injectMirrorNarrowLayoutFix(source);
                    injectMirrorLivenessFallback(source);
                    pendingMirrorRecovery = null;
                }
                // 冷启动时先到的授权回调在这里补发一次。
                deliverOAuthCallback();
            }

            @Override public void onReceivedSslError(WebView source, SslErrorHandler handler, SslError error) {
                handler.cancel();
                failSession(source, R.string.connection_error);
            }

            @Override public void onReceivedError(
                    WebView source, WebResourceRequest request, WebResourceError error) {
                if (source != webView || !request.isForMainFrame()) return;
                // 电梯/飞行模式/切网不是取消配对；保留 URL 与 LAST_PAGE，联网后原地恢复。
                if (mirrorSessionHost != null && UrlPolicy.localNavigation(origin, mirrorSessionHost,
                        request.getUrl().toString()) == UrlPolicy.Navigation.MIRROR) {
                    rememberPage(request.getUrl().toString());
                    pendingMirrorRecovery = request.getUrl().toString();
                    toast(R.string.mirror_offline);
                    return;
                }
                failSession(source, R.string.connection_error);
            }

            @Override public boolean onRenderProcessGone(WebView source, RenderProcessGoneDetail detail) {
                String currentUrl = source.getUrl();
                if (currentUrl != null && UrlPolicy.isInApp(activeOrigin, mirrorSessionHost, currentUrl)) {
                    if (mirrorSessionHost != null) pendingMirrorRecovery = currentUrl;
                    rememberPage(currentUrl);
                    String savedMirrorHost = mirrorSessionHost;
                    source.post(() -> {
                        if (webView == source) {
                            mirrorSessionHost = savedMirrorHost;
                            launchRuntime(currentUrl);
                        }
                    });
                    return true;
                }
                failSession(source, R.string.renderer_failed);
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView source, int progress) {
                if (source != webView) return;
                loadProgress.setProgress(progress);
                loadProgress.setVisibility(progress < 100 ? View.VISIBLE : View.GONE);
            }

            @Override public boolean onConsoleMessage(ConsoleMessage message) {
                return true; // 不把可能含路径或凭据的页面日志写入系统日志。
            }

            @Override public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }

            @Override public void onGeolocationPermissionsShowPrompt(
                    String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, false, false);
            }

            @Override public boolean onCreateWindow(WebView source, boolean dialog, boolean gesture, Message resultMsg) {
                // 页面脚本的 window.open / target=_blank 没有命中信息，只能靠一次性 WebView
                // 取得目标地址；拿到后按统一导航策略处理，绝不保留子窗口。
                if (source != webView || !(resultMsg.obj instanceof WebView.WebViewTransport)) {
                    toast(R.string.popup_unsupported);
                    return false;
                }
                final WebView probe = new WebView(MainActivity.this);
                probe.getSettings().setJavaScriptEnabled(false);
                probe.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        return dispatchPopup(view, request.getUrl().toString());
                    }

                    @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                        return dispatchPopup(view, url);
                    }
                });
                ((WebView.WebViewTransport) resultMsg.obj).setWebView(probe);
                resultMsg.sendToTarget();
                // 页面只 window.open 不真正导航时，同样要回收这个一次性 WebView。
                probe.postDelayed(() -> disposeProbe(probe), POPUP_PROBE_MS);
                return true;
            }

            @Override public boolean onShowFileChooser(
                    WebView source, ValueCallback<Uri[]> callback, FileChooserParams params) {
                return chooseFiles(source, callback, params);
            }
        });
        view.setDownloadListener((url, agent, disposition, type, length) -> toast(R.string.download_unsupported));
        webContainer.addView(view, new android.widget.FrameLayout.LayoutParams(
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                android.widget.FrameLayout.LayoutParams.MATCH_PARENT));
        homePanel.setVisibility(View.GONE);
        webPanel.setVisibility(View.VISIBLE);
        InputMethodManager input = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (input != null) input.hideSoftInputFromWindow(webView.getWindowToken(), 0);
        view.requestFocus();
        pendingRestore = null;
        rememberPage(target);
        view.loadUrl(target);
    }

    private static WebResourceResponse errorResponse(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason,
                java.util.Collections.singletonMap("Cache-Control", "no-store"),
                new java.io.ByteArrayInputStream(new byte[0]));
    }

    /**
     * {@code open <https-url>}：把页面发起的登录跳转交给系统浏览器。
     *
     * <p>页面脚本的 {@code window.open} 在 WebView 里拿不到目标地址，供应商授权、
     * MCP 授权和文档链接都会因此失败；这里改由原生处理，但仍走统一的导航策略，
     * 不绕过外部 HTTPS 的确认。
     */
    private void openInBrowser(String data) {
        String url = LocalBridgePolicy.openTarget(data);
        if (url == null) {
            toast(R.string.external_unavailable);
            return;
        }
        if (!handleNavigation(url) && webView != null) webView.loadUrl(url);
    }

    /** 弹窗目标地址统一按导航策略处理；一次性 WebView 用完立即销毁，不留子窗口。 */
    private boolean dispatchPopup(WebView probe, String url) {
        // window.open() 不带地址时先落 about:blank，随后脚本再改 location；
        // 这里不能回收也不能提示，交给回收定时器兜底。
        if (url == null || url.isEmpty() || "about:blank".equals(url)) {
            return true;
        }
        probe.post(() -> disposeProbe(probe));
        // 本机或镜像页面留在当前 WebView；外部 HTTPS 走统一确认与系统浏览器。
        if (!handleNavigation(url) && webView != null) webView.loadUrl(url);
        return true;
    }

    /** 一次性 WebView 用完即销毁；重复调用安全。 */
    private void disposeProbe(WebView probe) {
        try {
            probe.stopLoading();
            probe.setWebChromeClient(null);
            probe.setWebViewClient(new WebViewClient());
            probe.removeAllViews();
            probe.destroy();
        } catch (RuntimeException ignored) {
            // 已销毁或已脱离窗口时无需再处理。
        }
    }

    private static String mirrorHostOf(String url) {
        return UrlPolicy.httpsDefaultPortHost(url);
    }

    private boolean navigationMatchesSession(UrlPolicy.LocalOrigin origin, String url) {
        UrlPolicy.Navigation action = UrlPolicy.localNavigation(origin, mirrorSessionHost, url);
        if (action == UrlPolicy.Navigation.IN_APP) {
            return mirrorSessionHost == null;
        }
        if (action == UrlPolicy.Navigation.MIRROR) {
            String targetHost = mirrorHostOf(url);
            return mirrorSessionHost != null && targetHost != null
                    && mirrorSessionHost.equalsIgnoreCase(targetHost);
        }
        return false;
    }

    private boolean handleNavigation(String url) {
        // 页面内直接跳 lcode://oauth/callback 时同样要交给 OAuth 服务，
        // 不能按普通外链拦掉，否则内嵌授权页完成后结果会被丢弃。
        String oauthCallback = OAuthCallback.accept(url);
        if (oauthCallback != null) {
            pendingOAuthCallback = oauthCallback;
            deliverOAuthCallback();
            return true;
        }
        UrlPolicy.Navigation action = UrlPolicy.localNavigation(activeOrigin, mirrorSessionHost, url);
        if (action == UrlPolicy.Navigation.IN_APP || action == UrlPolicy.Navigation.MIRROR) {
            if (!navigationMatchesSession(activeOrigin, url)) {
                launchRuntime(url);
                return true;
            }
            return false;
        }
        if (action == UrlPolicy.Navigation.EXTERNAL_HTTPS) {
            Uri target = Uri.parse(url);
            String destination = "https://" + target.getHost()
                    + (target.getPort() == -1 ? "" : ":" + target.getPort());
            showPrompt(new AlertDialog.Builder(this).setTitle(R.string.external_title)
                    .setMessage(getString(R.string.external_message, destination))
                    .setNegativeButton(R.string.cancel, null)
                    .setPositiveButton(R.string.external_open, (dialog, which) -> {
                        if (UrlPolicy.localNavigation(activeOrigin, mirrorSessionHost, url)
                                != UrlPolicy.Navigation.EXTERNAL_HTTPS) return;
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, target)
                                    .addCategory(Intent.CATEGORY_BROWSABLE));
                        } catch (ActivityNotFoundException | SecurityException exception) {
                            toast(R.string.external_unavailable);
                        }
                    }));
        } else {
            toast(R.string.navigation_blocked);
        }
        return true;
    }

    private void showRemoteUrlDialog() {
        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI
                | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        input.setHint(R.string.remote_url_hint);
        input.setSingleLine(false);
        input.setMinLines(3);
        input.setMaxLines(6);
        input.setPadding(getResources().getDimensionPixelSize(R.dimen.space_standard),
                0, getResources().getDimensionPixelSize(R.dimen.space_standard), 0);
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle(R.string.remote_url_title)
                .setMessage(R.string.remote_url_message)
                .setView(input)
                .setNegativeButton(R.string.cancel, null)
                .setPositiveButton(R.string.remote_url_connect, null)
                .create();
        dialog.setOnShowListener(ignored -> {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                String value = input.getText().toString().trim();
                ScanPayload payload = ScanPayload.parse(value);
                if (payload.kind() == ScanPayload.Kind.UNKNOWN) {
                    input.setError(getString(R.string.remote_url_invalid));
                    input.requestFocus();
                    return;
                }
                // MIRROR 是 Worker 页面，不依赖本机 Node；只有 COPY 才需要本机回环端口。
                if (payload.kind() == ScanPayload.Kind.COPY
                        && (activeOrigin == null || activePort <= 0)) {
                    dialog.dismiss();
                    toast(R.string.scan_runtime_not_ready);
                    startRuntime();
                    return;
                }
                dialog.dismiss();
                handleScan(value);
            });
            input.requestFocus();
            dialog.getWindow().setSoftInputMode(
                    android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        });
        showPrompt(dialog);
    }

    private void startScan() {
        // 扫码本身不需要本机 Node；仅收到会话复制结果时才检查真实端口。
        startActivityForResult(new Intent(this, ScanActivity.class), SCAN_REQUEST);
    }

    /** 扫码结果只在这里分流；无法识别的内容不发起任何连接。 */
    private void handleScan(String value) {
        ScanPayload payload = ScanPayload.parse(value);
        if (payload.kind() == ScanPayload.Kind.UNKNOWN) {
            toast(R.string.scan_unknown);
            return;
        }
        if (payload.kind() == ScanPayload.Kind.MIRROR) {
            launchRuntime(payload.url());
            return;
        }
        startCopySync(payload);
    }

    private void startCopySync(ScanPayload payload) {
        if (resetting || activeOrigin == null || activePort <= 0) {
            toast(R.string.scan_runtime_not_ready);
            return;
        }
        if (syncing) return;
        syncing = true;
        scanButton.setEnabled(false);
        final int port = activePort;
        final int generation = resetGeneration;
        toast(R.string.scan_syncing);
        new Thread(() -> {
            try {
                String snapshot = CopyClient.fetch(payload);
                // 拉取后、导入前重新校验代际与端口：跨重置的旧快照不得写入新运行时。
                if (generation != resetGeneration || activePort != port) {
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        syncing = false;
                        scanButton.setEnabled(true);
                    });
                    return;
                }
                String sessionId = DeviceSyncClient.importSnapshot(port, snapshot);
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    syncing = false;
                    scanButton.setEnabled(true);
                    UrlPolicy.LocalOrigin current = activeOrigin;
                    if (generation != resetGeneration || activePort != port || current == null) {
                        return;
                    }
                    toast(R.string.sync_completed);
                    launchRuntime(current.launchUrl() + "?task=" + Uri.encode(sessionId));
                });
            } catch (CopyClient.SyncException exception) {
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    syncing = false;
                    scanButton.setEnabled(true);
                    if (generation != resetGeneration || activePort != port) return;
                    toast(messageFor(exception.failure()));
                });
            }
        }, "lcode-device-sync").start();
    }

    private static int messageFor(CopyClient.Failure failure) {
        switch (failure) {
            case EXPIRED:
                return R.string.sync_expired;
            case TOO_LARGE:
                return R.string.sync_too_large;
            case UNREACHABLE:
                return R.string.sync_unreachable;
            default:
                return R.string.sync_failed;
        }
    }

    private String mirrorSessionHost;

    private boolean isFileChooserSourceTrusted(String url) {
        return UrlPolicy.isTrustedFileChooserSource(activeOrigin, mirrorSessionHost, url);
    }

    private boolean chooseFiles(WebView source, ValueCallback<Uri[]> callback,
                                WebChromeClient.FileChooserParams params) {
        if (pickerInFlight || source != webView
                || !isFileChooserSourceTrusted(source.getUrl())
                || (params.getMode() != WebChromeClient.FileChooserParams.MODE_OPEN
                && params.getMode() != WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)) {
            callback.onReceiveValue(null);
            toast(R.string.upload_unavailable);
            return true;
        }
        cancelFileCallback();
        pendingFiles = callback;
        fileOwner = source;
        multipleFiles = params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multipleFiles);
        List<String> mimeTypes = new ArrayList<>();
        for (String accept : params.getAcceptTypes()) {
            if (accept == null) continue;
            for (String part : accept.split(",")) {
                String type = part.trim().toLowerCase(Locale.ROOT);
                if (type.startsWith(".")) {
                    type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
                }
                if (type != null && type.matches("[a-z0-9!#$&^_.+-]+/(?:[a-z0-9!#$&^_.+-]+|\\*)")) {
                    mimeTypes.add(type);
                }
            }
        }
        if (!mimeTypes.isEmpty() && mimeTypes.size() <= MAX_MIME_TYPES) {
            intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toArray(new String[0]));
        }
        try {
            pickerInFlight = true;
            startActivityForResult(intent, FILE_PICKER);
        } catch (ActivityNotFoundException | SecurityException exception) {
            pickerInFlight = false;
            cancelFileCallback();
            toast(R.string.upload_unavailable);
        }
        return true;
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == SCAN_REQUEST) {
            if (resultCode == RESULT_OK && data != null) {
                handleScan(data.getStringExtra(ScanActivity.EXTRA_RESULT));
            }
            return;
        }
        if (requestCode != FILE_PICKER) return;
        pickerInFlight = false;
        ValueCallback<Uri[]> callback = pendingFiles;
        WebView owner = fileOwner;
        pendingFiles = null;
        fileOwner = null;
        if (callback == null) return;
        if (resultCode != RESULT_OK || data == null || owner != webView
                || !isFileChooserSourceTrusted(owner.getUrl())) {
            callback.onReceiveValue(null);
            return;
        }
        Set<Uri> selected = new LinkedHashSet<>();
        ClipData clip = data.getClipData();
        boolean valid = true;
        if (clip != null) {
            if (clip.getItemCount() > MAX_UPLOAD_FILES) valid = false;
            else for (int index = 0; index < clip.getItemCount(); index++) {
                selected.add(clip.getItemAt(index).getUri());
            }
        } else if (data.getData() != null) {
            selected.add(data.getData());
        }
        if (selected.isEmpty() || (!multipleFiles && selected.size() > 1)) valid = false;
        for (Uri uri : selected) {
            if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null
                    || uri.getUserInfo() != null || uri.getFragment() != null) valid = false;
        }
        if (!valid) {
            callback.onReceiveValue(null);
            toast(R.string.upload_invalid);
        } else {
            callback.onReceiveValue(selected.toArray(new Uri[0]));
        }
    }

    private void cancelFileCallback() {
        if (pendingFiles != null) pendingFiles.onReceiveValue(null);
        pendingFiles = null;
        fileOwner = null;
    }

    private void updateHomeActions() {
        scanButton.setEnabled(true);
        resumeMirrorButton.setVisibility(
                RestorablePage.restore(null, preferences.getString(LAST_PAGE, null)) == null
                        ? View.GONE : View.VISIBLE);
    }

    /** 网络信号只驱动既有页面，不在原生层建立第二条 socket。 */
    private void registerNetworkRecovery() {
        ConnectivityManager manager = getSystemService(ConnectivityManager.class);
        if (manager == null || networkCallback != null) return;
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) {
                runOnUiThread(MainActivity.this::recoverMirrorAfterNetworkChange);
            }

            @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
                if (capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                        && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                    runOnUiThread(MainActivity.this::recoverMirrorAfterNetworkChange);
                }
            }

            @Override public void onLost(Network network) {
                runOnUiThread(() -> MirrorKeepAliveService.stop(MainActivity.this));
            }
        };
        try {
            manager.registerNetworkCallback(new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), networkCallback);
        } catch (RuntimeException ignored) {
            // ROM 拒绝注册时仍可依靠 onResume 与页面 online 事件恢复。
        }
    }

    private void recoverMirrorAfterNetworkChange() {
        WebView view = webView;
        if (mirrorSessionHost == null || view == null) {
            // 冷启动的网络回调早于页面创建：此时没有可恢复的页面。
            return;
        }
        // 前台断网后恢复只探活；后台补拍已由 onPause 负责，避免重复启动。
        if (hasWindowFocus()) MirrorKeepAliveService.stop(this);
        if (pendingMirrorRecovery != null
                && UrlPolicy.isInApp(activeOrigin, mirrorSessionHost, pendingMirrorRecovery)) {
            view.loadUrl(pendingMirrorRecovery);
        } else {
            view.evaluateJavascript(PROBE_SCRIPT, null);
        }
    }

    /**
     * 旧 Worker 页面兼容：仅包装本页 WebSocket 的入站活性，不读取或改写业务帧。
     * 新版 pairingSockets 导出探活钩子后，原生壳直接走该规范实现。
     */
    private void injectMirrorLivenessFallback(WebView view) {
        try {
            view.evaluateJavascript(MIRROR_LIVENESS_FALLBACK, null);
        } catch (RuntimeException ignored) {
            // 页面正在销毁：下一次 onPageFinished 重新注入。
        }
    }

    private void failSession(WebView source, int message) {
        runOnUiThread(() -> {
            if (!isDestroyed() && webView == source) {
                showHome();
                toast(message);
            }
        });
    }

    private void showHome() {
        if (prompt != null) prompt.dismiss();
        pendingRestore = null;
        pendingMirrorRecovery = null;
        // 返回首页不是取消配对，保留 MIRROR 地址供「恢复上次远控」使用。
        // 回首页可能发生在镜像页加载失败或渲染进程崩溃时：这里必须一并收掉保活服务，
        // 否则会留下常驻通知与 WakeLock，用户已离开远控却仍以为连接在保持。
        mirrorSessionHost = null;
        MirrorKeepAliveService.stop(this);
        disposeWebView();
        webPanel.setVisibility(View.GONE);
        homePanel.setVisibility(View.VISIBLE);
        updateHomeActions();
        if (starter != null) status.setText(R.string.starting_runtime);
        else status.setText(activeOrigin == null
                ? R.string.runtime_failed_hint : R.string.runtime_ready);
    }

    private void rememberPage(String url) {
        String record = RestorablePage.capture(activeOrigin, url);
        if (record == null) return;
        preferences.edit().putString(LAST_PAGE, record).apply();
        updateHomeActions();
    }

    private void disposeWebView() {
        cancelFileCallback();
        // 页面即将销毁：先断开保活服务的注入目标，避免它对已 destroy 的 WebView 求值。
        MirrorKeepAliveService.clearTarget();
        WebView old = webView;
        webView = null;
        if (old == null) return;
        old.stopLoading();
        old.setWebChromeClient(null);
        old.setWebViewClient(new WebViewClient());
        webContainer.removeView(old);
        old.clearHistory();
        old.removeAllViews();
        old.destroy();
    }

    private void navigateBack() {
        if (webView != null) {
            WebBackForwardList history = webView.copyBackForwardList();
            int previous = history.getCurrentIndex() - 1;
            if (previous >= 0 && UrlPolicy.isInApp(activeOrigin, mirrorSessionHost,
                    history.getItemAtIndex(previous).getUrl())) {
                cancelFileCallback();
                webView.goBack();
            } else if (mirrorSessionHost != null
                    || UrlPolicy.localNavigation(activeOrigin, mirrorSessionHost, webView.getUrl())
                            == UrlPolicy.Navigation.MIRROR) {
                // 关闭镜像页回到本机客户端；若本机运行时尚未就绪则退回首页并触发启动。
                if (activeOrigin != null) {
                    launchRuntime();
                } else {
                    showHome();
                    startRuntime();
                }
            } else {
                showHome();
            }
        } else {
            finish();
        }
    }

    @Override public void onBackPressed() {
        navigateBack();
    }

    private void confirmReset() {
        if (starter != null || syncing || resetting) {
            toast(R.string.runtime_busy);
            return;
        }
        showPrompt(new AlertDialog.Builder(this).setTitle(R.string.reset_title)
                .setMessage(R.string.reset_message)
                .setNegativeButton(R.string.cancel, null)
                .setPositiveButton(R.string.reset_confirm, (dialog, which) -> {
                    // 运行时启动、会话同步或重置正在进行时禁止并发删目录与写入竞争。
                    if (starter != null || syncing || resetting) {
                        toast(R.string.runtime_busy);
                        return;
                    }
                    resetting = true;
                    resetGeneration += 1;
                    disposeWebView();
                    CookieManager.getInstance().removeAllCookies(null);
                    WebStorage.getInstance().deleteAllData();
                    preferences.edit().clear().apply();
                    activeOrigin = null;
                    activePort = 0;
                    connectButton.setEnabled(false);
                    // 扫码与 MIRROR 不依赖本机 Node，重置期间保持可用。
                    scanButton.setEnabled(true);
                    resumeMirrorButton.setVisibility(View.GONE);
                    previousOrigin.setText(R.string.no_previous);
                    status.setText(R.string.starting_runtime);
                    // 修复主线程 ANR 与僵尸服务端残留：先在后台线程终止旧 Node 进程释放 SQLite 与端口，
                    // 再递归删除数百 MB 运行时/工作区目录，完成后切回主线程重新启动运行时。
                    final View forgetButton = findViewById(R.id.forget);
                    forgetButton.setEnabled(false);
                    new Thread(() -> {
                        AndroidRuntime.stopServer();
                        AndroidRuntime.deleteRecursively(new File(getFilesDir(), "data"));
                        AndroidRuntime.deleteRecursively(new File(getFilesDir(), "runtime"));
                        AndroidRuntime.deleteRecursively(new File(getFilesDir(), "workspace"));
                        runOnUiThread(() -> {
                            if (isFinishing() || isDestroyed()) return;
                            resetting = false;
                            forgetButton.setEnabled(true);
                            // 远控只依赖 Worker；清理完成后即可重新扫码，不等本机 Node。
                            scanButton.setEnabled(true);
                            startRuntime();
                        });
                    }, "lcode-runtime-reset").start();
                }));
    }

    private void showPrompt(AlertDialog.Builder builder) {
        showPrompt(builder.create());
    }

    private void showPrompt(AlertDialog next) {
        if (isFinishing() || isDestroyed()) return;
        if (prompt != null && prompt.isShowing()) return;
        prompt = next;
        next.setOnDismissListener(dialog -> {
            if (prompt == next) prompt = null;
        });
        next.show();
    }

    private void toast(int message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    @Override protected void onPause() {
        // 不能调用 webView.onPause()：它会暂停 JS 定时器。后台由服务按协议周期补拍，
        // 而非每 5s 轮询或永久持锁；Doze 允许 Worker 回收连接，回前台原页面恢复。
        if (!isFinishing() && webView != null && mirrorSessionHost != null) {
            MirrorKeepAliveService.start(this);
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        // 立刻结束前台可见页的后台服务，也取消尚未投递的补拍请求。
        MirrorKeepAliveService.stop(this);
        resumePendingInstall();
        WebView view = webView;
        if (view != null && mirrorSessionHost != null) {
            // 前台交给页面定时器，服务释放 WakeLock；恢复等待中的重连与 socket 探活。
            view.resumeTimers();
            view.evaluateJavascript(PROBE_SCRIPT, null);
        } else if (view != null) {
            // 本机工作区回前台时恢复 JS 定时器；仅当本机 Node 在后台被系统回收才静默拉起，
            // 并唤醒前端的原地 WebSocket 重连，不刷新 WebView 文档。
            view.resumeTimers();
            ensureLocalRuntimeOnResume(view);
        }
        // 回前台也检查一次（同样受 6 小时间隔约束），不必让用户专门跑回首页点按钮。
        autoCheckForUpdates();
    }

    private void ensureLocalRuntimeOnResume(WebView expectedView) {
        if (activeOrigin == null) return;
        new Thread(() -> {
            final UrlPolicy.LocalOrigin previous = activeOrigin;
            final int previousPort = activePort;
            if (!AndroidRuntime.isCurrentServerAlive()) {
                // 复用唯一启动路径；已有启动在进行时只登记唤醒回调。
                runOnUiThread(() -> startRuntime(() -> {
                    if (webView != expectedView || activeOrigin == null) return;
                    if (activePort != previousPort) {
                        // 系统回收后服务端可能换端口；旧 origin 已不可达，重载到新 origin，
                        // 但保留当前页面的 path/query，不把用户送回首页。
                        launchRuntime(UrlPolicy.rebaseLocalPage(
                                previous, activeOrigin, expectedView.getUrl()));
                        return;
                    }
                    wakeLocalPage(expectedView);
                }));
                return;
            }
            runOnUiThread(() -> wakeLocalPage(expectedView));
        }, "lcode-local-resume-check").start();
    }

    private void wakeLocalPage(WebView expectedView) {
        if (isFinishing() || isDestroyed() || webView != expectedView) return;
        expectedView.evaluateJavascript(LOCAL_WAKE_SCRIPT, null);
    }

    @Override protected void onDestroy() {
        if (prompt != null) prompt.dismiss();
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        if (networkCallback != null) {
            try {
                getSystemService(ConnectivityManager.class).unregisterNetworkCallback(networkCallback);
            } catch (RuntimeException ignored) {
                // Activity 销毁时网络服务可能已不可用。
            }
            networkCallback = null;
        }
        mirrorSessionHost = null;
        MirrorKeepAliveService.stop(this);
        disposeWebView();
        super.onDestroy();
    }
}
