# 模型配置同步状态与重试

模型同步状态仍由Main既有ProviderProvisioningEnvironmentCoordinator的lane持有：registration已归属一个真实remoteSessionId，environmentKey沿原算法，同环境多注册复用一次执行。状态只读running及最近一次完成的时间/结果/白名单阶段码；不公开信封、凭据或远端自由文本，不持久化第二份同步结果。

Renderer经IPlatformService读取/重试当前连接。Main先按现有routesBySessionId核对请求窗口及真实连接，不能用另一窗口的sessionId读状态或触发执行。没有现有lane时返回none，重试不新开Host、Agent或远程连接。user-retry仅由Main发出，Host配置变更通知不可请求此触发。

用户重试只递增原lane.generation并加入原drain；执行中的首次上线失败后，若用户重试的代际尚未完成则再启动原drain，不能把首次失败当成本次重试已经执行。首次上线失败继续阻止发布远端工作区，已连接后的失败记录在原lane并保留原warning反馈；不自动反复重试。

```mermaid
sequenceDiagram
 participant UI as 模型状态投影
 participant Main as 原连接路由
 participant Lane as 原Environment lane
 participant Host as 原配置/凭据owner
 UI->>Main: remoteSessionId读取或显式重试
 Main->>Main: 核对窗口路由归属
 Main->>Lane: 查询或推进原generation
 Lane->>Host: 原执行回调
 Host-->>Lane: 成功或固定阶段码
 Lane-->>UI: running/lastResult
```

验收包括无lane零执行、同环境多注册、首次失败期间重试代际不丢失、waitForIdle等待完整尾随执行、窗口越权拒绝、Host源通知不能传user-retry。实际远端配置与凭据写入仍沿原Provisioning集成验证，不以纯协调器测试代替。
