import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { resolve } from "node:path";
import { androidBuildVersion, resolveReleaseVersion } from "./version.mjs";

const root = resolve(import.meta.dirname, "../..");

test("upstream sync builds the merged SHA without relying on token-triggered push", async () => {
  const workflow = await readFile(
    resolve(root, ".github/workflows/android-upstream-sync.yml"),
    "utf8",
  );
  assert.match(workflow, /uses: \.\/\.github\/workflows\/android-build\.yml/u);
  assert.match(workflow, /source_ref: \$\{\{ needs\.sync\.outputs\.source_ref \}\}/u);
  assert.match(workflow, /git merge --abort/u);
  assert.doesNotMatch(workflow, /git push[^\n]*(?:--force| -f\b)/u);
});

test("build workflow keeps verification gates and does not publish releases", async () => {
  const workflow = await readFile(resolve(root, ".github/workflows/android-build.yml"), "utf8");
  for (const command of [
    "pnpm typecheck",
    "pnpm lint",
    "pnpm --dir packages/web test:mobile:contract",
    "pnpm --dir packages/web test:mobile:layout",
    "testDebugUnitTest lintDebug assembleDebug",
    "check-parity.mjs",
    "build-standalone.mjs",
    "verify-apk.mjs",
  ]) {
    assert.ok(workflow.includes(command), `Missing gate: ${command}`);
  }
  assert.match(workflow, /ANDROID_APPLICATION_ID: vin\.lemon\.android\.plus\.ci/u);
  assert.match(workflow, /ANDROID_OAUTH_SCHEME: lcodeplusci/u);
  assert.doesNotMatch(workflow, /continue-on-error|pull_request_target/u);
});

test("release workflow signs with repository secrets and never falls back to a debug key", async () => {
  const workflow = await readFile(resolve(root, ".github/workflows/android-release.yml"), "utf8");
  assert.ok(workflow.includes("secrets.ANDROID_KEYSTORE_BASE64"));
  assert.ok(workflow.includes("assembleRelease"));
  assert.ok(workflow.includes('node scripts/android/verify-apk.mjs "$apk"'));
  assert.match(workflow, /CN=Android Debug/u); // 断言显式拒绝 debug 证书
  assert.ok(workflow.includes("gh release create"));
  assert.ok(workflow.includes('--target "$GITHUB_SHA"'));
  // 创建 Release 需要 job 级 contents: write；顶层仍保持只读。
  assert.match(
    workflow,
    /jobs:\s*\n\s*release:[\s\S]{0,200}?permissions:[\s\S]{0,160}?contents: write/u,
  );
  assert.ok(
    workflow.includes("build-tools/*/apksigner"),
    "apksigner must resolve from SDK build-tools",
  );
  assert.doesNotMatch(workflow, /keytool -genkeypair/u);
});

test("standalone WebView keeps security boundaries", async () => {
  const activity = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/MainActivity.java"),
    "utf8",
  );
  // 只访问本机运行时 origin；无通用原生 JS 桥、无 TLS 忽略、不授予网页媒体权限。
  assert.match(activity, /UrlPolicy\.localNavigation\(activeOrigin, url\)/u);
  assert.ok(activity.includes("UrlPolicy.isInApp(origin, target)"));
  assert.ok(activity.includes("origin.allows(request.getUrl().toString())"));
  // 欢迎页仅允许受限命令消息，不允许任意网页或配对密钥进入原生层。
  assert.ok(activity.includes("WebViewFeature.WEB_MESSAGE_LISTENER"));
  assert.ok(activity.includes("LocalBridgePolicy.allows"));
  assert.ok(activity.includes("message.getType() != WebMessageCompat.TYPE_STRING"));
  assert.ok(activity.includes("handler.cancel();"));
  assert.ok(activity.includes("MIXED_CONTENT_NEVER_ALLOW"));
  assert.ok(activity.includes("request.deny();"));
  assert.doesNotMatch(activity, /\.addJavascriptInterface\(/u);
  assert.doesNotMatch(activity, /onReceivedSslError[\s\S]{0,200}proceed\(\)/u);
});

test("runtime is launched in-app and never falls back to a remote host", async () => {
  const runtime = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/AndroidRuntime.java"),
    "utf8",
  );
  assert.ok(runtime.includes("127.0.0.1"));
  assert.ok(runtime.includes("LCODE_AGENT_SERVER_COMMAND"));
  assert.ok(runtime.includes("nativeLibraryDir"));
  // 独立运行版本不应再出现桌面配对深链。
  assert.doesNotMatch(runtime, /\/p\/room/iu);
});

