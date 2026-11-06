# 草稿插件页面与预热会话

DraftSessionPrewarmCoordinator是workspace identity、pane及transport共同定义的草稿会话创建/提升/失效唯一所有者。面板登记只投影有效session，不创建会话；插件页面通过现有预热binding.retain保活，不建立第二份草稿事实。

首发若预热创建仍在途，waitForSession等待当前订阅代际，不另行createSession。离开/重进、工作区或transport换代后旧等待必须拒绝；创建失败允许下一次明确发送经原owner重试。首发beginPromotion先占生命周期，原CommandInbox准入收口后promote同一session；结果未知时cleanup不删。

草稿面板可以在首发前请求工具权限。主区交互组件必须采用当前真实session或预热binding的effectiveSessionId，并且只消费同一session的snapshot；不能要求已经有持久任务ID。Composer按阻塞交互隐藏时，权限/问答入口必须在同一dock可达。授权和首发提升仍使用原预热session，不建立临时并行session，不把审批意图应用到下一草稿。

页面retain可在Composer卸载后保留未提升会话；最后展示订阅和页面引用都释放时才回收。真正换代/失效通知页面撤销，先关闭页面资源再释放retain；首发提升保留页面与session，并立刻脱离草稿槽位供下一草稿使用。权限授予只更新既有草稿intent与Runtime内存权限；持久化由真实首发完成，不提前创建任务父行。

```mermaid
sequenceDiagram
 participant Pane as SessionPane
 participant Draft as 草稿协调器
 participant App as 插件页面
 participant Host as 页面宿主
 participant Runtime
 Pane->>Draft: acquire
 Draft->>Runtime: 单次createSession(draft)
 Draft-->>Pane: binding
 Pane->>App: 有效session投影
 App->>Draft: retain
 Pane->>Draft: 首发waitForSession/beginPromotion
 Pane->>Runtime: 原CommandInbox准入
 Runtime-->>Pane: accepted
 Pane->>Draft: promote同session
 Note over App,Draft: 页面不因提升失效
 App->>Host: 释放页面
 Host->>Runtime: 先取消原scope/instance在途callId
 Runtime-->>Host: 原取消回执与权限终态
 Host->>Runtime: 再关闭原instance与页面资源
 Host->>Draft: 资源释放后release retain
```

验收覆盖：创建barrier期间并发wait只产生一次创建；旧订阅等待不能借新草稿发送；retain跨卸载保持且最后释放清理；promotion不关闭页面或删除session；transport/失效通知撤销；真正首发持久化不触发外键失败。页面资源关闭、只读pane不暴露草稿入口与实际PC面板首发另做集成验收。
