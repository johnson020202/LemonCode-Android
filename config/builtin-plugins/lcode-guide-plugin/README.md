# LCode Guide

Lemon 维护的 LCode 内置配置与排障指南，版本 `0.1.0`。

使用 `/guide [问题]`，或让智能体按当前问题选择配置导航、MCP、命令、技能、Hooks、
插件诊断技能。指南先定位目标 Host 和配置范围，按需读取参考文档，再根据实际配置、
发现结果和运行时错误处理问题。

这是内容插件，不贡献 MCP 服务器或后台进程。默认启用，可在插件管理中停用。
插件物理根使用 `plugins/cache/lcode-plugins-official/lcode-guide/0.1.0`；“高级信息”
展示当前 Host 的真实路径。旧指南身份只用于精确兼容，不接入旧插件市场或缓存。

- [配置导航](skills/lcode-configuration-guide/SKILL.md)
- [MCP 超时与版本协商](skills/lcode-configuration-guide/references/mcp.md#超时与版本协商)：启动、版本探测和工具调用超时的区别及 stdio/HTTP 示例。
- [排障方法](skills/lcode-configuration-guide/references/troubleshooting.md)
- [归属与适配说明](NOTICE.md)

源码维护时，配置示例必须通过当前 schema，资源优先级必须用当前 resolver 的实际
结果验证。修改文档时同步检查 filesystem、Desktop、SEA 与 Remote Agent 的必需资产。

参考文档中的 `adapters/src/`、`bootstrap/src/`、`cli/src/` 以仓库
`apps/lcode-cli/packages/` 为基准，`shared/src/` 以仓库 `packages/` 为基准。
安装包可能不包含这些源码；使用指南时以目标 Host 的实际配置和运行结果为依据。
