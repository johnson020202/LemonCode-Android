# LemonCode Android 5.4.10 仓库审阅记录

目标：在独立 Android 审阅线上收敛可重现的移动端问题，不以 APK 构建成功推导桌面全功能兼容。审核输入为 `android-v5.4.6.1`（`88936e4`）、其直接审阅后继 `06ee68d` 的追踪树及 5.4.10 工作树。Android 默认版本由 [version.json](../apps/android/version.json) 定义；根 `package.json` 仍是上游客户端版本。

## 整树清点

用 Git 树遍历全部 **8,849 个追踪文件**（`06ee68d`）。下面第二列是追踪文件数，第三列是按扩展名及目录规则得到的**自有源码候选数**，包含构建、UI 样式、原生资源 XML 和 CI 声明；排除常见测试/fixture、类型声明、vendor、二进制和静态图片。它不是人工阅读行数，也不是许可证或依赖审计。子目录行是上级的子集，不重复累计。5.4.10 此轮新增、未被该提交跟踪的文件不混入基线计数；使用下面的差异命令列出。

| 范围                                   |          追踪 |  源码候选 |
| -------------------------------------- | ------------: | --------: |
| apps/android                           |            63 |        40 |
| apps/lcode-cli（含 18 个工作区子目录） |         2,277 |     1,903 |
| packages/client                        |            12 |         5 |
| packages/rpc                           |            23 |        20 |
| packages/services                      |           553 |       436 |
| packages/server                        |            56 |        51 |
| packages/desktop                       |         1,516 |       313 |
| packages/provider                      |            30 |        24 |
| packages/provider-node                 |            22 |        18 |
| packages/shared                        |           258 |       237 |
| packages/lcode-cua                     |            60 |        26 |
| packages/lcode-server-cli              |            47 |        45 |
| packages/model-option-map              |            11 |         8 |
| packages/formal-proof                  |             9 |         5 |
| packages/ui（`src` 有 38 个一级目录）  |         1,832 |     1,663 |
| ↳ settings / onboarding                |      264 / 22 |  246 / 19 |
| ↳ v4 / app-shell                       |      244 / 81 |  223 / 74 |
| packages/web                           |         1,287 |        26 |
| ↳ remote                               |             7 |         7 |
| .github（全部是工作流）                |             4 |         4 |
| scripts                                |           106 |        69 |
| ↳ scripts/android                      |            12 |         9 |
| docs / specs / third-party             | 17 / 87 / 219 | 0 / 0 / 0 |

复核（仓库根目录；可把 `06ee68d` 换成最终提交）：

```sh
git ls-tree -r --name-only 06ee68d | wc -l
git diff --name-status 88936e4
git ls-files --others --exclude-standard
git diff --name-status 06ee68d -- apps/lcode-cli packages/{client,rpc,services,server,desktop,provider,provider-node,shared,lcode-cua,lcode-server-cli,model-option-map,formal-proof}

python3 - <<'PY'
import re, subprocess
paths = subprocess.check_output(
    ["git", "ls-tree", "-rz", "--name-only", "06ee68d"]
).decode().rstrip("\0").split("\0")
extensions = re.compile(
    r"\.(?:[cm]?js|jsx|[cm]?ts|tsx|java|kt|kts|groovy|gradle|css|html|xml|sh|ps1|py|swift|rs|go|c|cpp|m|mm|h|hpp|ya?ml)$"
)
exclude = re.compile(
    r"(^|/)(?:test|tests|__tests__|fixtures|__fixtures__|mocks|__mocks__|testdata|androidTest|vendored|vendor|third-party|dist|node_modules)(/|$)"
    r"|(?:^|[.-])(?:test|spec|fixture)\.[^.]+$|\.d\.[cm]?ts$|^apps/lcode-cli/dependencies/"
)
groups = [
    *(f"apps/{p}" for p in ("android", "lcode-cli")),
    *(f"packages/{p}" for p in ("client", "rpc", "services", "server", "desktop", "provider",
       "provider-node", "shared", "lcode-cua", "lcode-server-cli", "model-option-map",
       "formal-proof", "ui", "ui/src/settings", "ui/src/onboarding", "ui/src/v4",
       "ui/src/app-shell", "web", "web/src/remote")),
    ".github", "scripts", "scripts/android", "docs", "specs", "third-party",
]
for group in groups:
    selected = [p for p in paths if p.startswith(group + "/")]
    print(group, len(selected), sum(bool(extensions.search(p) and not exclude.search(p)) for p in selected))
PY
```

## 跨端能力与所有权

