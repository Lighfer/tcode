# 共享 Node REPL 宿主与可信调用账本

Browser Use 与 Computer Use 共用同一个内部 node-repl-host；它不作为用户可管理插件展示。宿主负责每次 js 调用的准入、Worker、主线程调用账本、两个领域 broker 和结果组装，MCP 连接池仍拥有共享连接及维护暂停，插件仅提供领域文档、技能与资源。

每次调用由主线程按可信会话/turn/trace 元数据创建唯一 token。Browser broker 代理与 CUA broker 仅凭该 token 追加本次真实成功产生的截图、应用身份和调用事实；Worker 结果与 cell 可写的 responseMeta 都不是这些事实的来源。token 不得跨会话、turn 或调用世代复用，调用结束/取消/reset 后失效。截图下标只按账本中真实截图的字节匹配，CUA 最新 image/image_ref 原子对过滤、逐字节去重和权威绑定保持不变。不新增 session-features 标签或使用信息上报。

无进展提示已在 0.7.1 撤销，0.7.2 宿主不再按同代码、同结果或调用量追加提示，也不再为提示写 stderr。CLI 的重复输出保护属于独立能力，不受本包影响。

Computer Use 文本选择返回带 `ax_error` 的 `possibly_sent` 回执时，宿主将其作为未能确认的调用错误传给 SDK，同时保留原始回执及已派发的不确定性；调用方应先观察，不得自动重试。正常回执和其他工具结果保持原样。

粘贴返回 `action_sent=true`、`dispatch_status=possibly_sent`、`retry_action=false` 时，同样通过标准错误中断 SDK，提示结果未确认、可能已发送且先观察。保留原始内容与回执，不推断粘贴失败或添加不存在的原生错误；确认成功的粘贴结果保持原样。

## 跨调用句柄提醒

每次 `js` 调用使用新 kernel，绑定不跨调用保留。结果仅在错误为 `ReferenceError` 且消息精确匹配 `agent`、`tab`、`browser`、`app` 的未定义句柄时才追加能力中立的恢复提醒，提醒紧跟错误文本且最多追加一次；`TypeError`、其他未定义变量、非精确消息和成功结果不追加。工具描述同步声明绑定不跨调用，宿主握手版本随结果行为升至 `0.7.2`，官方插件定义、SEA 资源清单与测试同步该版本。

## 结果组装

`toMcpRunResult(run, facts)` 只把 Worker 返回的 `run` 当作内容，可信 key 只取主线程账本 `facts`。结果按以下顺序组装：

1. 先合并 `structuredResults`、嵌入结果与 `responseMeta` 的 `_meta`，再无条件丢弃可伪造的浏览器截图下标、CUA 应用关联与宿主 CUA 应用 key；只按账本里的 `cuaApps` 写回目标应用身份，不写 session-features 标签或任何用量信息。
2. CUA 多个带截图的结构化结果只保留最后一对 `image` + `image_ref`（`isOfficialCuaImageRefText`），并同步丢弃旧帧同结果的紧凑元数据文本副本（文本等于该结果 `structuredContent` 的 `JSON.stringify` 的结果）；其他文本与错误详情保留。
3. `OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY` 只取保留图片所在结构化结果的 `_meta` 值；`run.error` 时不写该字段，存在结构化结果但没有保留帧时删除该字段。静默截图即使带校验元数据，也不能覆盖可见帧的校验信息。
4. `run.error` 时仍传递失败结构化结果里的恢复说明文本，但排除与 `run.error.message` 重复的文本以及失去图片的帧引用（`isOfficialCuaImageRefText`）；错误文本与裸句柄提醒仍位于尾部文本块。
5. 全部内容块组装完成后，把 `image` 及紧随其后的帧引用文本作为原子对一起前置，其余块保持原有相对顺序；浏览器截图下标改为按最终 `orderedContent` 中的图片位置重新匹配账本里的真实截图字节，再回写到最终 content 下标。

```text
structuredResults / embedded / responseMeta
  → 合并 _meta，丢弃可伪造 key（截图下标、CUA 应用关联）
  → keepLatestCuaFrame：保留最后一帧 image + image_ref 与同结果紧凑元数据
  ├─ run.error → 失败工具恢复文本（排除重复错误与孤立帧引用）+ 错误尾部提醒
  └─ 成功 → logs / => result / structuredContent / 逐字节去重图片
  → 媒体前置（图片与紧邻帧引用一起前移）
  → 按最终位置重新匹配账本截图并回写浏览器截图下标
```

## 构建身份

`scripts/build.mjs` 在生成 `dist/mcp/server.js` 后写入 `dist/build-identity.json`。文件保留 `cuaHelperBuildId` 字段，并追加产物 `server.js` 的 SHA-256（`serverSha256`，十六进制小写）。每次构建只读取产物一次，用同一份字节完成可选的 build id 折叠校验与摘要计算。bootstrap 的 `buildIdentityPath` 按文件内容比较，所以同版本 `0.7.2` 的旧缓存即使版本号不变，也会在 `serverSha256` 变化时重新 seed。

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
  Main-->>Pool: 事实约束的MCP结果
```

包内回归位于 `test/`，使用 `node:test` 精确断言不追加无进展提示、裸句柄提醒、多帧与静默截图校验、失败恢复文本、媒体前置、截图下标映射、伪造元数据丢弃与构建身份字段。真实浏览器/Computer Use、重建后的 `dist`、打包产物与最终客户端还需主代理集中验收；原生包维护先释放 node_repl 再关闭 helper，成功失败均恢复 admission，既有会话下一次调用可恢复。
