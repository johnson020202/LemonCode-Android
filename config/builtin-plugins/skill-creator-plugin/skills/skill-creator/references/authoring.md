# LCode 技能格式、路径与编辑

一个技能是目录和 `SKILL.md`。新建使用 1–64 字符小写 kebab-case 名称，用户已选定
的合法身份不因目录惯例被改写。显式 name/description 便于独立分享；当前 loader 还
支持历史格式，作者预检和实际加载是不同证据。

```markdown
---
name: project-review
description: >-
  Review this project's changes when the user asks for a code review,
  using the actual repository checks and reporting evidence.
---

确认比较范围，读取仓库规则，审查实际变更并报告对应检查结果。
```

当前 LCode 支持顶层 scalar 和多行 folded/literal description，描述上限 1024 字符。
不要把另一平台的扩展 frontmatter 或 `agents/openai.yaml` 当作 LCode 开关。初始化器
用合法的 block description 保存中文与引号；正文应根据真实任务继续实现。

| 范围         | 当前目录                                                         |
| ------------ | ---------------------------------------------------------------- |
| 当前项目默认 | `.lcode/skills/<name>/SKILL.md`                                  |
| 明确兼容选择 | `.agents/skills/<name>/SKILL.md`                                 |
| 个人跨项目   | `~/.lcode/skills/<name>/SKILL.md` 或 `~/.agents/skills/`         |
| 插件         | manifest 声明的 skills 根，加载使用 `<plugin-name>:<skill-name>` |

传给脚本的路径以目标 Host 的实际目录为准；User 目录应先解析为真实绝对路径。
默认发现顺序为显式 skills.roots、User 根、项目当前目录到 worktree 根、插件根，
同级 `.lcode` 在 `.agents` 之前。同名安装项按路径保留，裸名称加载选择先匹配项；
不能沿用旧文档“项目总优先”“同名只发现一份”的说法。核对实际 path/qualified name。

推荐按需使用 references、scripts、assets、evals。只有 SKILL.md 是必需项，不创建
没有任务用途的占位文档或多层路由。引用文件应真实存在；外部相对引用会影响独立
分享，链接越界或目录链接要核对。脚本、子流程、外部服务的可用性必须实际验证。

现有 CLI 可用时用 `lcode skills list --json` 和 `lcode skills inspect <name> --json`；
普通客户端使用技能设置和当前会话的技能加载入口。路径级 `enable:false`、插件
总开关和目标 scope 都会影响可用性。内容更新后在真实会话确认已加载新正文。

编辑时保留相关许可证、现有文件、用户数据与无关设置。不要用重新初始化覆盖迭代，
也不要把敏感输入写进例子、日志或评估用例。封装发布时使用插件创建器并检查归属。
