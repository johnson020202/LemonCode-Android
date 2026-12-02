# 本地安装与更新

先确认用户要 source-only、可复核的手工交接，还是已经授权完成本地安装/更新。
不要仅因加载技能而自动安装；也不要在已有授权时重复增加确认步骤。

## 开发来源

`upsert-dev-marketplace.mjs` 默认把 catalog 放到插件父目录，用规范化目录计算稳定的
`dev-...` ID。移动市场根会得到不同默认身份；要保留已有市场身份，应沿用其 catalog。
`--display-name`、`--name-zh`、`--description-zh` 更新指定展示字段，其他信息保留。
更新同一来源重复运行无变化；同名不同 source 报冲突。忙锁不会被脚本悄悄删除，
确认写入者和操作状态后再处理自己拥有的锁。

创建 catalog 只产生文件。LCode UI 中通过插件市场的添加来源入口，输入输出 JSON
中的实际 `marketplaceRoot`，在“个人”分段找到该市场和插件。安装后在插件管理核对
ID、启用状态、组件与高级信息中的实际 rootPath。

有已确认可用 CLI 时，原有命令为：

```text
lcode plugins marketplace add <marketplaceRoot>
lcode plugins install <name>@<marketplaceId>
lcode plugins list --available --json
```

以运行工具的实际 Host 为准。普通 Desktop 用户没有全局 `lcode` 时使用 UI；不要
让用户输入虚构 CLI 路径。手机和远程 workspace 的安装操作属于其连接的目标 Host，
不能在浏览器客户端另建 inventory。

## 更新

1. 编辑原源码，保留 manifest name，调整版本；不要重建目录或更换 dev 市场名。
2. 重新做预检及实际能力检查，运行 upsert 同步 catalog 的版本/描述。
3. 在 LCode 刷新该个人来源，再更新插件。已有 CLI 的等价入口是
   `lcode plugins marketplace update <marketplaceId>` 和 `lcode plugins update <name>@<marketplaceId>`。
4. 核对安装根中的 manifest 版本和组件，确认原先的 disabled、options 和 data 保留。
   更新不等于启用。只有用户要求启用时才通过现有开关修改。

失败时保留原源码、catalog 与安装数据，依据当前错误定位下载/复制、schema、路径、
依赖、动态变量或会话刷新阶段。不清空 cache 或重写 installed_plugins.json 作为兜底。
内置的 Lemon 创建器本身只能停用；它创建的个人插件按个人来源生命周期管理。

最后提供业务试用提示词与预期结果，并区分：源码已完成、catalog 已生成、来源已添加、
插件已安装/更新、能力已验证。只把已观察到或用户明确报告的阶段写成完成。
