# Android 5.4.7 运行时与共享 UI 硬化

本规范补充 `specs/android-shell-entry-and-boundary.md` 与 `specs/android-mobile-audit-5.4.6.1.md`，记录 5.4.6.1 审阅后确认的高置信问题。目标是不删除任何用户可见能力，收敛重复实现，并修复会导致数据损坏、假死、错误导航或手机界面越界的路径。

## 产品规则

1. **运行时生命周期串行**：`AndroidRuntime` 是唯一进程所有者。`prepare + startServer` 与 `stopServer` 的生命周期必须串行，锁内二次检查当前进程，禁止并发产生两个 Node 进程。`MainActivity.startRuntime(Runnable)` 仍是唯一 UI 启动入口。
2. **递归删除不跟随符号链接**：清理 runtime/data/workspace 时，符号链接只删除链接本身，不得递归进入链接目标。
3. **重置有代际边界**：重置开始即递增代际；旧同步任务在拉取后、导入前以及 UI 回调中都必须重新检查代际与运行时端口。运行时启动、会话同步或重置正在进行时禁止重置并给出明确提示。
4. **更新安装可恢复**：下载完成后的 APK 由 Activity 级状态持有。只有用户确实进入“安装未知应用”设置后才标记待恢复；从设置返回且权限已授予时自动继续同一个安装动作，取消权限弹窗不得触发自动安装，也不得要求重新下载。
5. **导航模式与页面一致**：本机/MIRROR 的实际主框架导航统一更新 `mirrorSessionHost`、保活目标、返回行为与附件信任。模式或精确 HTTPS host 变化时重建唯一 WebView，使 WebMessage 白名单与页面一致；MIRROR 会话内同 host 的 SPA 路径继续按 MIRROR 处理。MIRROR 附件能力只依赖精确 HTTPS host，不依赖本机 origin 是否存在。
6. **复制同步有绝对截止时间**：`CopyClient` 从连接开始到响应读完只有一个总 deadline；慢速滴流不能通过不断重置单次 read 超时长期挂起。
7. **失败语义准确**：本机服务端只有 Node 主服务日志明确出现 `listen EADDRINUSE` 且地址精确为 `127.0.0.1:<PREFERRED_PORT>` 时才回退随机端口；Agent、inspector 等内部组件的其他端口占用、无端口错误或只有 `address already in use` 都必须保留首个日志并直接失败。bundle、Node 或其它启动错误同样必须保留首个日志并直接失败。`LocalBridgePolicy.openTarget` 对无 scheme、相对地址和 scheme-relative 地址一律拒绝，不得抛 NPE。
8. **通知权限只请求一次**：是否已请求过由独立权限偏好持久化，不随清除本机数据而丢失；拒绝后不反复弹出系统请求，用户仍可从通知设置手动开启。
9. **构建产物 fail closed**：运行时核心二进制、`lib`、`etc`、`libexec` 或 APK manifest 的 `nodePath`/必需工具缺失时，构建或校验必须失败，不能静默产出不可用包。
10. **共享设置意图 latest-wins**：设置分区、Usage tab、插件 tab/origin/scope、模型供应商目标是一次原子意图。新意图完整覆盖旧意图；监听器消费事件时不得清除后来写入的意图。
11. **远控错误态可操作**：错误态“重试”在 `busy` 或无 mirror target 时禁用，无 target 时展示原因，不能出现可点击但 owner 静默返回的按钮。
12. **手机浮层与失败页可操作**：远控配对失败页在低高度/长错误下可滚动；附件详情支持触屏打开且宽度不超过视口；软键盘不得使底部输入区永久不可达。
13. **按需读取**：企业 Coding Plan 商品只在 Usage 分区读取；移除只写不读的刷新令牌。更新入口与更新弹窗共享同一份 release notes 本地化、日期格式化和有界缓存实现。
14. **发布校验真实**：Release workflow 校验 APK 内运行时与 shared web 产物，并用 `aapt dump badging` 核对实际 `versionName`/`versionCode`。tag 版本算法必须支持第四段且保持单调，不能把 `5.4.6.1` 算成低于当前安装包的版本。

## 状态所有者与事件顺序

