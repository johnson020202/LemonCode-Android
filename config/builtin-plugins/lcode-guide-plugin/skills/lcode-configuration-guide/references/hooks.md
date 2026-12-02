# Hooks 配置与排障

主配置使用 `hooks.enabled` 和 `hooks.events`，事件名区分大小写。当前配置支持
`SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PermissionRequest`、`PostToolUse`、
`PostToolUseFailure`、`Stop`。事件下是 matcher 数组，每个 matcher 包含 `hooks` 数组。
不要将另一个产品的 Hook schema 原样粘贴后假定有效。

[process 示例](../examples/hooks-process.json) 使用 `type: "process"`、单独的 command
与 args，便于跨平台传参。另一种 `type: "command"` 用于 Shell 命令，可有 shell/async
等字段；其事件约束与执行语义需按当前实现核对。`timeoutMs` 是毫秒，不把其他字段的
秒值直接复制进去。示例脚本要替换成实际存在的脚本，再授权执行。

**项目 Hooks 需要可信审核。** 项目配置被发现，不等于其中的代码可执行。LCode 为
项目 Hook 内容生成快照/摘要，经既有审核与可信记录门禁后才参与运行。修改脚本或
声明后可能需要重新审核；不要直接编辑信任数据库、注入来源字段，或复制 User 信任
记录来绕过。远程 workspace 使用目标 Host 与其 workspace identity 的可信状态。
Workspace MCP 默认可信的规则不能套用到 Hooks。

排查顺序：

| 检查 | 需要证据                                                                               |
| ---- | -------------------------------------------------------------------------------------- |
| 发现 | 实际配置文件、schema 诊断、事件名、项目 Hook 快照是否存在                              |
| 开关 | hooks root、来源 root 和单条声明是否启用，插件 Hook 还需插件启用                       |
| 信任 | 当前快照是否待审核、内容是否变更、是否针对同一 workspace/Host                          |
| 匹配 | 事件是否真实发生、matcher 是否匹配实际工具名；没有触发事件时不称执行失败               |
| 执行 | command/args、cwd、可执行文件、脚本依赖和退出码，是否超时或输出超限                    |
| 效果 | 区分 stdout/stderr、结构化输出、阻断/提示效果和异步完成；进程退出 0 不证明预期事件效果 |

只有定位到执行阶段后才在用户授权下复现。先选无副作用的日志型脚本，避免为排障
运行部署、删除或上传 Hook。不要无条件增加 timeout 掩盖脚本阻塞；先核实脚本是否
等待 stdin/交互、执行了长任务或写出了过量输出。

插件 Hook 与项目配置 Hook 的来源、启停与信任路径应按实际投影核对。不可把“内置
插件不可卸载”误写成“所有 Hook 都不可停用”，也不可在停用时删除插件 data。

维护依据：`shared/src/workspace-hook-{config,discovery,mutation}.ts`，
`adapters/src/config/project-config.adapter.ts`、`adapters/src/plugins/plugin-hooks.ts`。
