# 配置文件与范围

| 资源           | User                                        | Workspace                                          |
| -------------- | ------------------------------------------- | -------------------------------------------------- |
| 主配置         | `~/.lcode/cli/config.json`                  | 项目的 `.lcode/config.json` 或 `lcode.json`        |
| 命令           | `~/.lcode/commands/`、`~/.agents/commands/` | `.lcode/commands/`、`.agents/commands/`            |
| 技能           | `~/.lcode/skills/`、`~/.agents/skills/`     | `.lcode/skills/`、`.agents/skills/`                |
| 项目规则       | `~/.lcode/AGENTS.md` 为用户规则             | 仓库中的 `AGENTS.md`                               |
| 插件 inventory | 目标 Host 的 `<CLI存储根>/plugins/`         | 使用 Host inventory；可有项目开关/选项及 inline 根 |

这些是默认路径。数据根、启动参数或显式配置路径可改变位置；优先使用当前 Host 返回的
配置来源和插件 `rootPath`，不要通过品牌名猜路径。`workspaceIdentity` 是路由/隔离身份，
`workspacePath` 才是文件操作路径。远程 workspace 的配置文件和命令必须在远端执行。

MCP、命令、技能、Hooks 的合并规则不同：

- MCP 同名 server：User 覆盖 Workspace；Env/CLI 显式覆盖在后。一个 server 对象作为
  整体覆盖，不应假设不同层的 args/env/headers 会逐字段拼接。
- 插件开关按完整 plugin ID、options 按 ID/option key 合并，Workspace 的显式配置可
  覆盖 User。省略字段表示继承，`false` 表示关闭。个人市场 inventory 属于 Host User，
  不能靠在项目配置里写市场声明来订阅来源。
- 命令按规范化名称去重，发现顺序中第一个生效。默认 User 在项目之前；同级 `.lcode`
  在 `.agents` 之前。项目从当前目录向 Git worktree 根遍历，插件命令在默认根之后。
- 技能以文件路径保留安装项，同名技能可以并存；按名字加载会取发现顺序中的第一个
  匹配。需要插件技能时用 `lcode-guide:lcode-configuration-guide` 等 qualified name。
  `skills.roots` 是优先扫描的显式额外根；默认 User、逐级项目根和插件根随后解析。
- 项目 Hooks 参与发现和可信审核快照，审核前不进入可执行 hooks。它不同于默认可信、
  自动连接的 Workspace MCP，不能用 MCP 的规则推断 Hook 已获授权。

项目配置可能从当前目录及父目录合并，不一定只读取一个文件。当前实现兼容探测旧名，
新建配置只写当前 LCode 名称，不并行维护旧新两份。诊断覆盖问题时列出实际读取的文件
及字段来源，而非简单宣称“项目一定覆盖用户”或“离当前目录最近的一定生效”。

`AGENTS.md` 提供行为规则，不会安装或启用 MCP/技能。也不要把应用设置字段直接塞入
CLI 配置：以当前配置 schema 和设置入口为准。对于原子 JSON 修改，保留未涉及的字段，
尤其是账号、存储、权限和用户已选择的开关。

维护依据：`adapters/src/config/config-factory.ts`、`config-merger.ts`、
`project-config.adapter.ts`，`adapters/src/{commands,skills}/roots.ts`，
`shared/src/workspace-hook-config.ts`（源码路径基准见插件 README）。
