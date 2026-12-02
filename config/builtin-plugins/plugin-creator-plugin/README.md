# Lemon 插件创建器

Lemon 维护的 LCode 内置内容插件，版本 `0.1.0`，默认启用。

使用 `/create-plugin [目标]` 或加载 `plugin-creator:plugin-creator` 技能。
源码来自本仓库，缓存为 `plugins/cache/lcode-plugins-official/plugin-creator/0.1.0`。
支持停用；不修改用户的其他插件、默认市场、凭据或数据。

脚本只依赖 Node 内置模块。没有可用运行时或 CLI 的客户端可通过现有文件工具与
LCode UI 完成，不能把安装全局开发工具作为交付前提。生成器只创建草稿/骨架，
最终业务实现和真实能力验证仍需按照用户目标完成。

- [技能与工作流程](skills/plugin-creator/SKILL.md)
- [归属与改动说明](NOTICE.md)
