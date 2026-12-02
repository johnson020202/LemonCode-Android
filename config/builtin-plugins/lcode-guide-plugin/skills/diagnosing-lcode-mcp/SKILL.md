---
name: diagnosing-lcode-mcp
description: Diagnose missing or failing LCode MCP servers and tools, including startup and version negotiation timeouts, handshake, authentication, tool discovery and per-tool approval. Check the actual Host and configuration source before repairing it.
---

# LCode mcp 诊断

读取 [mcp 配置与排障](../lcode-configuration-guide/references/mcp.md)，只在范围或覆盖规则不清楚时补读 [配置范围](../lcode-configuration-guide/references/configuration.md)。

先确认目标 Host、User/Workspace 范围和去敏后的实际错误。围绕连接阶段、stdio command/args/cwd、实际环境、HTTP endpoint/认证、协议和工具枚举查找第一个失败阶段；先报告已确认事实，再区分待验证假设。

工具已出现时，检查生效服务器的原始工具名与逐工具审批规则。区分等待用户确认、策略拒绝和审批通过后的服务器错误。用工具卡片与目标 Host 的实际状态验证，避免通过扩大权限来排查调用失败。

同时核对服务器默认审批、必需服务器就绪状态和工具并发设置。环境凭据只核实目标 Host 是否能读取配置的变量名，诊断输出不记录值。

约 5 秒发生协商失败时，先核对实际协议模式、失败阶段和生效的 `versionProbeTimeoutMs`，
再按 [超时与版本协商](../lcode-configuration-guide/references/mcp.md#超时与版本协商)
区分启动预算、版本探测预算与工具调用预算。已授权调整慢启动服务时，同时核对
`startupTimeoutMs`；只提高 `timeoutMs` 不会解除自动协商默认的 5 秒探测上限。
保存后通过原入口重连并验证握手和工具枚举，不能凭经过约 5 秒就认定是探测超时。

用户只要求调查时不改配置；已授权修复时复用原有入口完成最小修改，并验证发现/加载/连接/执行的实际结果。保留其他配置、凭据和插件数据。没有运行时验证时明确说明，不把文件存在或开关已保存当成故障已解决。
