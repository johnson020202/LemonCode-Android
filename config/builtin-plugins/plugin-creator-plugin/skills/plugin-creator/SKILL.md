---
name: plugin-creator
description: Create or update LCode plugins, implement their capabilities, validate source and prepare a local development marketplace. Use for plugin manifests, components, local installation and version updates; respect source-only requests and existing authorization.
---

# Lemon 插件创建器

交付能被当前 LCode 加载的实际插件源码、所需本地开发目录，以及用户要求的安装/
更新与验证结果。先从对话和目标目录确认用途、组件、输入与可观察结果，不重复询问
已给信息。默认源码为当前 workspace 的 `plugins/<slug>/`；明确指定的目录优先。
远程 workspace 的文件和 CLI 操作发生在实际目标 Host。

## 创建与修改

先读 [LCode manifest 与组件](references/plugin-json-spec.md)。只选择任务需要的
技能、命令、MCP、Hooks、agents 或资产，不为每个插件创建全部组件。

已有可用 Node 时，可运行当前技能目录的 `scripts/create-basic-plugin.mjs`：

```text
node <技能目录>/scripts/create-basic-plugin.mjs project-helper --description "Review this project's changes and report evidence" --path ./plugins --with-skills --with-commands
```

这是草稿，不是完整业务实现。根据用户目标编辑正文和代码，补齐实际能力；可用时通过
技能创建器改进 SKILL.md。生成的 MCP 只有握手和空工具列表，Hook 默认停用；没有
实现/授权其效果前，不启用 Hook 或把握手成功称为工具集成完成。

已有插件直接编辑原源码，保留 manifest name、无关元数据和适用版权；版本按实际
更新调整。生成器拒绝已有目录，不通过 `--force` 覆盖迭代。目录名不是既有插件身份
的权威，不能仅因目录改名而重写 ID。

## 校验与本地来源

用 `scripts/validate-plugin.mjs <源码目录>` 检查资源、占位内容和路径；若有已确认可用
的 LCode CLI，可加 `--cli <可执行文件或JS入口>` 取得宿主校验。预检不替代实际 manifest
schema，也不执行生成的 MCP、Hook 或安装依赖。普通 Desktop 用户没有全局 CLI/Node
时用现有文件工具检查，并通过 LCode UI 验证，不要求为手工 UI 步骤安装开发工具。

除 source-only 请求外，使用 `scripts/upsert-dev-marketplace.mjs <源码目录>` 生成或更新
源码旁的 `marketplace.json`。JSON 输出给出稳定 dev 市场 ID、完整插件 ID、版本和路径。
已有指定目录用 `--marketplace-path <文件>`；保留其他条目、展示字段与顺序。同名异源
冲突应核对真实来源，不替换别人的条目。脚本不注册市场、不改安装 inventory 或 cache。

## 安装、更新与试用

读取 [安装与更新](references/installing-and-updating.md) 和 [验证与排障](references/testing.md)。
用户仅要求源码时交付源码与使用方式；用户已授权本地安装/更新时，沿既有 CLI/服务/UI
完成并验证，不强制追加旧指南的手工交接。缺少所需访问能力时给出具体 UI 路径和待办。
已有明确停用选择优先；不要为更新顺便启用插件、切换市场或清空 data。

通过实际安装后的命令/技能/MCP/事件验证一个适合该能力的最小场景，记录输入和预期。
只使用观察到的安装路径及 ID，不把源码路径当安装路径。需要外部认证或有副作用的
调用，只在相应授权内执行；没有完成时精确说明卡在哪个阶段。

交付说明：实际源码与 catalog 路径、完整 ID/版本、实现内容、安装/启用/加载状态、
业务验证证据与待验证部分。公开发布是独立于本地开发的操作，不随创建任务自动发生。
