# LemonCode Android

LemonCode 的 Android 客户端：**独立运行**为主，APK 内含 Node 运行时、上游本地服务端、Agent 与完整共享界面，不连接电脑也能用；同时支持**扫电脑上的二维码**进入两种协同模式——远程控制（在手机上直接操作电脑工作区）和会话同步（把电脑上的一条会话拉到本机继续）。

## 下载

**最新版本：** [Releases](https://github.com/johnson020202/LemonCode-Android/releases) → `LemonCode-android-*-arm64.apk`（当前对齐上游 LCode 5.4.6）

- 仅 arm64（几乎所有现代安卓手机），Android 8.0 及以上。
- 用固定密钥签名，后续版本可直接覆盖升级；卸载会清除本机会话数据。

## 使用

1. 安装 APK，打开后会先在手机内解包运行时（首次约 10–30 秒）。
2. 自动启动本机服务端并进入 LCode 界面。
3. 在设置里配置你自己的模型 Provider 与 API Key 即可开始对话、跑终端和改代码。
4. 可选：点首页「扫码连接电脑」，扫电脑上的
   - **远程控制二维码**（电脑侧栏底部「远程控制」入口生成）→ 加入电脑远控房间，手机上直接操作电脑工作区；
   - **设备同步二维码**（电脑设置里对单条会话生成）→ 把该会话快照一次性拉到本机继续。

独立运行时所有执行都发生在手机本地；远程控制走 Cloudflare Workers 隧道（默认 `https://code.lemon.vin`），配对凭据只出现在二维码 fragment；会话同步只在局域网发生。应用本机只监听 `127.0.0.1`，不开放局域网端口。

## 版本能力与支持

已实现：本机运行时、Agent 会话、终端、文件读写、Git、MCP/插件配置（含 v5.4.6 官方内置插件与 DeepSeek v4.1 / Z.ai / OpenAI / Anthropic 最新模型规则）、供应商批量导入与配置自动备份恢复、存储空间分类统计与安全清理、使用统计看板、常用提示词库、冷启动过渡动画、共享 UI、SAF 文件上传、扫码远程控制（MIRROR 端到端验证通过）、会话同步（COPY 端到端验证通过）、Xiaomi 焦点通知 / Android 16 Live Updates 任务进度、应用内检查更新。

**未实现**（不伪装为可用）：
- 文件下载与保存
- 内嵌浏览器与 Computer Use（依赖 Electron，Android 无等价实现）
- 后台常驻（进程被系统回收后需重开）
- x86 设备、Android 8.0 以下

## 从源码构建

见 [apps/android/README.md](apps/android/README.md) 与 [docs/android-ci.md](docs/android-ci.md)。

```sh
pnpm install --frozen-lockfile --ignore-scripts
export NODE_OPTIONS=--max-old-space-size=6144
node scripts/android/build-standalone.mjs
(cd apps/android && ./gradlew assembleRelease)   # 需要签名环境变量
```

## 自动更新构建

- `.github/workflows/android-upstream-sync.yml`：每 30 分钟检查上游 [lemon-casino/LemonCode](https://github.com/lemon-casino/LemonCode) main，普通合并保留 Android 适配；冲突即失败、不推送。
- `.github/workflows/android-build.yml`：每次 push 校验并构建 debug 包。
- `.github/workflows/android-release.yml`：打 `android-v*` tag 或手动触发，用仓库 Secrets 中的固定密钥签名并创建 Release。

运行时二进制来自 Termux 官方 apt 源，构建期逐包校验 SHA-256。

## 与原版软件双开共存说明

本分支默认产出共存优化包 `LemonCode Plus`（`applicationId = vin.lemon.android.plus`），可与原版 `LemonCode`（`vin.lemon.android`）在同一台手机上**同时安装、同时运行**且互不干扰：

- **独立安装与存储**：独立包名、桌面图标名称（`LemonCode Plus`）与私有数据目录，无需卸载原版，也不会触发签名冲突。
- **独立回环端口与进程所有权**：共存版默认监听 `127.0.0.1:31235`（原版为 `31234`），且严格校验子进程所有权，绝不串连到原版正在运行的本地服务端。
- **独立 Provider / OAuth / 热更新通道**：`FileProvider`、测试 `GalleryImageProvider`、OAuth 专属 scheme（`lcodeplus://oauth/callback`，同时兼容 `zcode://` 与 `lcode://`）及更新包后缀（`-plus-arm64.apk`）全面隔离。
- 如需切回原版包名构建，可在构建时传入 `ANDROID_APPLICATION_ID=vin.lemon.android`。

## 许可

上游 LCode 为 Apache-2.0；本仓库的 Android 适配沿用同一许可。第三方组件见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
