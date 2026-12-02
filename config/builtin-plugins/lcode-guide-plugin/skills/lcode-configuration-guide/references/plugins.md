# 插件配置与排障

插件是 `.lcode-plugin/plugin.json` 与声明的内容，可能贡献命令、技能、MCP、Hooks 等。
完整 plugin ID 是身份；相同裸名称在不同市场不表示同一个插件。配置入口是
`plugins.enabled`、`plugins.dirs`、`plugins.enabledPlugins`、`plugins.options`。
[开关示例](../examples/plugin-state.json) 只展示格式，按用户目标修改，保留其他字段。

LCode 自身内置目录是本地 `builtin`。自建市场未接入时不会订阅旧 ZCode CDN；不要为
修复缺插件自动添加旧市场或复制 `.zcode` 的库存。用户个人来源由其明确配置管理。
历史 marketplace/data 兼容键可能保留旧名，这不代表加载了旧作者的包。

当前 Lemon 插件身份包括 `computer-use`、`browser-use`、`node-repl-host`、`lcode-guide`
的 `@lcode-plugins-official` ID；Lemon Workflow 沿用其当前发布身份。Computer Use
默认开启，用户显式停用优先。共用 node-repl-host 是内部执行宿主，不单独显示为商店
卡片，也不要为 Browser/Computer Use 各装一套宿主。

内置插件可启用/停用，不能卸载/删除；后端返回 `BUILTIN_PLUGIN_UNINSTALL_FORBIDDEN`
时应按用户意图停用。`suppressedBuiltins` 仅兼容旧卸载状态，不把写 suppression 当成
新版停用操作。个人来源插件仍可按既有流程卸载，并区分是否保留数据。

常用的现有 CLI 入口（先在目标 Host 核实 `lcode plugins --help`）：

```text
lcode plugins list --available --json
lcode plugins marketplace list --json
lcode plugins enable lcode-guide@lcode-plugins-official
lcode plugins disable lcode-guide@lcode-plugins-official
lcode plugins validate /path/to/plugin
```

开关可用 `--scope user` 或 `--scope project`；scope 参数含义以当前 CLI help 为准。
项目开关继承同一 Host inventory，不会在手机或浏览器里另装一份。不要在仅调查时
执行 enable/disable/install/update。敏感选项不能通过删除敏感标记绕过现有存储限制；
先核实该字段支持的安全配置方式，不将值写入日志、示例或版本库。

诊断“安装了却不可用”时，依次确认：插件系统总开关 → 完整 ID 与实际来源 → 当前
scope 的开关 → manifest 与组件路径 → 会话实际能力。路径必须位于插件根内，不能
通过 `../` 引入任意外部资源。技能元数据可见，也不等于其中提到的工具已连接。

“高级信息”的 rootPath 是 Host 实际加载的目录。当前内置根使用
`<CLI存储根>/plugins/cache/lcode-plugins-official/<name>/<version>`，不能只改显示文本。
在该根读取 manifest 的 name/version/author、必需文件及 seed provenance；不要从
所有 cache 目录挑最高版本。当前源码与安装版不一致时，报告需要构建更新；重启旧
二进制不会自动取得本仓库的修复。缺包应通过当前可信发布物修复，不清空用户 data。

维护依据：`shared/src/plugin-identity.ts`、`plugin-marketplaces.ts`，
`bootstrap/src/app/{plugin-catalog,plugin-configuration,plugin-installation,official-plugin-definitions}.ts`。
