# 远程工作区的动态工作流用户模式

桌面 Local Host 拥有动态工作流用户设置的唯一权威。桌面附加的 SSH、WSL、Docker 远程 Host 读不到桌面设置文件，必须由桌面把当前选择推送给它。本规格只接通现有 `syncDynamicWorkflowUserMode` 方法和窗口连接 registry，不增加协议字段、持久化、远程设置副本或新服务。

## 状态所有权

- `settingService` 持有用户选择。`disabled`、`onDemand`、`alwaysOn` 原样传递，重置或跟随默认传递 `undefined`，现有协议写为 `{}`。
- Desktop Local Host 的远程模式协调器持有本窗口当前期望模式和单调递增的同步版本。每个在线连接只由它安排顺序，远程 Host 不保存桌面设置，也不再次转发。
- 窗口连接 registry 持有物理连接的建立、在线、断开和重连。连接身份使用 registry 返回的远程 Agent 服务对象，不使用工作区路径或展示用目标字符串匹配。
- UI 继续以现有 `useDynamicWorkflowUserModeSync` 调用本地 `ITCodeAgentService.syncDynamicWorkflowUserMode`。本地服务在转发完成后才返回，UI 随后作废草稿并重读快照。

## 事件顺序

```mermaid
sequenceDiagram
  participant UI as 设置界面
  participant Local as 桌面本地 Agent 服务
  participant Sync as 远程模式协调器
  participant Reg as 窗口连接 registry
  participant Remote as 远程 Host Agent 服务

  UI->>Local: syncDynamicWorkflowUserMode(新选择或重置)
  Local->>Local: 读取设置并排队重发本地 CLI 策略
  Local->>Sync: forward(当前用户模式)
  Sync->>Sync: 增加同步版本，记录最新期望模式
  Sync->>Remote: 按连接串行推送最新模式
  Remote-->>Sync: 已记录并排队远程 CLI 策略
  Sync-->>Local: 所有在线连接已尝试最新版本
  Local-->>UI: 返回
  UI->>UI: 作废草稿和 slash 目录，再重读

  Reg->>Remote: 物理连接建立并创建远程服务
  Reg->>Sync: onConnectionReady(连接已在线)
  alt 尚无已知模式
    Sync->>Local: 读取当前用户选择
    Local-->>Sync: 模式或重置
  else 已有最新模式
    Sync->>Sync: 复用最新版本，不重新读取
  end
  Sync->>Remote: 推送当前模式
  Remote-->>Sync: 成功或报告旧服务不支持
  Sync-->>Reg: 首次推送已结束
  Reg-->>UI: RemoteWorkspaceConnected
```

## 顺序与并发约束

1. 首次连接没有已知模式时只发起一个设置读取。读取完成前如果设置变化已进入协调器，读取结果失效，不得在较新版本之后再次推送旧值。
2. 每个连接同一时刻至多有一个进行中的推送。推送期间到达的新版本只更新最新期望模式，前一次完成后再发送最新版本，中间版本可以合并。
3. 因此连接首次读取与用户设置并发时，最终落地值一定是较新的设置版本。在线设置变化也按相同规则等待所有连接尝试最新版本后返回。
4. registry 在调用就绪回调前把物理连接标记为在线，使并发设置变化能够发现该连接。就绪回调完成前 `connect` 不返回，远端连接成功消息不得先于首次模式落地。关闭连接后从在线快照移除，重连产生新服务对象并立即获得当前最新版本，不重新读取桌面设置。
5. 协调器只接受 registry 当前在线快照中的远程 Agent 服务。它不调用本地 Agent 服务，因此本地回调触发转发后不会再次进入本地回调。远程 Host 的本地服务装配不注入该桌面转发回调。

## 失败语义与兼容

- 单个远程连接不认识该方法、连接已关闭或调用失败时，通过错误回调记录具体远程目标和底层错误。该连接记为已尝试当前版本，不循环重试同一版本，也不阻止其它远程连接。
- 推送失败不阻断其它连接，也不阻断旧远程服务继续建立连接。用户下一次改变模式或物理重连后可以再次尝试。
- 首次设置读取失败会记录错误并允许连接继续建立。后续用户设置变化仍会建立已知模式并推送。意外的本地转发错误向调用者传播，不静默丢弃。
- 模式同步不持久化到桌面以外的位置。远程 Host 仅把它保存在当前进程，重连时由桌面重新推送。退出应用或切换窗口不需要迁移数据。
- 手机远控和桌面连续连接共用 Host 中的模式事实，本改动只同步 Host 级控制状态，不改变会话流、重放队列、附件或移动端恢复语义。

## 验收

- 初始值依次覆盖 `disabled`、`onDemand`、`alwaysOn` 和重置，重置发送 `{}`。
- 设置变化在首次读取或首次推送尚未完成时到达，不产生旧值覆盖新值的逆序调用。
- 多个远程连接中一个失败或返回方法不存在时，错误被报告，其它连接仍收到最新模式，连接本身不被拒绝。
- 在线设置变化只抵达当前在线连接，关闭的连接被移除，重连的新服务在连接就绪前获得当前最新模式。
- 本地 Agent 服务的同步 Promise 等待远程转发结束，返回后才允许现有 UI 进入草稿作废和重读。
