# 技能配置与排障

一个技能是目录和 `SKILL.md`。例如将以下内容放到
`.lcode/skills/project-review/SKILL.md`：

```markdown
---
name: project-review
description: Review this project's changes when the user requests a code review, using the repository's actual checks.
---

读取适用的 AGENTS.md，确认用户指定的比较范围，审查变更并执行对应检查。
报告发现与验证结果；只有用户授权修改时才实施修复。
```

`name` 和 `description` 帮助发现与选择；body 在加载时提供步骤。引用文件用相对链接，
将长篇专题放进 `references/` 并从入口明确指向，不要求每个任务读取所有材料。
技能本身不新增工具、权限、进程或可执行 MCP server。写了“使用某工具”也不会安装工具。

默认扫描 User `.lcode/skills/`、`.agents/skills/`，再扫描项目当前目录到 worktree 根
的对应目录，之后加入插件根；显式 `skills.roots` 在默认根之前。同名安装项按真实文件
路径保留，不能照旧指南宣称“同名只发现一个”。按裸名称加载时仍先匹配发现顺序中的
一个；插件技能优先使用 qualified name，并核对加载返回的实际路径和 plugin ID。

设置页提供“自动使用、仅手动、停用”三种模式。自动使用会将名称、描述和路径加入默认
提示词目录；仅手动不进入默认目录，仍能通过 `/`、`$` 或技能链接显式召回；停用同时
移除目录并拒绝加载。模式更改对新对话生效，已有会话保留初始化快照。
单技能覆盖存储在 CLI config 的 `skills[SKILL.md 绝对路径].mode`，可取 `auto`、
`manual`、`disabled`；省略覆盖默认 auto，旧 `enable: false` 仍视为 disabled。

诊断时区分三层：

- **未发现**：目录不在根列表、文件名/格式错误、缺少名称/描述、读文件失败，或
  `features.skill` / `skills.enabled` 关闭。先修发现证据。
- **发现但不可选/未加载**：检查文件路径对应的模式或旧 `enable: false` override、当前上下文
  的技能列表与描述是否匹配任务。技能安装项的 UI 身份是路径，不只是目录名。
- **已加载但任务失败**：先查技能引用的文件、可用工具和平台能力。不要把工具不存在、
  服务离线或权限失败都归为技能加载失败。

现有 CLI 支持 `lcode skills list --json` 与 `lcode skills inspect <name> --json`。
在目标 Host 执行，并核对输出的 path/qualified name；不要把桌面本机 inspect 结果冒充
远端结果。停用/移除插件后，其技能也不再可用；修复后需要验证实际会话的技能枚举和
加载，不能只报告文件存在。

维护依据：`adapters/src/skills/{roots,index,frontmatter}.ts`，
`bootstrap/src/skills.ts`，`cli/src/skills-command.ts`。
