---
name: lcode-configuration-guide
description: Configure or troubleshoot LCode MCP servers, slash commands, skills, hooks and plugins. Use for resource locations, User/Workspace precedence, missing capabilities, MCP startup and version negotiation timeouts, plugin roots and local/remote Host configuration. This is LCode-specific guidance, not a generic MCP server implementation tutorial.
---

# LCode 配置导航

先确定资源类型、配置范围和实际执行的 Host。桌面设置、CLI、手机或远程 workspace
看到的路径可能属于不同机器；配置必须在持有该 workspace/session 的目标 Host 上生效。
不要为了手机连接重建 Agent/Host，不要把浏览器客户端的文件写入当成远端配置修改。

按问题仅加载相关文档：

| 目标                                    | 读取                                               |
| --------------------------------------- | -------------------------------------------------- |
| 配置文件、优先级、范围选择、AGENTS.md   | [配置与范围](references/configuration.md)          |
| MCP 连接、工具缺失、协议、环境变量      | [MCP](references/mcp.md)                           |
| MCP 启动、版本探测或工具调用超时        | [超时与版本协商](references/mcp.md#超时与版本协商) |
| `/` 菜单、命令参数和同名覆盖            | [命令](references/commands.md)                     |
| SKILL.md、发现、加载和停用              | [技能](references/skills.md)                       |
| 事件、matcher、输出、项目可信审核       | [Hooks](references/hooks.md)                       |
| 内置/个人来源、开关、选项、版本和根路径 | [插件](references/plugins.md)                      |
| 跨资源故障、升级后行为不同              | [排障流程](references/troubleshooting.md)          |

直接采用用户已说明的目标和授权，不重复询问。缺少信息时，优先从当前配置来源、资源
列表和错误信息确认；仍缺关键证据再问。配置/排查不自动授权联网安装、启用任意插件
或执行它的 Hook，但已授权的修复也不因本指南额外增加确认步骤。

调查时区分已确认事实与待验证假设。修复时保留其他配置、显式 false、插件 data 和
凭据；通过既有设置或配置 owner 写入，验证实际能力。输出指出作用域、修改位置、
验证结果和仍待确认的部分；引用错误时去除 token、请求头和个人数据。

示例位于 `examples/`，是合并进真实配置的片段；路径和示例域名必须替换为目标 Host
上实际存在且用户选定的服务/文件。不要执行示例域名或占位路径来冒充连通性验证。
