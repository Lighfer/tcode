# 窗口本地服务意外退出的通知与恢复

## 背景及规则

每个窗口有一个窗口级 Local Host（下称“本地服务”），承载该窗口的任务、会话、文件和远程连接的控制端。本地服务进程异常退出时，窗口里已有的连接和订阅同时失效。此前 Main 只清理内部登记，界面没有任何提示，窗口表现为点什么都没有反应；只有重新加载窗口才会重新创建本地服务。

规则：

- 判定意外退出：本地服务进程退出，且不是 Main 主动回收（`disposeHostProcess` 已登记的进程），窗口也没有销毁。窗口关闭、应用退出、窗口重新加载时旧进程被替换，都属于主动回收，不通知。
- Main 向该窗口发送一次“本地服务已退出”事件，只携带退出码；事件只描述进程事实，不改动任务、会话或远程连接状态。远程会话的断开仍由已有的远程会话关闭事件表达。
- Renderer 收到事件后显示常驻提示（复用现有 Toast 的警告样式）：本地服务已退出、退出码，以及“重启本地服务”和关闭按钮。提示不自动消失，也不持久化；同一窗口事件重复到达时只保留一条；窗口重新加载后随页面重置。
- “重启本地服务”由 Renderer 直接重新加载当前窗口（与应用错误边界的“刷新应用”一致，不新增 Main 接口）。重新加载时 Main 的 `dom-ready` 流程发现窗口没有存活的本地服务，会创建新的。不自动重启，避免进程反复崩溃时形成循环。重新加载会丢弃未提交的输入草稿，提示文案如实说明这一点。
- 仅 Desktop 提供该能力；Web 与手机远控的平台实现不提供订阅接口，界面不显示提示。

订阅与调用的隔离：

- RPC 服务端对单个订阅或调用的同步异常只终结该请求。建立订阅时抛出的异常（例如工作区身份与连接目标不一致）此前直接成为进程级未捕获异常，使整个 Host 退出。现在记录 warn 日志，内容包括通道名、事件名、该连接对应的会话与工作区身份以及底层错误，并丢弃该订阅，其他请求不受影响。
- 事件流没有错误响应类型，被丢弃的订阅不会再收到数据；调用类请求仍以错误响应返回给调用方。

## 所有者及接口

- Main 的 Host 进程退出处理（`desktopHostProcess.ts` 的退出监听与 `desktopHostExitNotice.ts` 的 `notifyWindowHostExit`）是“是否意外退出”的唯一判定方和事件发送方；Renderer 只展示与重新加载，不推断退出原因。
- 判定条件同时满足才发送：进程退出时仍登记为窗口本地服务（远程共享 Host 不在该登记里，断开由远程会话关闭事件表达）、不是 Main 主动回收、窗口未销毁。窗口在判定与发送之间销毁导致发送失败时记录 warn 并返回，不向外抛出。
- 事件通道为 Main 到 Renderer 的 `tcode:window-host-exited`，载荷 `{ exitCode: number | null }`。载荷类型 `WindowHostExitedEvent` 和通道名定义在 `@tcode/shared`。
- 平台接口 `IPlatformService.onWindowHostExited?` 订阅事件并返回取消函数；Desktop 平台工厂转发 preload 暴露的同名方法。
- 提示由 `WindowHostExitNoticeAttachment` 在 `RootShell` 中订阅并显示；文案键为 `windowHost.exited.*`，中英文都提供。
- ChannelServer 的订阅失败回调由 Host 提供，负责补充会话与工作区身份后写日志；回调自身抛错时回退到 `console.error`，保证失败不被吞掉。

```mermaid
sequenceDiagram
  participant Host as 窗口本地服务
  participant Main as Main
  participant UI as 窗口界面
  Host--xMain: 进程退出（非主动回收）
  Main->>Main: 清理登记，判定意外退出
  Main->>UI: tcode:window-host-exited（退出码）
  UI->>UI: 顶部常驻提示
  UI->>UI: 用户点击“重启本地服务”，重新加载窗口
  UI->>Main: 页面就绪（dom-ready）
  Main->>Host: 窗口没有存活的本地服务，创建新的
```

## 验收

1. 强制结束窗口的本地服务进程后，窗口顶部出现提示并显示退出码；点击“重启本地服务”后窗口重新加载，本地服务重新创建，任务与文件可正常使用。
2. 关闭窗口、退出应用、重新加载窗口替换旧进程时不出现提示。
3. 对订阅发送与连接目标不一致的工作区身份时，Host 进程不退出，日志包含通道名、事件名、会话与工作区身份；同一连接上的其他请求和订阅继续可用。
4. 事件重复到达时只显示一条提示；窗口重新加载后提示消失。
5. 新增测试覆盖 ChannelServer 订阅失败隔离（`packages/rpc/src/channelServer.test.ts`）、意外退出判定（`desktopHostExitNotice.test.ts`），以及提示的内容与重新加载回调（`packages/ui/test/windowHostExitNotice.test.ts`）。
