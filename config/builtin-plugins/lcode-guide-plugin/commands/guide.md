---
description: "配置或排查 LCode 的 MCP、命令、技能、Hooks 和插件"
argument-hint: "[配置目标或故障现象]"
skills: lcode-guide:lcode-configuration-guide
---

使用已装配的 `lcode-guide:lcode-configuration-guide` 技能处理当前 LCode 配置问题。
问题是：$ARGUMENTS

若参数为空，使用当前对话中明确的配置目标；仍无目标时展示可处理的资源类型并询问
缺少的信息。先确认本地/远程 Host 和 User/Workspace 范围，只读取相关 reference。
调查请求先提供证据和原因；已授权修复的请求沿用现有配置入口完成修改和验证。
用实际发现、连接、调用或触发结果说明是否生效，不把“配置已写入”当成修复完成。

这是配置与排障入口。仅为了执行本命令，不创建 workflow、子代理、MCP 服务或后台进程。
