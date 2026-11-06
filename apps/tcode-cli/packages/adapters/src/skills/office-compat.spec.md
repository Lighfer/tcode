# 四办公插件的旧配置兼容

生产技能分别归 documents、pdf、presentations、spreadsheets 官方插件；旧 document-skills 保留路由与命令。兼容只从现有 enabledPlugins、suppressedBuiltins、skillOverrides 派生，不增加持久状态，不恢复被禁用的旧技能。

四个精确 `@tcode-plugins-official` 新 ID 的显式启停优先；无显式值时，旧聚合被抑制则关闭，否则继承旧聚合启停，再回退现有默认值。社区、用户与其他市场插件不参与此规则。

共享模块公开四个官方 ID 与启用规则，CLI 发现及 Settings 三类资源发现使用同一函数；各调用方继续验证插件来源。新项自身的 suppressedBuiltins 优先于显式启用，旧聚合抑制只在新项没有显式选择时继承。四项均列入 shared 默认集合，与 CLI 定义一致。未知官方名字及 constructor/toString 等原型属性名不继承旧聚合。

旧限定名 `document-skills:docx/pdf/pptx/xlsx` 仅在目标技能 source、pluginId、pluginName 和 name 同时匹配对应官方生产技能时兼容。既有裸名、scope 排序、qualifiedName 匹配保持原顺序。

旧路径禁用仅适用于同一 `cache/tcode-plugins-official` 根下 `document-skills/<版本>/skills/<格式>/SKILL.md`；版本可以不同，文件可以已不存在。必须验证新路径的市场、插件名和完整后缀，不能按子串推断。当前新路径显式 false 优先拒绝，当前新路径显式 true 可覆盖旧路径禁用。Windows 比较忽略大小写，POSIX 保持大小写。

旧技能禁用路径的纯匹配规则由 shared/node 公开，输入仅含技能来源、官方标识、名称和路径；CLI 与设置服务不得各自推断格式。设置服务开启仍受旧禁用影响的新技能时写入当前路径显式 true，不删除旧格式禁用，也不清除其他已经必要的新路径显式 true。

主会话、CLI 列表与检查、脚本工作流和动态工作流四个构造点使用同一配置派生函数。测试位于任务 QA 的 office-compat.test.ts；实际四包编辑/查看能力和安装升级验证归插件构建所有者。

内置定义与实际包 manifest 版本一致：documents 0.2.1、pdf 0.2.2、presentations 0.2.1、spreadsheets 0.2.1、旧聚合 0.1.9。四包 seed 强制校验生产技能、许可证、视觉审查子代理、离线环境检查、来源清单和完整 MCP/UI 运行文件。旧聚合只校验路由、命令与许可证，不再要求已经迁往四包的生产目录；node-repl-host 与 visualize 升版时同步定义版本，避免继续复用旧缓存。
