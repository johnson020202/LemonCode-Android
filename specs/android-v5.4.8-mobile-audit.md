# Android 5.4.8 独立移动端审阅

## 版本边界

- 本规范只对应 `refactor/android-v5.4.8-audit` 工作树，基线为 `android-v5.4.6.1`（`88936e4`），目标版本为 `5.4.8`、`versionCode=50408`。
- 5.4.7 分支的提交与未提交改动属于另一条独立版本线，不并入、不覆盖，也不以此工作树的状态作为本分支的验收依据。
- 不新增 tag、GitHub Release 或远端协议；只交付源码分支。

## 目标与范围

审阅 Android 原生壳、扫码页、首页与共享 UI 中会直接影响手机展示和操作的路径。只做可验证的收敛：删除重复入口与重复实现、合并同一职责的启动路径、修复窄屏越界和折叠。保留用户可见能力、远程控制语义、Host 所有权和页面恢复行为。

不把「侧栏快捷弹框」和「设置页完整分区」当成重复页面删除：前者是常驻快捷入口，后者是配置与安全设置的完整投影，两者共用同一份 Main 状态与 pairingUrl。本次只在文档中明确该边界。

## 决策记录

```text
owner: MainActivity 持有 Android 壳的页面/路由状态；URL 变换由 UrlPolicy 完成；socket 代际仍归页面的 MirrorSessionGate
command path: 用户入口/网络回调 → MainActivity → 唯一 startRuntime(onReady) → AndroidRuntime；页面只接收 URL 恢复/唤醒
derived views: 首页按钮、状态文本、上次页面地址从 activeOrigin/activePort/preferences 派生
ordering/idempotency: 运行时启动单飞；已有启动时只登记一次唤醒回调；成功后更新 origin 再执行回调
delivery: Android 本地页面保持现有 continuous 语义；远端 MIRROR 仍由页面重连，不在原生层新建 socket
contracts/spec/tests: android-shell-entry-and-boundary.md、本规范、HomeEntryContractTest、UrlPolicyTest、mobileDialogBounds.test.ts
```

## 审阅结论与处理

### 1. 重复入口：原生首页「重新打开本机工作区」

`connect` 与 `reconnect` 两个按钮同时可见、同时启用、点击后都调用无参 `launchRuntime()`，行为完全一致。保留「打开工作区」一个入口，删除 `reconnect` 按钮及其字段、监听和启停代码。无功能损失。

### 2. 重复实现：镜像保活停止

`MirrorKeepAliveService.pause()` 与 `stop()` 实现完全相同，`MainActivity.onResume()` 连续调用两次。删除 `pause()` 与重复调用，只保留 `stop()`。

### 3. 逻辑矛盾：`onStop` 再启动前台保活

`onPause` 已经启动保活；`onStop` 位于 Activity 不再可见之后，再从后台调用 `startService` 既冗余又可能触发后台启动限制。删除 `onStop` 中的启动分支，保留 `onPause` 的唯一启动边界。`start()` 对系统拒绝启动做窄捕获，页面自身心跳与回前台探活仍是兜底。

### 4. 两条本机运行时启动路径

`startRuntime()` 与 `ensureLocalRuntimeOnResume()` 各自执行 `prepare + startServer`，且只有前者受 `starter` 单飞保护。合并为 `startRuntime(Runnable onReady)`：同一时刻只允许一个启动线程；回前台检查发现服务已死时复用同一路径，并在就绪后唤醒页面。删除重复的 prepare/start 代码。

### 5. 无状态字段与未使用 API

- 删除只写不读的 `networkAvailable`。
- 删除 `Diagnostics` 中未被调用的 payload 版本 `sendTelegram` / `sendHttp` 重载。
- 删除未使用的 `Updater.SHA_SUFFIX`、`XiaomiFocus.islandName`。
- 删除重复的 WebView 圆角裁剪：根视图已经按设备圆角裁切，Web 容器在状态栏安全区之下，再裁一次只会切掉内容而不是屏幕角。

### 6. 手机边界与折叠

- `AutomationEditView` 自定义重复弹窗固定 `w-[400px]`，在 360dp 手机上横向越界；改为 `min(400px, calc(100vw - 1rem))`，高度使用 `dvh`。
- `OnboardingDialog` 正文区只有 `min-h-0 flex-1`、外层 `overflow-hidden`，窄屏步骤内容高于容器时被裁掉且无法滚动；正文改为可滚动，高度使用 `dvh`。
- `DataBaseDirControl` 固定 `w-[320px]` 在窄屏加内边距后可能越界；改为 `w-full max-w-[320px]`。

### 7. 独立版本号

`apps/android/app/build.gradle` 与 `scripts/android/build-web.mjs` 的默认 `versionName` 从 `5.4.6.1` 提升为 `5.4.8`，`versionCode` 保持 `50408`；对应脚本测试同步断言新版本。`package.json` 的上游应用版本与 Android APK 版本分开管理，不把工作区版本改写成 Android 构建版本。

## 不变量

1. 本机工作区入口仍只有一个，扫码连接电脑、恢复上次远控、检查更新、诊断上报、通知设置、清除数据全部保留。
2. 镜像保活仍只在镜像页进入后台时启动；本机工作区不启动前台服务。
3. 本机运行时同一时刻最多一个启动线程；启动成功后 `activeOrigin`、按钮状态与上次页面恢复行为不变。
4. 所有弹窗宽度不超过 `100vw`，正文在窄屏可滚动；桌面端布局与既有断点不变。
5. 远程控制的「侧栏快捷弹框 + 设置页完整分区」两个入口共用同一份状态，不新增第二份房间状态。
6. 不修改 5.4.7 分支或它的工作树。

## 验收

- Android 单元测试：`./gradlew clean testDebugUnitTest lintDebug assembleDebug`；首页入口契约测试断言只有一个本机工作区入口。
- 共享 UI：`pnpm typecheck`、`pnpm lint`、`pnpm architecture:check --changed`；移动端弹窗边界静态测试。
- 真机/模拟器：SDK 33 与 SDK 37 设备分别在 360dp 宽度、三键/手势导航下打开首页和扫码页，确认按钮不被系统栏遮挡；打开「自动化 → 自定义重复」与「引导迁移」弹窗，确认无横向越界、正文可滚动到底。
- 未连接物理手机时如实标注真机项未执行，不以静态检查代替真机验收。
