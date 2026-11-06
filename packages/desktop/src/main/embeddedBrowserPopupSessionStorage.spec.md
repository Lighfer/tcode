# 内置浏览器派生标签页的会话存储继承

## 问题与范围

内置浏览器当前拒绝 Chromium 原生 popup，再由 Renderer 创建独立 webview。这使同源 window.open 创建的派生页丢失 sessionStorage，依赖页面会话的系统会在新页退回登录。当前 Electron 41.0.3 的本地对照已复现：原生子页可读父页测试值，TCode 子页读到 null。

用户已允许为案件系统的多层派生标签页修复此行为。此次改动保持现有 webview、浏览器模式、任务所有权与接管规则，补充同源派生页初次导航前的会话存储副本。其后父页、子页各自修改自身存储，采用正常浏览器的初始复制语义。

## 规则与所有者

- 主进程的 EmbeddedBrowserPopupSessionStorage 是待继承数据的唯一所有者。仅在来源页和目的地址都是 HTTP(S)、来源相同时准备副本。显式 noopener / noreferrer 不复制。
- Electron 的新窗口参数不包含链接 rel。可信 preload 在链接默认打开前同步标记同源链接的 noopener / noreferrer（含 \_blank 隐式断开来源关系），主进程只消费该来源及目的地址的一次标记。默认事件结束后清理，最长保留一秒；不修改网页的 window.open 或点击处理。普通脚本打开仍按其 features 判定。
- window.open 被拦截后，先在来源页读取当前会话副本，再发送现有 OpenBrowserUrl 事件。事件、标签状态和 webview 创建参数只携带一次性随机标识；不包含存储键值。
- Renderer 在派生 webview 创建时通过 webpreferences 传递随机标识。主进程校验来源宿主后将标识写入可信 preload 参数，并在 did-attach-webview 时绑定唯一目标 guest。
- 可信 preload 仅在主 frame 的同源 HTTP(S) 文档中同步申请副本，并在页面脚本运行前通过 executeInMainWorld 写入 sessionStorage。关于空白页、跨来源文档和子 frame 的请求均不消耗副本。
- 主进程核对标识、宿主、绑定 guest 与文档来源；消费成功后立即释放数据。标识只绑定一次、只消费一次，未使用数据 60 秒后释放，guest 或宿主关闭时释放。不落盘，不写入日志、模型轨迹或用户界面。
- 来源 guest 在复制期间被替换、销毁或发生跨来源导航时，放弃复制；按原有方式打开页面，不复用其它页面的登录上下文。
- 派生页可以继续打开下一层派生页；每次以直接来源页的当时状态生成新副本，并发派生相互隔离。
- 派生页在 Renderer 中继续保留普通 browser 标签，Agent 接管不重建 guest。截图准备必须同时匹配 browser-use 标签及拥有相同 workspace、remoteSessionId、ownerTaskId、tabId 的普通 browser 标签。两类标签共用截图合成呈现规则和同一 ready/release 握手；main 仍负责请求、guest/generation 与回执校验。截图结束不改变当前选中标签、用户 viewport 偏好或任务归属。
- 显式在地址栏打开、普通新建标签、系统外部浏览器、插件沙箱、恢复已有标签均沿用既有行为。此改动不模拟 window.opener，也不建立跨标签持续同步。

## 事件顺序

```mermaid
sequenceDiagram
    participant P as 来源网页
    participant M as 主进程唯一继承管理器
    participant R as Renderer
    participant L as 可信 preload
    participant C as 派生网页
    P->>M: window.open（拒绝原生窗口）
    M->>P: 读取当前同源会话副本
    M->>R: 现有 OpenBrowserUrl + 一次性标识
    R->>M: 创建 webview，携带标识
    M->>M: 校验宿主、绑定唯一 guest
    L->>M: 首次同源文档同步请求副本
    M-->>L: 返回副本并释放待继承记录
    L->>C: 在网页脚本前写入 sessionStorage
    C->>C: 正常执行登录检查
```

## 失败语义与验证

存储不可访问或副本过期时不无限重试，不读取其他 guest 作为兜底。网页仍按既有新标签流程打开；诊断日志仅描述复制失败，不记录内容或完整敏感地址。

先在 .agent-runtime 中增加针对错误宿主、错误 guest、跨来源、重复消费、过期释放、来源导航与独立副本的测试，再实现。真实 Electron 验证必须读取子页最早的内联脚本结果，覆盖并发、连续派生、父子独立、显式 noopener、跨来源、普通新标签和重载。随后在真实案件系统固定验证登录、主页“更多”、案件打开与查询，最后用原模型和参数做技能验收。执行类型、Lint 和架构检查，区分未覆盖场景。

依据：[MDN sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage)、[Electron 新窗口处理](https://www.electronjs.org/docs/latest/api/window-open)。