test("runtime ships CA certificates and feeds them to server and agent", async () => {
  // 回归：缺 CA 会让所有模型请求 TLS 失败；只设 SSL_CERT_FILE 无效，必须 NODE_EXTRA_CA_CERTS。
  const runtime = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/AndroidRuntime.java"),
    "utf8",
  );
  assert.ok(runtime.includes('put("NODE_EXTRA_CA_CERTS"'));
  // Agent 子进程会被 sanitizeLCodeRuntimeEnv 清掉 NODE_EXTRA_CA_CERTS，
  // 必须改用上游显式通道 LCODE_AGENT_CA_CERT（不在清洗名单内）。
  assert.ok(
    runtime.includes('put("LCODE_AGENT_CA_CERT"'),
    "agent must receive CA via LCODE_AGENT_CA_CERT",
  );
  assert.doesNotMatch(runtime, /put\("SSL_CERT_FILE"/u);

  const fetchRuntime = await readFile(resolve(root, "scripts/android/fetch-runtime.mjs"), "utf8");
  assert.ok(fetchRuntime.includes('"ca-certificates"'), "CA bundle must be a runtime package");

  const packager = await readFile(
    resolve(root, "scripts/android/build-runtime-package.mjs"),
    "utf8",
  );
  assert.ok(packager.includes('"etc"'), "etc/ (tls/cert.pem) must be included in the payload");
});

test("runtime relinks native libraries on every launch so upgrades survive", async () => {
  const runtime = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/AndroidRuntime.java"),
    "utf8",
  );
  // 覆盖安装会更换 nativeLibraryDir，旧链接指向已删除目录；必须重建，且断链要用 lstat 检测。
  assert.match(runtime, /if \(reusable\)[\s\S]{0,220}linkNativeLibraries/u);
  assert.ok(runtime.includes("Os.lstat"));
  assert.doesNotMatch(runtime, /if \(target\.exists\(\)/u);
});

test("agent runs as node with provider paths, never as an executable script", async () => {
  const runtime = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/AndroidRuntime.java"),
    "utf8",
  );
  // Android 10+ 禁止从应用数据目录执行脚本，.sh 包装器会 spawn EACCES。
  assert.match(runtime, /LCODE_AGENT_SERVER_COMMAND", node\.getAbsolutePath\(\)/u);
  assert.ok(runtime.includes("app-server"), "agent args must include app-server");
  assert.ok(runtime.includes("LCODE_BUILTIN_PROVIDER_CONFIG_FILE"));
  assert.ok(runtime.includes("LCODE_PERSONAL_PROVIDER_CONFIG_FILE"));

  const packager = await readFile(resolve(root, "scripts/android/package-runtime.mjs"), "utf8");
  assert.doesNotMatch(packager, /agent-wrapper\.sh/u);
});

test("in-app updater ships safe versioning, checksums and FileProvider install", async () => {
  const updater = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/Updater.java"),
    "utf8",
  );
  // 必须校验发布摘要，且只接受本仓库 HTTPS 资产域名。
  assert.ok(updater.includes("SHA-256"));
  assert.ok(updater.includes("isTrustedReleaseUrl"));
  // Android 7+ 不允许 file:// 安装 Intent。
  assert.ok(updater.includes("FileProvider.getUriForFile"));
  assert.doesNotMatch(updater, /Uri\.fromFile/);

  const manifest = await readFile(
    resolve(root, "apps/android/app/src/main/AndroidManifest.xml"),
    "utf8",
  );
  assert.ok(manifest.includes("REQUEST_INSTALL_PACKAGES"));
  assert.ok(manifest.includes("androidx.core.content.FileProvider"));

  const version = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/AppVersion.java"),
    "utf8",
  );
  assert.ok(version.includes("isNewer"), "numeric version compare, not string compare");
});

