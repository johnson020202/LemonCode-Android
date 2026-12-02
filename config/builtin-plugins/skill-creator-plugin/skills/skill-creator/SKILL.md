---
name: skill-creator
description: Create, edit, debug and iteratively improve LCode skills. Use for writing SKILL.md, reusable workflows, better trigger descriptions, supporting resources and realistic usage tests; preserve existing skill identity and the user's chosen scope.
---

# Lemon 技能创建器

先判断用户处于新建、改进现有技能、触发排障还是评估迭代阶段。从当前对话提取目标、
输入、工具、输出和用户修正，保留其选择；只问真正缺少的信息。若只是交流草稿或
明确不需要正式评估，不强制加入一整套评测流程。

## 范围与初稿

阅读 [当前 LCode 格式与路径](references/authoring.md)。默认在目标项目的
`.lcode/skills/<name>/` 新建；明确路径或 User 范围优先，支持 `.agents/skills/`。
已有技能编辑原目录，不复制一份同名技能掩盖问题，不改无关宿主的目录。

Node 可用时用当前技能目录的 `scripts/init-skill.mjs` 创建草稿：

```text
node <技能目录>/scripts/init-skill.mjs project-review --description "Review this project's changes and report actual checks" --path .lcode/skills --resources references,evals
```

创建器不覆盖已有目录。生成后补全用户真正需要的步骤和输出，删除空泛指导；只有
重复执行或确定性处理确有收益时才加脚本。没有可用 Node 时用现有文件工具生成相同
结构，不要求普通客户端用户为此安装开发工具。

## 内容与触发

description 同时说明能力和适用情境，避免无关任务也触发的宽泛兜底。正文解释目标、
关键决策、真实依赖和易错边界；长篇专题放进 references 并明确何时读取。使用
scripts/assets 时给出实际入口，不把文件名当作已安装工具或权限。

已有工具、用户授权和输入足够时继续执行；不要为所有操作增加通用审批，也不能由
“加载技能”推导出发布、发消息或连接外部服务的授权。命令、技能和 MCP 是不同资源：
技能正文提到某工具不会自动安装工具。需要封装/安装插件时可用当前可用的
`plugin-creator:plugin-creator`，不从旧市场补齐另一个创建器。

## 校验与试用

运行 `scripts/validate-skill.mjs <技能目录>` 检查作者格式和引用，再用 LCode 的实际
枚举/加载核对路径、qualified name 和当前开关。预检不是通用 YAML 解析器或宿主
schema，已有非标准格式以真实加载结果为准，不能为了通过模板惯例重写用户身份。

阅读 [试用与反馈迭代](references/testing.md)，选与用户任务有关的真实提示词，包含
应触发和不应触发的边界。可将用例写成 JSON，用 `scripts/validate-evals.mjs` 校验
格式；它不运行模型，也不产生触发率。实际试用逐例记录输入、加载证据、输出和检查。
用户要求或环境支持独立验证时遵守当前可用的代理/工具和授权；不要假定能并行派发。

依据观察到的失败改进一个具体问题，再复测受影响场景。保留描述与正文一致，避免为
每次偶发失败添加普遍禁令。交付实际目录、改动理由、检查和试用证据；未执行模型
行为验证时明确写待验证，不把语法检查当成效果通过。
