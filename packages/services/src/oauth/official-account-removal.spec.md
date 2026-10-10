# 官方智谱账号与 OAuth 运行时移除

## 行为

官方智谱 / Z.ai / BigModel 账号登录不再是产品能力。Host 不注册 `IOAuthService` 与 `ICodingPlanSubscriptionService`，也不再解析 `zhipu-account` 访问方式。

绑定在这套账号上的能力一并下线：

- 官方 MCP：不再用 MaaS JWT / Coding Plan 头签发身份
- 闲时任务：移除创建、编辑、列表、模板、初始化、通知和轮询；不再暴露客户端 RPC 代理，不向官方取号或同步票据
- 动态工作流 / 强制更新：不再从官方套餐配置拉取；缺省为关闭或不拦截启动

MCP 服务器自己的 OAuth 发现、授权码交换和刷新仍由 CLI MCP 适配器拥有，与本文件无关。

## 所有者

- 供应商运行时：Provider Settings / Registry，只合成 personal + 非官方 builtin
- 公开客户端配置：`IClientConfigService`；不再经套餐服务读官方灰度
- 残留凭据：`ICredentialService` 可继续存用户 API Key；`oauth:*` 键不再被业务读取

## 验收

- `createNodeServiceCollection` 不注册 OAuth、Coding Plan 通道
- 协议不再接受 `zhipu-account` 作为有效 access
- 官方 MCP 鉴权请求失败为未支持，不读取 `oauth:zai|bigmodel:*`
- 闲时任务创建/同步不再访问官方票据接口

## 下线后的配置版本同步

- 空账号投影由每个进程的现有 Provider Runtime 从同一进程当前 Built-in 配置派生，不另存账号事实；不读取官方凭据，不创建账号联网服务。
- `provider/updateAccountConfig` 保持下线并拒绝，Host 不发送该协议。共享的只读空投影来源透传配置失效事件，读取时绑定当前目录版本，不能固定在启动版本。
- Agent 保留 Built-in 与显式账号投影的版本匹配保护；默认空投影与当前本地目录对应，一次发布个人、受管和内置模型的当前组合。
- 个人配置仍由现有仓库落盘与轮询读取，不新增副本或下载所有者；正在执行的任务保留已接纳的模型。
- 验收：先启动 Host 与 Agent，再更新目录版本，新增个人供应商和模型；不重启应用即可连通测试和对话。同步期间不出现官方外联，个人旧配置原样保留。

```mermaid
sequenceDiagram
  participant File as 当前端点目录缓存
  participant Runtime as 既有 Host / Agent Provider Runtime
  participant Empty as 只读空账号投影
  participant Registry as 该进程既有 Registry
  File-->>Runtime: 本地目录或个人配置变化
  Runtime-->>Empty: 同一来源失效事件
  Registry->>Runtime: 读取当前配置
  Registry->>Empty: 读取当前版本的空投影
  Empty->>Runtime: 读取同一配置来源
  Empty-->>Registry: 对应目录版本、空供应商
  Registry->>Registry: 校验版本并发布完整组合
  Note over Runtime,Registry: 无账号协议、凭据、联网或新增下载循环
```

## 闲时任务移除后的边界

- Renderer 不再拥有闲时任务 store，也不创建 `off-peak-task` 通道；打开设置、自动化页面、刷新或开启通知都不能触发该 RPC。
- 自动化页仅管理定时任务，已有工作流入口与灰度语义保持原样；Hub 返回的旧 `off-peak-task` 模板被忽略。
- 清理删除后无人引用的闲时图标、分栏筛选状态与服务辅助导出，不保留可重新接入的 UI 支线。
- 历史会话、持久化身份及旧协议字段只用于兼容读取，不删除用户数据；历史闲时创建卡片不再提供管理跳转。
- Host 不创建闲时仓库、运行时或派发链路；旧派发消息返回明确的未支持结果。Agent 对旧创建、列表协议返回未支持，不解析账号或创建任务。
- 调度器不再认领、恢复、轮询或派发闲时任务，Main 不再转发闲时派发。数据库升级及历史读取仍可使用旧表仓库，不能因此恢复执行能力；删除闲时服务、服务端请求及测试网关实现。
- CLI 工具目录删除 `OffPeakCreate` / `OffPeakList`；旧 `includeOffPeak` 选项保留类型兼容但不能重新暴露工具。旧传输字段不能作为恢复能力的开关。
- 保留 `offPeakInert.test.ts` 的防接线约束。移除功能不能通过恢复官方服务来消除错误。
- 验收覆盖：打包版全新配置与已有配置，通知开启/关闭，自动化页进入/刷新，中英、明暗主题及窄窗口；连续观察超过两个原轮询周期，没有闲时 RPC 和未注册通道错误。定时任务创建、编辑、启停、立即运行、历史、删除及普通会话工具调用仍有效。

```mermaid
sequenceDiagram
    participant UI as Renderer
    participant Host as 本地或远程 Host
    participant CLI as 会话运行时
    UI->>Host: 普通会话 / 定时任务 RPC
    Host->>CLI: 既有命令与运行事件
    CLI-->>Host: 结果
    Host-->>UI: 快照与状态
    Note over UI,Host: 无闲时初始化、代理或轮询
    Note over Host,CLI: 旧闲时请求明确拒绝，历史数据只读兼容
```
