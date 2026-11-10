# 浏览器实例控制权与Main资源释放

窗口内BrowserGuestManager继续拥有guest、浏览器资源身份与控制scope；Host仅转发已授权的session、workspace identity、remoteSessionId、clientMode和controlScopeId（原样转发，缺省时不补造），不建立第二份guest事实。Main为窗口资源创建一次backend id/generation，Host桥重建仍读取该资源身份；窗口关闭后旧代际拒绝。

每个控制实例以controlScopeId显式openScope，所有操作匹配同一资源代际、窗口、工作区、远端连接、会话和delivery kind。releaseScope先留下关闭屏障，拒绝迟到open或后续操作，然后取消并等待已准入命令、后台录制completion及实际CDP释放；失败可重试，不能提前声称已释放。只有closeTabs显式为true才关闭该实例的页面。旧caller缺scope继续沿legacy合同，不给其新scope权限。

会话ambient列表只是只读视图，可汇总同一路由的多个实例；操作权限仍按实例精确匹配，不放宽sameScope。列表meta必须描述实际返回列表。认领过的用户tab交回用户时保留当前scope归属；人类页面恢复只由当前workspace已有shell完成，不能从后台生成browser-use shell反复读取本地附件。

```mermaid
sequenceDiagram
 participant Runtime
 participant Host
 participant Main as 窗口BrowserGuestManager
 participant CDP as guest与录制
 Runtime->>Host: openScope(实例)
 Host->>Main: 当前路由+Main资源身份
 Main-->>Runtime: scope open
 Runtime->>Main: 经Host提交命令
 Runtime->>Main: releaseScope
 Main->>Main: closed屏障
 Main->>CDP: 取消并等待已准入操作/录制completion
 CDP-->>Main: 实际完成并detach
 Main-->>Runtime: released
```

guest销毁与CDP：guest WebContents在CDP仍attached时被销毁，api::Debugger走隐式析构，DevToolsSession随后向已释放的client派发在途通知，主进程访问冲突退出，整个窗口随之消失（Electron 41.0.3，上游minidump落在DevToolsSession::DispatchProtocolNotification）。销毁之后isAttached()、isCrashed()都抛Object has been destroyed，detach只能发生在销毁之前，所以守卫不改变销毁时机，只保证销毁发生时CDP已经断开：Main监听render-process-gone，WebContents尚存时立即detach；Renderer重建`<webview>`前经browserViewDetachGuest取得Main的detach确认，再递增key；Main在命令空闲（cdpIdleReleaseMs）、turn结束、session关闭时释放CDP，把暴露窗口收窄到命令在途期间，cdpIdleReleaseMs不为此调小，空闲detach会影响缩放、截图与点击坐标；Main自己关闭guest只经closeGuestWebContents，且总在detachGuest之后。没有守卫的来源是Renderer直接卸载`<webview>`、页面自行关闭、宿主页面导航、Chromium终止且没有render-process-gone，这些来源先归因，不在本规格内改变行为。本地对照复现（Windows，同一夹具，每个组合10次）：Electron 41.0.3上Main对仍attached的guest调用close()会让主进程崩溃，44.7.0不会；Renderer卸载`<webview>`、宿主页面导航、guest渲染进程崩溃后再卸载，带CDP在两个版本上都没有崩溃，含销毁时仍有在途命令、Worker与iframe子会话的场景。因此上述没有守卫的来源是不是线上崩溃的触发点没有被证实，以归因日志与转储为准。

```mermaid
sequenceDiagram
 participant Renderer
 participant Main as 窗口BrowserGuestManager
 participant Guest as guest WebContents
 alt render-process-gone先到
 Guest-->>Main: render-process-gone
 Main->>Guest: debugger.detach
 else Renderer重建webview
 Renderer->>Main: browserViewDetachGuest
 Main->>Guest: debugger.detach
 Main-->>Renderer: detach确认
 end
 Renderer->>Guest: 卸载webview
 Guest-->>Main: destroyed
 Note over Main: CDP已断开，不写归因行
 Note over Main: 未经守卫直达destroyed且CDP仍attached：detachGuest之前写归因行
```

销毁归因只写日志，不改变命令语义。GuestDestroyAttributionTracker（browserGuestDestroyAttribution.ts）是归因事实的唯一记录者：按guest对象登记attach时的guestId、最近一条CDP命令、Main的close调用与render-process-gone，记录随guest回收，不新增ManagedTab状态。Main的destroyed监听在detachGuest之前、仅当CDP仍attached时以warn级别写一行`[browser-use] guest 销毁时 CDP 仍为 attached`，字段为tabId、guestId、trigger、tabLifecycle、origin、guestLifecycle、pending（未settle的CDP命令数）、lastCdpMethod与msSinceLastCdp（最近一条CDP命令的方法与开始后的毫秒数，没有命令时均为none）、mainClosed（Main是否已对该guest调用close）、renderGone（见过的render-process-gone退出原因，没有为none）。trigger为main-close（Main已close，优先于gone）、render-process-gone（见过gone事件）、unattributed（二者皆无，Renderer卸载、页面自关、宿主导航、Chromium终止都落在这里，靠Renderer日志区分）。guestId在attach时登记，不在已销毁对象上读取。Renderer在生产构建经logger.lifecycle记录`<webview>`节点离开DOM（trigger为ref-null、component-unmount、should-mount-flip）、`<webview>`的close与destroyed事件、guest renderer异常退出；这些行带guestReported（含webContentsId），与Main日志的guestId按时间关联。

销毁引发的主进程崩溃要靠转储确认，转储的启动条件、目录与保留策略见`../desktop-crash-capture.spec.md`。

移植ZCode a9的scope/录制释放、旧guest迟到引用校验、列表与用户页面恢复修复。TCode现有workspace identity、remoteSessionId、Host授权、截图超时语义保留；Desktop zoom采用官方宿主布局补偿，避免CDP空闲detach导致页面反复缩放，不将品牌或官方账号分支复制回来。

定向验证：资源身份稳定与窗口隔离；release先于open的关闭屏障；同scope在途命令/录制未完成时不能返回released；其它workspace/remoteSession不能释放；legacy可用；销毁归因用线上同形序列（attach、截图、0.4秒与1.2秒后destroyed）断言归因行字段，Renderer生产构建下节点离开、close、destroyed、gone都写入主日志；最终真实Electron录制/截图/释放及窗口缩放由PC产物验收覆盖。

Desktop zoom放大/缩小统一由renderer以1/zoom布局并transform回画布，Main metrics不再携带scale，CDP鼠标/滚轮保持CSS像素，重连不额外缩放输入。纯几何与发送边界用例先证明旧分支失败；真实Windows显示125%与桌面放大/缩小、idle detach前后画面/截图/点击坐标需最终PC验收。
