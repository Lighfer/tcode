# 远端连接错误分类透传与操作日志恢复

窗口Host继续是远端连接注册表与部署事务所有者。服务器部署在真实阶段（`preflight`、`download`、`verify`、`extract`、`upload`、`install`、`restart`）分类并保留底层原因；Host 归一化后通过 `remote-workspace-connect-failed` 返回白名单中的 `errorCode`、合法 `phase` 与脱敏可读 `message`，未知外部 code/phase 不透传。旧 Host 消息不带 `code`/`phase` 仍兼容。

Main 是操作日志持久化所有者：在应用配置目录维护 `remote-operation-logs.json`，按目标环境键的 SHA-256 摘要索引，记录 `running`/`succeeded`/`failed`/`canceled` 状态、阶段、错误码、脱敏错误原因与最多 100 条结构化日志（`timestamp`、`phase`、`level`、`message`）。不保存原始目标对象中的主机地址、用户名、私钥路径等字段或任何凭据；传输进度按共享传输键合并。成功连接写入 `succeeded` 并清除失败字段，失败记录真实阶段与原因，取消记录 `canceled`。Main 在原 `requestId` 对应的 Promise 拒绝上附同 `code` 与 `phase`，`ConnectRemote` 结果向 Renderer 返回可选 `errorCode`/`phase`；不恢复 SourceServer 域或 ZCode 云端状态表。

Renderer 通过 `getRemoteConnectionOperation`（旧平台缺省时忽略）按目标、请求或 `latest` 读取最近一次操作；应用重启后表单无法重建目标时以 `latest` 读取最近一次操作。仅当状态为 `failed` 时在重开连接向导时恢复失败原因、阶段与日志，成功与取消路径不显示误导性失败状态。验证覆盖 Host→Main 白名单透传、旧消息兼容、临时目录持久化重读、脱敏与成功覆盖失败状态。

Renderer 展示由 `packages/ui/src/lib/remoteConnectionPresentationErrors.ts` 负责：已知 `REMOTE_CONNECTION_ERROR_CODES` 按当前界面语言映射为 `remote.error.*` 文案；未知码、`remote-connection-unknown` 兜底码与没有结构化 `code` 的异常保留原始 `message`，避免丢失 `spawn wsl.exe ENOENT` 等可排查原因。连接向导、重连提示、远程历史打开失败与任务断连原因都走同一映射，手机 bridge 返回的普通对象按属性读取 `code`，不依赖 `instanceof`。
