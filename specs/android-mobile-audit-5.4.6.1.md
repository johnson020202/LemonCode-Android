# Android 5.4.6.1 审阅补充：保活、启动单飞与共享 UI 边界

本文件补充 `specs/android-shell-entry-and-boundary.md`，只记录该规范之外的收敛项；首页入口、扫码、更新、重置和端口重绑以该文件为准。

## 目标与范围

- 基线：`android-v5.4.6.1`。在不改变 MIRROR/COPY 协议、Host 所有权和远程控制语义的前提下，消除重复实现、只写不读状态和窄屏越界。
- 不删除用户可见能力；共享 UI 只修有明确证据的固定宽度/裁切，不凭猜测改布局。

## 规则

1. **保活生命周期唯一**：`onPause` 启动，`onResume` 与断网回调只 `stop`。删除与 `stop` 完全相同的 `pause()`，删除 `onStop` 的后台补启动；服务启动或 `startForeground` 被系统拒绝时窄捕获，不升级为崩溃。
2. **本机运行时启动单飞**：`startRuntime(Runnable onReady)` 是唯一启动路径；回前台发现服务已死时复用它，同一时刻最多一个 Node 启动线程。已有启动在进行时只登记一次唤醒回调，不再并发 `prepare + startServer`。
3. **删除只写不读状态与未使用 API**：`networkAvailable`、`Diagnostics` 的 payload 版 `sendTelegram`/`sendHttp` 重载、`Updater.SHA_SUFFIX`、`XiaomiFocus.islandName`。
4. **圆角裁剪只在根视图**：根视图已按设备圆角裁切；Web 容器位于状态栏安全区之下，二次裁切会切掉内容而不是屏幕角。
5. **共享 UI 手机边界**：
   - `AutomationEditView` 自定义重复弹窗：`w-[min(400px,calc(100vw-1rem))]` + `max-h-[calc(100dvh-2rem)]`。
   - `OnboardingDialog` 正文：`overflow-y-auto overscroll-contain` + `h-[calc(100dvh-6rem)]`，短屏可滚动到底。
   - `DataBaseDirControl`：`w-full max-w-[320px]`，窄屏不再强制 320px。
6. **远程控制双入口不是重复页面**：侧栏快捷弹框与设置页完整分区共用同一份 Main 状态与 `pairingUrl`，分别承担快捷连接与完整配置，保留两者。

## 不变量

1. 首页只保留一个「打开工作区」入口；扫码、恢复上次远控、检查更新、诊断上报、通知设置、清除数据全部保留。
2. 镜像保活仍只在镜像页进入后台时启动；本机工作区不启动前台服务。
3. 本机运行时同一时刻最多一个启动线程；成功后 `activeOrigin`、按钮状态与上次页面恢复行为不变。
4. 所有弹窗宽度不超过 `100vw`，正文在窄屏可滚动；桌面端断点与布局不变。
5. 远程控制不新增第二份房间状态或第二个 pairingUrl。

## 验收

- `pnpm typecheck`、`pnpm lint`、`pnpm architecture:check --changed`。
- Android `./gradlew testDebugUnitTest`，含 `HomeEntryContractTest` 锁定首页单入口。
- `node --test packages/ui/src/mobileDialogBounds.test.ts`。
- 真机/模拟器 360dp：打开「自动化 → 自定义重复」与「引导迁移」弹窗，确认无横向越界、正文可滚动到底；首页只显示一个「打开工作区」按钮。未连接物理手机时如实标注未执行，不用静态检查代替真机验收。
