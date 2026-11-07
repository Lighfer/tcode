# 内部插件的用户可见性

## 产品规则

`node-repl-host@tcode-plugins-official` 是 Browser Use／Computer Use 所依赖的内部运行宿主。
它不提供用户可选择的技能或命令，不出现在公开商店、已安装条、管理已安装、设置里的
User／Workspace 插件列表、搜索、计数、内置恢复或插件详情入口，也不出现在输入框的
@ 提及候选与「+」菜单的插件分组（二者共用 `mentions/providers/pluginMentionItems.ts` 的映射）。

可见性按完整规范 id 判断。个人来源中同名 `node-repl-host` 仍正常显示；
Document Skills、Skill Creator 与 Browser Use 继续显示。

## 所有者与接口

运行时插件清单和启用状态仍由插件服务／Agent 持有。UI 不改原始 inventory，
不卸载、不禁用、不从默认启用集合移除内部宿主。内部 MCP 的依赖解析仍使用完整 inventory。

设置层纯函数 `isUserFacingPlugin` 是可见性规则的唯一入口。商店 join 后的条目集合、
设置 scope 与分组、搜索和内置列表复用该函数，返回派生数组，不写 Zustand／后端状态。
商店详情只能从已过滤的条目映射中解析，不为隐藏项创建管理入口。

## 验收

- 无论宿主只出现在 catalog、runtime inventory、installed metadata 或 restore 列表，都隐藏。
- User／Workspace scope、空查询和按宿主名称查询、内置／已安装分组及计数均不包含宿主。
- 输入框 @ 候选和「+」菜单的插件分组不含宿主；个人来源同名插件仍可被引用。
- 个人来源同名插件和所有其它用户插件正常显示；调用后原始数组与启用状态不变。
- 默认启用集合和 CLI 官方宿主定义保留；Browser Use 的 node_repl 仍可实际执行。
- 最终生产包中亲自操作商店、已安装管理和设置，确认宿主消失而文档、技能创建及浏览器可用。