| 检查面                     | 代码入口与保持的边界                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android 原生壳、扫码、更新 | [清单](../apps/android/app/src/main/AndroidManifest.xml)、`MainActivity`、`ScanActivity`、`ScanPayload`、`AndroidRuntime`、`Updater` 同在 `apps/android/app/src/main`。原生持有页面选择与运行时启动/恢复；本机服务保持回环绑定。扫码摄像头和相册是同一分流的不同输入；更新与普通下载不是同一权限或处理流程。应用内更新最终仍检查包名、签名和实际安装码。                                                                                                                                                                                           |
| 本机执行、桌面执行         | [HTTP 入口](../packages/server/src/entry-http.ts) 和 [stdio 入口](../packages/server/src/entry-stdio.ts) 分别服务对应宿主；[服务装配](../packages/services/src/node.ts)复用实际服务。Android 的 `scripts/android/runtime-entry.ts` 接入本机 HTTP bundle，不是新建 Agent 实现。Electron 的 [Host 入口](../packages/desktop/src/host/index.ts)、`desktopHostProcess.ts` 与 `desktopRemoteControlController.ts` 隔离窗口、Host 和配对职责；Android 不调用 Electron 窗口/嵌入浏览器能力。                                                              |
| 执行事实与传输             | CLI 的 [CommandInbox](../apps/lcode-cli/packages/bootstrap/src/lcode-protocol-v4/command-inbox.ts) 拥有已接收命令；`bootstrap`/ `core`/ `adapters` 是装配、运行时与工具适配层。[共享传输契约](../packages/shared/src/lcode-protocol-v4/transport.ts)区分连续与可重放交付。[`client`](../packages/client/src/index.ts) 将连接投影为服务接口，[`rpc`](../packages/rpc/src/index.ts) 管通道和序列化，不持有第二份会话。工作区 identity 优先于 path，远端同时保留会话身份。                                                                            |
| MIRROR 与 COPY             | [MobilePairingPage](../packages/web/src/remote/MobilePairingPage.tsx)、`MirrorSessionGate`、`pairingSockets` 管配对和重连代际。MIRROR 复用桌面既有 attachment，不在手机上开另一条 Agent 会话；快照/补缺属于可重放接收端和原所有者，Worker 与 Android 保活不持有会话队列。COPY 由 [DeviceSyncServer](../apps/lcode-cli/packages/bootstrap/src/device-sync/device-sync-server.ts) 提供一次性会话快照，手机 `CopyClient` 拉取后由 `DeviceSyncClient` 导入本机；不应拿它替代 MIRROR。                                                                  |
| Provider 与平台能力        | [provider](../packages/provider/src/index.ts) 解析注册表、账户与配置；[provider-node](../packages/provider-node/src/index.ts) 接 Node 持久化、缓存与内置配置；[model-option-map](../packages/model-option-map/src/index.ts) 计算模型选项，不复制设置状态。[平台能力合同](../packages/shared/src/platform.ts) 和 [Web 入口](../packages/web/src/main.tsx) 是共享 UI 可用性的基准。 `lcode-server-cli` 有独立 CLI 和包装入口；`lcode-cua` 有自身 broker/宿主适配；均不等于 Android 壳提供对应能力。 `formal-proof` 独立，不参与 Android 主运行路径。 |
| UI 与设置                  | `SettingsPage.tsx`、`settings/settingsPageConfig.ts` 决定分区与平台门禁；settings/onboarding、app-shell/WorkspaceHeader、v4/composer 分别负责配置、壳界面和对话展示。移动端布局和可滚动性变化不迁移状态、不改宿主能力。5.4.10 用浏览器 fixture 检查 15 个 Web 可见设置分区的外层内容宽度；未声称检查所有子页面、服务状态或桌面原生分区。                                                                                                                                                                                                           |
| 构建与发布                 | [构建](../.github/workflows/android-build.yml)、[发布](../.github/workflows/android-release.yml)、[上游同步](../.github/workflows/android-upstream-sync.yml) 以及 `scripts/android` 共享构建入口、锁定依赖和校验边界；桌面发布工作流独立。Debug 工件不是签名 Release。正式签名缺失须失败；上游自动合并冲突须中止，不推送冲突结果。                                                                                                                                                                                                                 |

## 真重复与应保留的区别

