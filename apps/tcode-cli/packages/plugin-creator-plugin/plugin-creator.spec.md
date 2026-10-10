# 插件创建器

## 行为

「创建插件」入口只信任官方技能 `plugin-creator@tcode-plugins-official`。该技能由内置包 `apps/tcode-cli/packages/plugin-creator-plugin` filesystem seed，不依赖远端市场。

- 包内必须带齐 official-plugin-definitions 声明的 requiredSeedPaths
- 桌面 Agent 暂存后，glm 旁要有 `packages/plugin-creator-plugin`，否则 Electron 入口目录找不到 seed
- 技能默认启用；创建入口在 skills.list 里找不到该官方技能时提示暂不可用，不静默成功

## 所有者

seed 所有者是 `resolveOfficialPluginRoots` / bundled filesystem seed。创建入口只读 skills.list 投影，不自己装插件。

## 验收

- 仓库内存在 `.tcode-plugin/plugin.json` 与全部 required 脚本/文档
- 启动后 skills.list 含 `plugin-creator@tcode-plugins-official` 且 enabled
- 商店「创建插件」能预填该技能 mention，不再报「插件创建器暂不可用」

## 本地市场版本发布

`upsert-dev-marketplace.mjs` 与 `marketplace-files.mjs` 都从目标目录的 `.tcode-plugin/plugin.json` 读取名称与版本，自动把版本发布到目标市场条目。名称必须与指定插件名相同，版本必须是非空字符串；清单缺失、非法或不一致时，不创建或修改市场文件。相对插件路径保持市场文件所在目录的既有解析语义。

版本事实的唯一所有者是插件清单；市场文件是创建器生成的发布投影。修改文件并提升插件版本后，重新运行登记脚本，再在 TCode 刷新个人市场并更新安装。客户端继续只比较市场已发布的版本，不增加私自读取来源目录的第二条更新路径。

登记采用异步文件 IO 和原子替换。重复登记同一插件不会重复添加；保留该条目的其它展示字段、其它插件顺序和目录兼容字段，只有目标名称、来源路径与版本由创建器更新。

```mermaid
sequenceDiagram
  participant D as 插件开发者
  participant P as 插件清单
  participant G as 创建器登记脚本
  participant M as 个人市场文件
  participant C as 客户端市场投影
  D->>P: 修改内容并提升版本
  G->>P: 校验名称并读取版本
  G->>M: 原子发布目标条目版本
  D->>C: 刷新个人市场
  M-->>C: 已发布版本
  C-->>D: 展示更新并安装
```

验收包含两种脚本生成版本、升级后客户端更新提示、重复登记与不相关资料保持、相对路径、无效清单与版本拒绝、市场文件原样保持，以及最终包中的安装、启停、技能和命令调用、更新、来源移除、重新登记和卸载闭环。