test("mirror cold start, recovery and power policy keep their ownership boundaries", async () => {
  const activity = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/MainActivity.java"),
    "utf8",
  );
  assert.ok(activity.includes("RestorablePage.restore(null, pendingRestore)"));
  assert.ok(activity.includes("registerNetworkRecovery()"));
  assert.ok(activity.includes("NetworkCapabilities.NET_CAPABILITY_VALIDATED"));
  assert.ok(activity.includes("injectMirrorLivenessFallback"));
  assert.match(
    activity,
    /if \(mirrorSessionHost == null \|\| view == null\) \{[\s\S]*?return;\s*\}/u,
  );
  assert.doesNotMatch(
    activity,
    /networkAvailable/u,
    "network callbacks must not keep a second availability flag",
  );
  assert.ok(activity.includes("if (hasWindowFocus()) MirrorKeepAliveService.stop(this);"));
  assert.ok(
    activity.includes("private void startRuntime(Runnable onReady)"),
    "local runtime must have one launch path",
  );
  assert.match(activity, /ensureLocalRuntimeOnResume[\s\S]*?startRuntime\(\(\) ->/u);
  const launch = activity.slice(
    activity.indexOf("private void launchRuntime(String initialUrl)"),
    activity.indexOf("private void startRuntime()"),
  );
  const recovery = activity.slice(
    activity.indexOf("private void recoverMirrorAfterNetworkChange()"),
    activity.indexOf("private void injectMirrorLivenessFallback("),
  );
  assert.doesNotMatch(
    launch,
    /MirrorKeepAliveService\.start\(/u,
    "foreground page creation must not schedule a foreground service",
  );
  assert.doesNotMatch(
    recovery,
    /MirrorKeepAliveService\.start\(/u,
    "network callbacks must never start a foreground service",
  );
  const pause = activity.slice(
    activity.indexOf("protected void onPause()"),
    activity.indexOf("protected void onResume()"),
  );
  assert.match(pause, /!isFinishing\(\) && webView != null && mirrorSessionHost != null/u);
  assert.ok(pause.includes("MirrorKeepAliveService.start(this)"));
  assert.doesNotMatch(
    activity,
    /protected void onStop\(\)/u,
    "background keep-alive starts only at onPause",
  );
  assert.doesNotMatch(
    activity,
    /MirrorKeepAliveService\.pause/u,
    "pause and stop had identical implementations",
  );
  assert.match(
    activity,
    /protected void onResume\(\) \{\s+super\.onResume\(\);\s+\/\/[^\n]+\s+MirrorKeepAliveService\.stop\(this\);/u,
  );
  assert.ok(activity.includes("if (source != webView || !request.isForMainFrame()) return;"));
  assert.doesNotMatch(
    activity,
    /scanButton\.setEnabled/u,
    "scan stays available without the local runtime",
  );
  assert.match(activity, /private void startScan\(\) \{\s+\/\/[^\n]+\s+startActivityForResult/u);
  assert.doesNotMatch(activity, /(?<![\w*.\s])webView\.onPause\(\)/u);
  const keepAlive = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/MirrorKeepAliveService.java"),
    "utf8",
  );
  assert.match(keepAlive, /TICK_INTERVAL_MS = 30_000L/u);
  assert.ok(
    keepAlive.includes("context.startService(new Intent(context, MirrorKeepAliveService.class))"),
  );
  assert.doesNotMatch(
    keepAlive,
    /startForegroundService\(/u,
    "visible background-boundary handoff must not schedule a foreground-service timeout",
  );
  assert.match(keepAlive, /WAKELOCK_LEASE_MS = 10_000L/u);
  assert.ok(keepAlive.includes("power.isDeviceIdleMode()"));
  assert.doesNotMatch(
    keepAlive,
    /static void pause\(Context context\)/u,
    "pause duplicated stopService",
  );
  assert.doesNotMatch(keepAlive, /4L \* 60L \* 60L/u);
  assert.doesNotMatch(keepAlive, /resumeTimers\(\)/u);
});

test("coexist build isolates package id, loopback port, test provider, and release updater suffix", async () => {
  const gradle = await readFile(resolve(root, "apps/android/app/build.gradle"), "utf8");
  assert.match(gradle, /vin\.lemon\.android\.plus/u);
  assert.ok(gradle.includes("PREFERRED_SERVER_PORT"));
  assert.ok(gradle.includes("UPDATE_ASSET_SUFFIX"));
  assert.ok(gradle.includes("OAUTH_SCHEME"));
  assert.match(gradle, /rootProject.file\('version.json'\)/u);
  assert.deepEqual(androidBuildVersion({}), { versionName: "5.4.10", versionCode: 5041000 });

  const testManifest = await readFile(
    resolve(root, "apps/android/app/src/androidTest/AndroidManifest.xml"),
    "utf8",
  );
  assert.ok(testManifest.includes("${applicationId}.gallery"));
  assert.doesNotMatch(testManifest, /vin\.lemon\.android\.test\.gallery/u);

  const runtime = await readFile(
    resolve(root, "apps/android/app/src/main/java/vin/lemon/android/AndroidRuntime.java"),
    "utf8",
  );
  // 严禁在首选端口启动失败后盲连未知进程占用的回环端口（防止连到原版 App 服务端）
  assert.doesNotMatch(runtime, /awaitServerQuietly\(PREFERRED_PORT\)/u);
  assert.ok(runtime.includes("stopServer()"));
});

test("native scan controls use a scroll viewport and avoid system bars and display cutouts", async () => {
  const source = "apps/android/app/src/main";
  const layout = await readFile(resolve(root, source, "res/layout/activity_scan.xml"), "utf8");
  assert.match(
    layout,
    /<ScrollView[\s\S]*?@\+id\/scan_controls[\s\S]*?@\+id\/scan_gallery[\s\S]*?@\+id\/scan_cancel[\s\S]*?<\/ScrollView>/u,
  );
  const scanner = await readFile(
    resolve(root, source, "java/vin/lemon/android/ScanActivity.java"),
    "utf8",
  );
  assert.match(scanner, /WindowInsets.Type.systemBars\(\) \| WindowInsets.Type.displayCutout\(\)/u);
  assert.match(scanner, /controls.setPadding\(safe.left, safe.top, safe.right, safe.bottom\)/u);
});

test("native update checks and runtime reset respect operation admission", async () => {
  const source = "apps/android/app/src/main/java/vin/lemon/android";
  const activity = await readFile(resolve(root, source, "MainActivity.java"), "utf8");
  const updater = await readFile(resolve(root, source, "Updater.java"), "utf8");
  assert.match(updater, /static boolean check\(Activity activity, Callback callback\)/u);
  assert.match(updater, /if \(!CHECK_IN_FLIGHT.compareAndSet\(false, true\)\) return false;/u);
  assert.match(activity, /boolean accepted = Updater.check\(/u);
  assert.equal(activity.match(/autoCheckForUpdates\(\);/gu)?.length, 1);
  const check = activity.slice(
    activity.indexOf("private void checkForUpdates("),
    activity.indexOf("private void showUpdateDialog("),
  );
  assert.doesNotMatch(check, /BuildConfig.DEBUG/u);
  assert.match(check, /BuildConfig.APPLICATION_ID/u);
  assert.match(updater, /GET_SIGNING_CERTIFICATES/u);
  assert.match(updater, /getApkContentsSigners/u);
  assert.match(updater, /isCompatibleArchive\(/u);
  assert.match(activity, /if \(accepted\) updateStatus.setText\(R.string.update_checking\);/u);
  assert.match(activity, /if \(starter != null \|\| syncing \|\| resettingRuntime\)/u);
  assert.match(
    activity,
    /private void startRuntime\(Runnable onReady\) \{\s+if \(resettingRuntime\) return;/u,
  );
});

test("relative Android release ordering preserves revision and supports the coexist upgrade", () => {
  const tag = (name) => resolveReleaseVersion({ GITHUB_EVENT_NAME: "push", GITHUB_REF_NAME: name });
  assert.deepEqual(tag("android-v5.4.6.1"), { versionName: "5.4.6.1", versionCode: 5040601 });
  const v549 = tag("android-v5.4.9");
  const v5410 = tag("android-v5.4.10");
  assert.equal(v549.versionCode, 5040900);
  assert.ok(v5410.versionCode > v549.versionCode);
  assert.deepEqual(v5410, androidBuildVersion({}));
  assert.equal(tag("android-v2100.0.0").versionCode, 2100000000);
  for (const invalid of [
    "v5.4.10",
    "android-v5.4",
    "android-v5.4.010",
    "android-v5.4.6.0",
    "android-v5.4.6.01",
    "android-v5.4.10.100",
    "android-v5.100.10",
    "android-v2100.0.1",
    "android-v0.0.0",
    "android-v5.4.10\n",
  ])
    assert.throws(() => tag(invalid), /Android version/u);
});

test("manual release keeps its explicit version code even when dispatch selects a tag ref", () => {
  const manual = (versionName, versionCode) =>
    resolveReleaseVersion({
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_REF_TYPE: "tag",
      GITHUB_REF_NAME: "android-v5.4.9",
      INPUT_NAME: versionName,
      INPUT_CODE: versionCode,
    });
  assert.deepEqual(manual("", ""), androidBuildVersion({}));
  assert.deepEqual(manual("5.4.10", "5041001"), { versionName: "5.4.10", versionCode: 5041001 });
  assert.throws(() => manual("5.4.10", ""), /both/u);
  assert.throws(() => manual("5.4.10$(id)", "5041001"), /Android version/u);
  for (const invalid of ["0", "01", "-1", "2100000001", "1e3"]) {
    assert.throws(() => manual("5.4.10", invalid), /ANDROID_VERSION_CODE/u);
  }
  assert.deepEqual(
    androidBuildVersion({
      ANDROID_VERSION_NAME: "5.4.10-android",
      ANDROID_VERSION_CODE: "90000000",
    }),
    { versionName: "5.4.10-android", versionCode: 90000000 },
  );
});
