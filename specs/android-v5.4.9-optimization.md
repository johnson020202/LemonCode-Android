# Android v5.4.9 独立审计优化（分支更新）

## 目标与范围

本分支（`refactor/android-v5.4.9-optimization`，基线 `88936e4` = tag `android-v5.4.6.1`）对整仓做一次独立审计并落地优化：逻辑矛盾、简单需求复杂完成、多余赘述、重复的功能入口/页面展示；UI 不超出手机边界、不折叠；所有功能不丢失。

- 交付形态为**分支更新 + 真机测试发布**（2026-12-03 起）：默认版本对齐为 `versionName=5.4.9`、`versionCode=5040900`（5|04|09|00，与设备既有共存链 5.4.7 的 5040700 同格式且更大，保证可在既有安装上覆盖升级）；以调试签名出包并发布 GitHub Release `android-v5.4.9`（手工上传，SHA-256 对照）。
- 版本号为该对话框独立工作线，不沿用、不合并其它对话（5.4.7 / 5.4.8 等）的成果与版本结论。

## 审计覆盖（本轮实际扫描面）

1. **原生 Android 壳**：`activity_main.xml` / `activity_scan.xml` 宽度全部 `match_parent`（无固定宽度越界）；`MainActivity` 首页状态机与按钮接线；`res/values/strings.xml` 全量引用审计（`android:text` + `R.string.*`，main/test 双面）。
2. **共享 UI（`packages/ui`）**：全部 `w-[…px]` / `min-w-[…px]` / `max-w-[…px]` 站点逐项判定：
   - 对话框统一经 `DialogContent` 基座 `w-full max-w-[calc(100%-2rem)]` 收敛（含 `AutomationEditView` 自定义重复弹窗 `w-[400px]`、markdown 表格弹窗 `w-max max-w-[calc(100vw-2rem)]`，`max-width` 恒生效）；
   - 最小宽度大表/提交图（`GitGraphPane min-w-[760px]`、`OffPeakHistoryTab` 表格）均位于 `overflow-x-auto` 容器内，滚动发生在容器内部而非页面；
   - 下拉菜单浮层（160–190px）小于任何手机宽度，Radix 自带碰撞翻转；
   - 设置行控制列 `min-w-0 max-w-full flex-wrap`，固定宽度子项可收缩（`DataBaseDirControl w-[320px]` 等）。
     对照既有窄屏回归（`mobileSettingsLayout.test.tsx`、`ModelConfigSelect.mobile.test.tsx` 等），**未发现新的越界点**。
3. **重复入口盘点**：原生首页、欢迎页（WelcomeScreen）、侧栏底部、设置分区（`settingsPageConfig` 19 个分区）、对话框入口逐项核对——除下述「原生首页」外未发现同层重复；不同层级的合理入口（原生首页扫码 / 侧栏快捷 / 设置管理）保留。
4. **`scripts/android` 版本默认值站点**：`build.gradle`、`build-web.mjs`、`ci.test.mjs` 三处，统一同步。

## 决策与修复

1. **原生首页工作区入口唯一化（重复入口 + 启用时机不对称）**
   - 证据：`connect`（打开工作区）与 `reconnect`（重新打开本机工作区）监听器均为 `launchRuntime()`，同一处理路径；两者启用时机却不对称——运行时失败路径只恢复 `connect` 的可用态（`MainActivity.startRuntime` 失败分支）。
   - 修复：删除 `reconnect` 按钮与对应字符串，保留 `connectButton` 单一入口，并移除字段 / `findViewById` / 监听器 / 成功启用 / 重置禁用共 5 处残余接线。
   - 功能不丢：重新打开即 `launchRuntime()` 打开本机工作区根路径，与保留按钮行为完全一致；`resume_mirror`（恢复上次远程控制）与扫码入口不受影响。
2. **无引用字符串清理（多余赘述）**：删除 10 个全仓零引用字符串——`scan_ok`、`scan_camera_required_title`、`scan_camera_required_message`、`reconnect`、`bundle_missing`、`bundle_ready`、`home`、`metadata_unavailable`、`metadata`、`update_install`。
3. **版本对齐（独立工作线）**：默认值 `5.4.9` / `5040900`（须大于设备既有共存包 5.4.7 的 5040700，否则覆盖升级被拒）；`ci.test.mjs` 断言同步，并新增「原生首页唯一入口 + 清理清单不得回流」回归断言。

## 所有者与不变量

- `MainActivity.launchRuntime()` 是进入本机工作区的唯一路径；不再存在第二个同功能按钮或标志位。
- `activeOrigin` 仍由 `startRuntime()` 唯一写入；工作区入口的启用/禁用只保留一组（运行时成功 / 失败 / 数据重置三条路径）。

```mermaid
flowchart LR
  A[首页「打开工作区」] --> L[launchRuntime()] --> O[activeOrigin.launchUrl()] --> W[WebView 工作区]
  R[「恢复上次远程控制」] --> P[RestorablePage.restore LAST_PAGE] --> W
```

## 验收

- `node --test scripts/android/ci.test.mjs`：通过（版本断言 + 唯一入口 + 清理清单回归）。
- `pnpm typecheck`、`pnpm lint`、`pnpm architecture:check --changed`：实际执行并如实报告。
- Android `:app:testDebugUnitTest`、`assembleDebug`、`scripts/android/verify-apk.mjs`（JDK 21 + 本机 SDK）：实际执行并如实报告；环境受限则明确标注未执行。
- 真机测试包：发布 GitHub Release `android-v5.4.9`（调试签名 `.plus` 测试包，可在既有共存安装上覆盖升级；`apksigner` / `aapt` / SHA-256 对照）。
- **未执行项**：真机 / 浏览器 360dp 视觉几何验收（本轮以静态判定 + 源码断言覆盖；真机测试由用户执行）。
