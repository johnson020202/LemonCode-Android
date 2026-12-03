# LemonCode Android

APK 内置 Node、LCode 本地服务端、Agent CLI 和共享 Web 界面。不连接电脑也能打开本机工作区；也可从原生首页扫码连接电脑。

## 下载

在 [Releases](https://github.com/johnson020202/LemonCode-Android/releases) 选择 `LemonCode-android-*-plus-arm64.apk`。本源码默认 Android 版本为 **5.4.10（5041000）**；源码版本不等于已发布版本。支持 arm64-v8a、Android 8.0（API 26）及以上。

默认安装为 **LemonCode Plus**（`vin.lemon.android.plus`），与原版 `vin.lemon.android` 使用不同的包名和私有数据目录。覆盖升级要求包名和签名相同且实际安装版本码递增；不要为升级先卸载旧包，卸载会清除其私有数据。

## 使用

- **本机工作区**：首次启动停留在原生首页，并在后台准备运行时。就绪后点击「打开工作区」，在设置里配置模型/账号。Agent、文件、Git 在手机上执行；**交互式本机终端未提供**。
- **远程控制（MIRROR）**：扫电脑「远程控制」生成的二维码，经桌面确认后操作该电脑的工作区。远控终端在电脑侧执行；连接不必等待手机本机运行时。重新打开 App 时可恢复已记录的有效页面，也可从首页选择继续上次远控。
- **会话同步（COPY）**：扫电脑为单条会话生成的「设备同步」二维码；手机经局域网一次性拉取快照，然后导入本机工作区。本机运行时尚未就绪时需等就绪后重试，不会开始远控。

首页还提供检查更新、通知设置、诊断上报和清除数据。普通网页下载/保存、桌面内嵌浏览器和 Computer Use 不属于 Android 本机能力。镜像后台保活不是系统杀进程后的常驻保证；不同 Android 版本和厂商的任务通知显示效果也可能不同。

## 构建与验证

- [Android 工程与运行边界](apps/android/README.md)
- [构建、签名与历史验证](docs/android-ci.md)
- [5.4.10 仓库审阅记录](docs/android-5.4.10-audit.md)

上游 LCode 与 Android 适配沿用 Apache-2.0。第三方组件见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
