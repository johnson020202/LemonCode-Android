# 当前 LCode manifest 与脚手架

新源码使用 `.lcode-plugin/plugin.json`：

```json
{
  "name": "project-helper",
  "version": "0.1.0",
  "description": "Review project changes with evidence",
  "author": { "name": "Lemon" },
  "skills": "./skills",
  "commands": "./commands",
  "icon": "assets/icon.svg"
}
```

manifest name 是身份基础，当前支持 `^[a-z0-9][a-z0-9._-]{0,127}$`。新脚手架的
slug 使用较短 kebab-case；这不表示必须重命名已有的合法插件。作者字段不授予内置
身份或官方 MCP 权限，个人市场生成的插件保持个人来源。不要复制内部 provenance。

| 组件      | 生成参数                           | 当前结构与核实方式                                                |
| --------- | ---------------------------------- | ----------------------------------------------------------------- |
| 技能      | `--with-skills`                    | `skills/<name>/SKILL.md`；核对 description、正文与 qualified name |
| 命令      | `--with-commands`                  | `commands/<name>-help.md`；避开内置 `/help`，核对实际枚举和展开   |
| 子代理    | `--with-agents`                    | `agents/<name>.md`；实现具体角色后核对实际枚举，不为形式创建角色  |
| MCP       | `--with-mcp`                       | `.mcp.json`、Node stdio 骨架；有真实工具后再报告集成成功          |
| Hook      | `--with-hooks`                     | `hooks/hooks.json`、脚本；生成时单条声明 `enabled:false`          |
| 脚本/素材 | `--with-scripts` / `--with-assets` | 仅建所需资源，不能假定客户端有额外依赖                            |

脚手架还支持 `--author`、`--version` 和显式 `--marketplace-path`。默认作者 Lemon，
用户指定的作者优先。description 必须描述具体用途；选择技能时遵守当前 1024 字符
描述上限。已有源码不能被重跑覆盖，失败保留可检查的文件，不自动删除重建。

资源路径必须位于插件内，包括链接解析后的真实路径。使用 `${LCODE_PLUGIN_ROOT}`
指向不可变发布内容，`${LCODE_PLUGIN_DATA}` 指向可写数据，`${LCODE_PROJECT_DIR}`
指向当前 workspace。不要把状态写进版本化 cache，也不手写机器的绝对安装根。

`icon` 可选，表示相对插件包根目录的 SVG 或 PNG 文件（最多 128 KiB）。省略时依次
查找包根目录的 `icon.svg`、`icon.png`。若需要安装前的市场预览，给 `marketplace.json`
的插件条目添加 `"icon": "./project-helper/assets/icon.svg"`，以市场来源根目录为基准，
与相对 `source` 同根。市场条目也支持 HTTPS 图标。

MCP stdio 使用 command/args/env，HTTP/SSE 使用对应 type/url；参数保持数组，避免
Shell 拼接。敏感配置不能通过删除 sensitive 标记或写进 URL/args 来绕过限制。
user_config 模板、认证字段和动态路径以当前 LCode 校验/运行结果为准，便携预检
无法证明依赖、凭据或动态文件均可用。

当前 LCode 兼容读取 `.claude-plugin` / `.codex-plugin`；修改这种已有来源时保留其
选择，不把兼容支持误说成默认新格式。不要用旧 `.zcode-plugin` 或旧插件缓存发布。

源码依据：CLI workspace 的 `packages/adapters/src/plugins/` 与
`packages/contracts/src/plugins/`，及当前 `lcode plugins validate`。
