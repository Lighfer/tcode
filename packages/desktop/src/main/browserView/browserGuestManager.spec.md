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

移植ZCode a9的scope/录制释放、旧guest迟到引用校验、列表与用户页面恢复修复。TCode现有workspace identity、remoteSessionId、Host授权、截图超时语义保留；Desktop zoom采用官方宿主布局补偿，避免CDP空闲detach导致页面反复缩放，不将品牌或官方账号分支复制回来。

定向验证：资源身份稳定与窗口隔离；release先于open的关闭屏障；同scope在途命令/录制未完成时不能返回released；其它workspace/remoteSession不能释放；legacy可用。最终真实Electron录制/截图/释放及窗口缩放由PC产物验收覆盖。

Desktop zoom放大/缩小统一由renderer以1/zoom布局并transform回画布，Main metrics不再携带scale，CDP鼠标/滚轮保持CSS像素，重连不额外缩放输入。纯几何与发送边界用例先证明旧分支失败；真实Windows显示125%与桌面放大/缩小、idle detach前后画面/截图/点击坐标需最终PC验收。