```text
MainActivity.startRuntime
  → AndroidRuntime 生命周期锁
  → prepare + startServer（锁内二次检查）
  → activeProcess / activePort
  → MainActivity activeOrigin / WebView

重置
  → 检查 starter / syncing
  → resetGeneration++
  → stopServer → 删除本机数据 → startRuntime
  → 旧同步结果按 generation 丢弃

MIRROR 导航
  → UrlPolicy 判定
  → 更新 mirrorSessionHost / 保活目标 / 附件信任
  → WebView 加载

更新
  → 下载单飞 → 校验 SHA-256 → pendingInstallApk
  → 有权限：系统安装器
  → 无权限：系统设置 → onResume 权限已授予 → 同一个 pendingInstallApk

设置意图
  → setPendingSettingsSectionIntent 原子覆盖 sessionStorage
  → 同窗口事件携带完整 detail
  → SettingsPage 监听器应用 detail，不清除后续意图
```

## 不变量

- 不删除欢迎页、侧栏、设置页中任何现有用户可见入口；远控侧栏快捷弹窗与设置页完整分区继续并存。
- 不新增原生 JS 桥，不修改 MIRROR/COPY 协议，不引入第二份房间状态或第二个 pairingUrl。
- 不使用页面缩放规避 Web 越界；共享 UI 修改同时保持桌面布局与主题不变。
- 构建脚本不得吞掉核心输入缺失错误；APK 实际版本必须与发布 tag/输入一致。

## 构建与发布门禁

1. **运行时工具单一清单**：`fetch-runtime.mjs` 的包集合与 `build-runtime-package.mjs` 的必需二进制集合必须来自同一份真实 Termux 包清单。每个二进制都能由已抓取包提供，所有非 Android 系统动态库都能由已抓取包闭合；stable 源不存在的可选工具（如 `bfs`）不得列为必需。`verify-apk.mjs` 必须复用同一二进制集合。
2. **打包失败不破坏旧产物**：`package-runtime.mjs` 在删除或替换任何旧输出前，预检全部必需二进制、运行时目录、服务端/Agent/Web 输入和全部内置插件目录。新 `jniLibs` 与 `assets/runtime` 先写同文件系统临时目录，payload 与 manifest 全部成功后再替换；替换失败回滚，旧合法产物保持可构建。
3. **调试证书显式拒绝**：Release workflow 检出 `CN=Android Debug` 时必须执行 `exit 1`，不能依赖 `set -e` 对 `! grep` 的语义。
4. **版本编码无歧义**：tag 版本名匹配 `major.minor.patch[.hotfix]`，每段仅接受 `0` 或非零开头的十进制；第四段若存在必须大于 0。`5.4.6`、`5.4.6.0`、`05.4.6` 等碰撞或非规范输入必须拒绝。手动默认版本必须高于仓库当前默认版本，且手动 `versionCode` 必须高于最新已发布版本。
5. **版本名不作为 shell 源码插入**：`workflow_dispatch.version_name` 与解析后的版本名只能经 `env` 传入 `run:`，脚本引用 `"$VERSION_NAME"`；不得把 `${{ inputs.version_name }}` 或 `${{ steps.v.outputs.name }}` 直接插入 shell 脚本。

## 验收

1. `AndroidRuntime` 符号链接删除单测：链接目标内容保留，链接本身被删除。
2. 生命周期静态/单元测试：启动路径锁覆盖完整生命周期，锁内复用已存活进程；重置代际与同步互斥有测试。
3. `AndroidRuntime` 端口回退判定测试：仅 `listen EADDRINUSE` 且地址精确为首选回环端口时回退；其他端口、无端口和仅 `address already in use` 均不回退。
4. `CopyClient` 慢速响应测试：总 deadline 到期即失败，不因单次 read 未超过旧超时而永久等待。
5. `LocalBridgePolicy` 测试覆盖 `//host/path`、`/relative`、`https://user@host/` 与合法 HTTPS。
6. 共享 UI 测试覆盖远控错误态无 target、设置意图连续覆盖、低高度配对失败页和附件浮层宽度。
7. 运行时打包 fixture 测试覆盖缺失 node/lib/etc/libexec 与缺失 `nodePath` 必须失败。
8. `pnpm typecheck`、`pnpm lint`、`pnpm architecture:check --changed`、相关 UI 测试、Android `testDebugUnitTest lintDebug assembleDebug`、standalone 构建与 `verify-apk.mjs` 全部实际执行。
9. Release workflow 静态核对包含 `verify-apk.mjs` 与 `aapt dump badging` 版本断言；未实际触发的 GitHub Release 流程单列为未执行。
10. 真机覆盖首页、扫码、设置、聊天输入、模型选择、远控、弹窗在窄屏/横竖屏/手势与三键导航/软键盘下无越界、裁切、折叠且控件可点；未覆盖项如实列出。
