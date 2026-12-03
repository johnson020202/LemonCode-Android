# LemonCode Android 工程

安装、使用与产品能力见 [Android 用户指南](../../ANDROID.md)。本文件只维护打包、运行边界和本地构建入口。

## 运行结构

```text
APK（arm64-v8a）
├── jniLibs/arm64-v8a/lib*.so           Node、bash、Git、rg 等运行时二进制
└── assets/
    ├── runtime/runtime-payload.tar    本机服务端、Agent CLI、server/www、内置 Provider 配置
    └── runtime/runtime-manifest.json  链接表及 payload SHA-256
```

- 共享 Web 构建先暂存于 `.android-tools/web-assets/www`，再放进 payload 的 `server/www`。这是 APK 内唯一的前端副本；不会另打包顶层 `assets/www`。
- `MainActivity` 管理原生首页与 WebView；`ScanActivity` 负责相机和相册识别，`ScanPayload` 将结果分到 MIRROR、COPY 或拒绝。生成和解析二维码不要求使用同一前端。COPY 的桌面快照服务有独立局域网边界；手机的本机 HTTP 服务只监听回环。
- `AndroidRuntime` 校验并解包 payload，重建指向 `nativeLibraryDir` 的链接，运行 `node server/entry-http.mjs`。服务复用 `createLocalServices`，由随包 `lcode.cjs` 承载 Agent。Plus 优先 `127.0.0.1:31235`（原版 31234），不把另一进程的工作区当作本机服务。构建时可用 `ANDROID_APPLICATION_ID=vin.lemon.android` 选择原版包名。
- WebView 不使用通用 `addJavascriptInterface`。受限的 `lemonAndroid` 消息桥对 WebView 实例、来源、主框架及命令分别校验；APK 仅通过 SAF 选择和上传文件，不提供通用下载。更新 APK 走独立的校验与系统安装器流程。
- Plus 有自定义 `lcodeplus://oauth/callback`，但也兼容 `lcode://`、`zcode://`；内置授权请求使用 `zcode://oauth/callback`。两版同时安装不代表旧 scheme 可无歧义路由。MIRROR 页面和电脑通过 Worker 连接，不由 Android 重建桌面 Host。
- `node-pty` 不随本机服务打包。代码执行用的 shell 与交互终端是两条能力，前者存在不代表后者可用。

## 本地构建

工具链见 [mise.toml](../../mise.toml)（Node、pnpm）及 [CI 指南](../../docs/android-ci.md)（JDK 21、Android SDK 35）。Termux aarch64 包逐个校验 SHA-256。

从仓库根目录执行：

```sh
pnpm install --frozen-lockfile --ignore-scripts
export NODE_OPTIONS=--max-old-space-size=6144
node scripts/android/build-standalone.mjs
(cd apps/android && ./gradlew testDebugUnitTest lintDebug assembleDebug)
node scripts/android/verify-apk.mjs
```

Debug 产物：`apps/android/app/build/outputs/apk/debug/app-debug.apk`。正式包使用 `assembleRelease` 与可读的既有 keystore；缺签名或运行时产物时构建失败。版本、CI 发布规则和历史验证统一查阅 [CI 指南](../../docs/android-ci.md)；代码级范围和当前验证限制见 [5.4.10 审阅记录](../../docs/android-5.4.10-audit.md)。
