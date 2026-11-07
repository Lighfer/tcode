# mcp-ui

Agent 侧 MCP Apps 身份、授权、调用和通知入口；通过 McpUiSessionAccess 窄接口使用 session。

- server 必须存在于当前会话的可信 MCP 配置，不猜测名称。连接 port 提供规范化来源身份与现有连接 generation；资源读取前后、请求执行前和审批后均验证。
- McpUiInstances 是运行凭证唯一 owner：Agent runtimeId、单调 generation、不可猜 token、稳定 appIdentity。绑定 workspace identity/session/plugin/server/resource/scope/owner 和 Host 提供的已知账号上下文。同逻辑页面同连接的并发 open 幂等。
- 页面只能选择工具名称与参数，不能选择连接、会话或实例。callTool 检查 app visibility，并复用已有 ToolExecutor 的校验、hooks、拒绝规则、会话授权与审批；app-only 工具可直接建立授权 entry，不要求暴露给模型。服务声明只读的工具和不带路径入参的 app-only 桥接工具按预授权规则免逐次确认，写入类仍确认，规则与优先级见 `core/src/mcp/app-panel-preapproval.spec.md`。原始 MCP 结果直接返回，不产生自动对话或 transcript row。
- 执行固定已验证的连接代际，不触发连接重建、OAuth 自动恢复或工具重放。取消到达底层 signal；取消不回滚外部已发生操作。
- NDJSON 对完整凭证绑定的 MCP App 请求允许独立执行；长调用不得阻塞取消、关闭、审批及其他页面。普通会话请求保留串行队列，Agent 实例与调用登记负责并发终态。
- 调用接纳时占用 callId；重复接纳、取消和回包幂等，终态之后拒绝迟到结果。close 先移除凭证，再 abort、取消调用、注销工具和资源订阅。onlyIfIdle 与调用 pin 在同一 owner 原子裁决。
- App-provided tools 的现有同 server 最近登记策略保留；模型 entry 在审批前固定并 pin 对应实例。live-only 调用与取消携带完整凭证，不入持久化/replay。保留 5 秒认领、30 秒执行期限；执行只发生一次。
- 资源订阅通知携带完整凭证，断连/来源变化/会话退出时撤销；不向旧实例或替代页面投递。模型和页面两方向的取消均使用官方 MCP/SDK signal。
- resources/read 面向 UI 的结果移除 \_meta；总大小 8 MiB、MIME 白名单、blob MIME 必填，违反时返回明确错误而非截断。

页面生命周期不新增 SQLite 表、不持久化 widgetState，不改变普通会话 CommandInbox、Host owner/lease、continuous 或 replayable 通道。

- Sampling 操作表是采样接纳/取消/终态的唯一 owner，绑定完整实例和连接代际；先 pin 后执行，同代 operationId 不重放，失效立即终结、清账本。每实例/任务/Agent 并发上限 1/4/8，60 秒绝对期限，单实例账本最多 4096 项。采样沿用任务模型/权限，无新审批/会话/历史；只保留用量及诊断。

## 实时事件投影

资源更新、资源列表变化、实例关闭及页面工具调用均由 ProductProjection 将可信 Agent 事件转换为上游定义的四类 `pluginUi.*` delta。携带完整 subscribers 凭证，通知总线按当前实例投递；不能返回空 delta、写入对话行或修改任务设置。资源订阅去重后实际 MCP 通知仍须到达当前页面，断开或换代后不得投递给旧页面。验收同时覆盖投影单测及真实 Agent、React 页面、MCP 服务的完整链路。

```mermaid
sequenceDiagram
  participant MCP as MCP 连接所有者
  participant Agent as Agent 实例登记
  participant Projection as 会话投影
  participant UI as 当前页面
  MCP->>Agent: 更新或失效事件
  Agent->>Agent: 校验连接代际和订阅凭证
  Agent->>Projection: 可信实时事件
  Projection->>UI: desktop continuous 或 web replayable 当前连接实时 delta
  UI->>UI: 按实例凭证匹配后处理
```

这些通知不写入历史或恢复快照；两种传输模式均由既有 publisher 处理，保持各自的连续交付和恢复语义。

`session/close` 的既有唯一关闭入口在条件关闭检查通过后，先停止页面工具调用、撤销本会话全部实例与页面工具登记、退订资源，再关闭 runtime 和会话 publisher。条件不匹配时不撤销任何页面；关闭不得等待仍在进行的采样模型回包，模型必须收到真实 abort，旧凭证之后不能重新使用。

## 初次打开等待连接

初次 mcp/uiOpenInstance 等待目标连接已有握手 Promise，等待不创建新连接，也不恢复失效授权。签发前再次核对会话记录、连接 identity 和 generation；会话退出、连接释放、维护、换源或换代均拒绝旧等待结果。已签发凭证的 validate/read/call 保持同步拒绝失效来源。
