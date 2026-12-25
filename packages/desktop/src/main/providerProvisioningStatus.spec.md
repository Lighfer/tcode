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

## 目标设备的设置写入与回滚

连接设置的值和操作版本归目标设备的设置服务持有。首次连接时，账号域和连接选择都相同就跳过该项写入，继续同步个人模型。源端不传目标设备的版本。若选择有变化，目标端以读取时的域、选择和操作版本作为写入条件，旧设置没有操作版本时按 0 比较。

```text
窗口 Host 发送模型配置 → 目标服务读取设置及版本
                         ├─ 选择一致 → 保留目标端原设置和版本
                         └─ 选择不同 → 设置服务在写锁中核对版本并提交
                                     ↓
                    更新个人模型并刷新 → 保存同步结果
                                     └─ 失败 → 仅当本次提交的值与版本仍匹配时恢复旧选择
```

回滚也是一次新的设置操作。写锁内的版本校验失败即表明本次未写入，即使另一窗口在同一毫秒选择了相同的值，也不能回滚对方的操作。写入成功后若另一窗口重新选择相同的值，须保留该窗口较新的版本。验收使用实际设置服务，覆盖新设备、已有选择、同步期间发生写入、后续刷新失败和同值重选。首次连接失败不发布工作区，并允许修正后重新连接。此流程不恢复官方账号登录或官方凭据同步。
