# 共享 Node REPL 宿主与可信调用账本

Browser Use 与 Computer Use 共用同一个内部 node-repl-host；它不作为用户可管理插件展示。宿主负责每次 js 调用的准入、Worker、主线程调用账本、两个领域 broker 和结果组装，MCP 连接池仍拥有共享连接及维护暂停，插件仅提供领域文档、技能与资源。

每次调用由主线程按可信会话/turn/trace 元数据创建唯一 token。Browser broker 代理与 CUA broker 仅凭该 token 追加本次真实成功产生的截图、应用身份和调用事实；Worker 结果与 cell 可写的 responseMeta 都不是这些事实的来源。token 不得跨会话、turn 或调用世代复用，调用结束/取消/reset 后失效。截图下标只按账本中真实截图的字节匹配，CUA 最新 image/image_ref 原子对过滤、逐字节去重和权威绑定保持不变。不新增 session-features 标签或使用信息上报。

无进展提示采用官方的同代码、同结果与调用量阈值，按 session/turn 隔离；一次调用最多一个提示。提示不改成功/失败语义、不硬停有效长程任务，也不宣称必然自动结束。缺 turn_id 不推断轮次。

Computer Use 文本选择返回带 `ax_error` 的 `possibly_sent` 回执时，宿主将其作为未能确认的调用错误传给 SDK，同时保留原始回执及已派发的不确定性；调用方应先观察，不得自动重试。正常回执和其他工具结果保持原样。

粘贴返回 `action_sent=true`、`dispatch_status=possibly_sent`、`retry_action=false` 时，同样通过标准错误中断 SDK，提示结果未确认、可能已发送且先观察。保留原始内容与回执，不推断粘贴失败或添加不存在的原生错误；确认成功的粘贴结果保持原样。

```mermaid
sequenceDiagram
  participant Pool as MCP连接池
  participant Main as 宿主主线程
  participant Ledger as 调用账本
  participant Worker as JS Worker
  participant Broker as Browser/CUA broker
  Pool->>Main: 可信调用元数据与取消信号
  Main->>Ledger: open(session/turn/generation)
  Ledger-->>Main: 本次唯一token
  Main->>Worker: 本次broker地址与token
  Worker->>Broker: 领域请求
  Broker->>Ledger: 按token验证并记真实结果
  Worker-->>Main: 非可信内容结果
  Main->>Ledger: 读取事实并关闭token
  Main-->>Pool: 事实约束的MCP结果/无进展提示
```

测试位于 `.agent-runtime/upstream-sync-3.17.2/qa/plugins` 的独立 QA 工程，不登记产品锁 importer。验证伪造 Worker 消息/responseMeta、跨 session token、取消后迟到请求、reset、并发、真实 broker 失败、截图匹配/最新帧/重复图、正常长程调用与同结果提示。真实浏览器/Computer Use 还需最终包实际调用；原生包维护先释放 node_repl 再关闭 helper，成功失败均恢复 admission，既有会话下一次调用可恢复。
