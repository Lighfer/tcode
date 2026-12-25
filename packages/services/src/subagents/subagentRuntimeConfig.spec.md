# 子 Agent 解析配置与快照

目标 Host 的子 Agent 服务是定义和覆盖配置的唯一 owner。复用 ZCode subagentConfigScope、subagentRuntimeConfig 和 shared 解析器，保持现有 ISubagentsService CRUD/启停/模型覆盖入口及 Markdown/覆盖文件。

用户/项目优先级、内置和插件覆盖沿上游规则与当前 TCode 模型解析。监听刷新按 workspace identity 和 generation 校验，只有当前代际可以更新完整快照。文件删除、坏文件和读取失败有明确结果；dispose 必须释放监听。父回合/子调用使用已接受配置快照，后续编辑不改变运行中调用。保留 Hub 模型、个人配置和原身份 fallback，不接入官方账号。

升级保留用户给内置子智能体明确指定的供应商、模型与思考档位。TCode 不启用官方编程套餐，旧状态文件缺少默认值修订号时只补齐修订号，不重置选择。已知状态迁移仍由共享存储入口完成，高于当前版本的修订号原样保留。具体模型和跟随主模型同时出现时，具体模型优先。

SSH、WSL 和 Docker 的管理、解析及监听均由目标 Host 服务处理，桌面注册表直接透出远端服务。桌面不能用远端项目路径扫描本机目录；本机全局设置仍保留原所有者。

```mermaid
flowchart LR
  Edit[配置保存或文件事件] --> Host[目标 Host 服务]
  Host --> Parse[按身份和代际解析]
  Parse --> Snapshot[唯一解析快照]
  Snapshot --> View[设置页投影]
  Snapshot --> Accepted[父回合已接受配置]
```

验收 .agent-runtime/upstream-sync/qa：CRUD、启停、用户/项目、内置/插件覆盖、文件变删、坏文件、并发编辑、取消/dispose、过期刷新、多 Host/身份、重启与运行中快照。
