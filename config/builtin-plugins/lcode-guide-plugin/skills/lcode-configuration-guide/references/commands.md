# 命令配置与排障

自定义命令是 commands 根下的 Markdown 文件，使用 `/名称 参数` 调用。最小示例：

```markdown
---
description: 审查当前改动并报告验证结果
argument-hint: "[审查范围]"
---

审查 $ARGUMENTS。范围不清楚时先结合当前对话确认，不自动修改代码。
```

将文件命名为 `review.md` 并放到目标范围的 `.lcode/commands/`。目录是资源根，不要
把一整段命令内容放进 config.json。默认 User 命令先于 Workspace，同级 `.lcode`
先于 `.agents`，同名后发现的命令被忽略并产生 duplicate 诊断。先查胜出的真实路径，
再决定改内容、改名或调整来源；不要删除另一个范围的文件来试运气。

支持的 frontmatter 包括 `description`、`argument-hint`、`allowed-tools`、
`disable-noninteractive`、`model`、`skills`。插件命令引用技能应写 qualified name：
`skills: lcode-guide:lcode-configuration-guide`。命令 `guide` 本身不是一个 skill；
不要调用 `Skill(guide)`。命令参数由实际 loader 展开，用户文本不应被拼接为 Shell 命令。

排查 `/` 菜单或命令未生效：

1. 检查当前 Host 的命令枚举、文件路径、description、重复名称诊断，以及是否命中了
   内置保留名。UI 里没有候选，不等于所有 `.md` 都未扫描。
2. 检查 command override 是否按该文件的绝对路径设置了 `enable: false`。User 与
   Workspace 的开关以实际来源为准，不把重命名文件后遗留的旧路径当成当前开关。
3. 插件命令还要检查整个插件是否启用、manifest `commands` 路径是否在根目录内，
   缺少命令文件时先判断发布物是否残缺，不重新拉回旧插件缓存。
4. 通过真实命令入口调用一个无副作用的参数场景，确认正文与参数展开。如果只验证了
   枚举，要说明还没有执行对应任务。不要为了“测试命令”触发部署、清理或其他外部动作。

`/guide` 处理配置，`/lemon` 属于 Lemon Workflow；只请求配置或解释已有流程时，不因
加载本指南而创建 workflow。`!` Shell 动态语法会涉及执行，不应在排障时随意加入。

维护依据：`adapters/src/commands/{roots,index}.ts`，
`bootstrap/src/{custom-command-prompt,slash-command-surface}.ts`。