- **上一继承提交已处理**：原生首页两个同义本机打开动作合为一个；`pause/stop` 保活重复、`onStop` 后台重复启动、本机冷启/复活两套进程启动路径已收口。来源是 [5.4.8 审阅规范](../specs/android-v5.4.8-mobile-audit.md)，不作为本轮新增项。
- **本轮处理**：引导步骤顺序原在导航和侧栏双写，归并一个定义；短视口引导与导入改用可滚完整流程；Usage 错误整行不换行挤宽全页，已改完整换行，不能用隐藏错误换取不越界。Android 版本默认值由共同配置提供；CI 构建号、正式签名包版本和上游客户端版本仍不能混用。
- **保留**：桌面侧栏远控是快捷弹框，设置页远控是完整配置，两者共用 Main 配对房间与同一 URL；不删除任何一个。原生首页扫码和本机工作区扫码是面向不同入口的同一识别流程；复制配对链接及恢复已授权页面均不是再次扫码。
- **保留**：命令 shell 不等于交互 PTY；普通浏览器保存能力不等于 Android WebView 下载；受限消息桥不等于任意 native JS 接口。Plus 与原版安装不冲突，但两个兼容 OAuth scheme 并不独占。
- **文案和文档已校正**：原生首次启动停在选择页、同时准备本机运行时；清单注册首页与扫码两个 Activity；首页不再承诺本机终端（`scripts/android/build-runtime.mjs` 将 `node-pty` 设为 external）；原版与 Plus 不承诺 OAuth 完全隔离。面向用户集中在 [ANDROID.md](../ANDROID.md)，工程打包集中在 [apps/android/README.md](../apps/android/README.md)，签名及历史记录集中在 [docs/android-ci.md](android-ci.md)。CI 文档现在记录实际 cron `17 */6 * * *`（UTC 每六小时的第 17 分钟）。

- **打包去重**：共享前端仅装入运行时数据包中的 `server/www`，不再重复装入顶层 `assets/www`。`verify-apk.mjs` 检查实际服务读取的文件及其引用、摘要和源码映射，并拒绝顶层残留前端。

## 证据与不可推导项

- 程序化范围：Git 文件枚举和目标目录差异、例示入口/能力代码查证、`pnpm test:android`（收尾复跑 31 项通过）、`pnpm architecture:check --changed`、`node scripts/android/check-parity.mjs`。后者只比较 6 个合同文件指纹，基线明确标记 `fullFeatureParity: false`；架构检查只评估策略覆盖的边界，两者均不能证明所有模块行为正确。
- 全仓 `pnpm knip` 实跑报告 **134 个 unused files 候选**，含 benchmark、fixture 和生成文件。其结果受配置与入口发现影响，提示后续复核，不是删除清单；未据此删除源码。
- 共用界面的证据：`packages/web/test/mobile-settings-dialogs.test.mjs` 使用真实视图、隔离服务桩。Chrome 中 7 项通过（中英文、320px 窄屏、横屏/180px 矮视口、21px UI 字号；含迁移、外部技能导入、插件源添加、Usage 错误与动作）。独立设置导航探测中，生产 `SettingsPage` 的 Usage 横向溢出由 370px 降到 0；其他 14 个可见设置分区外层未溢出。Provider、Storage、Usage 等真实后端未由这个桩验证。
- 本轮验证没有覆盖所有硬件、设备场景或外部服务。未从本审阅推断：逐文件人工审阅、签名密钥实用、GitHub Release 已发布、覆盖安装和实际升级、实体相机、实体键盘、完整物理手机 MIRROR/COPY、厂商 ROM 行为、真实模型授权、通知和杀进程恢复。若全量构建/设备另有证据，应分别注明版本、设备与场景。

## 最终验收凭据

- **APK 来源与校验**：由干净提交 `2d014c310ea3defec03a17fdb323389cb14c4ff5` 构建；包名 `vin.lemon.android.plus`，版本 `5.4.10` / `5041000`，大小 152,471,788 字节，SHA-256 为 `c7054ed4ed7efd5765de1bbcf0929a035e0188f1087b019b79553e688777c490`。对照 5.4.6.1 APK 为 170,971,912 字节；两包均通过 APK Signature Scheme v2 验证，签名证书 SHA-256 同为 `618d76a2dbbb23c4ca79a0b4ce2129b5bdf9255042a37cb4c4967522e8d60c9a`。静态校验确认仅一份前端、126 个原生库、37 个入口资源引用。同签名是覆盖升级的前提之一，不代表本轮已实测覆盖安装。
- **验证结果**：Gradle JUnit 47/47、`lintDebug`、`pnpm typecheck`、`pnpm lint`、全仓架构检查通过；Node Android 31/31、移动端契约 24/24、Chromium 12/12。后续只补测试或证据的提交不属于该 APK 的构建输入，APK 来源以上述提交为准。
- **真机范围**：在 Xiaomi M2002J9E 用同源隔离包验证了本机运行时就绪、手动点击打开工作区，以及短视口下扫码控件可达。未覆盖真实远控会话或不同设备的系统键盘行为。
- **真机补测**：仪器测试原先错误地等待英文欢迎文字；纠正等待条件后，已在实际中文 WebView 验证欢迎页，并点击进入扫码 Activity。设备处于安全锁屏状态，退出扫码后 `MainActivity` 为 `STOPPED`；返回后的网址校验与系统软键盘不计为真机通过。
