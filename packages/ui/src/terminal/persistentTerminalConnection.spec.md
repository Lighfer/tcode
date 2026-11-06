# 保活终端的连接换代

终端 registry 是 xterm、PTY id 与当前服务绑定的唯一资源所有者；组件卸载只移动 DOM，关闭标签才释放。相同持久 key 仅能在同一 workspace identity 与客户端命名空间复用；Host owner 结束后回收旧 owner 资源。连接代理更新不创建新 PTY，但必须先使旧回调失效、释放旧订阅，再绑定当前服务。输入和关闭读取条目的当前绑定，不能捕获首次创建时的服务。重复 dispose 只释放一次，旧代理迟到输出/退出不得写入当前终端。

验收包括服务 A→B 换代后写入/关闭只调用 B、旧回调无效、同代理重绑无重复订阅；相同路径不同 identity/namespace 不复用；显式关闭仍释放 PTY，隐藏/重挂保留 scrollback。保留桌面现有键盘/输入法路径，不增加手机输入预测或网络调用。

## 物理PTY所有者与事件顺序

本地复用现有窗口Host的hostId；Main已经以同一UUID作为databaseStartupId送入端口准入，Renderer仅投影该已验证metadata，不额外生成身份。远端的PTY服务注册来自connectionServices.terminalService，因此ConnectionEntry创建时生成一次不可变terminalOwnerId；逻辑session重绑generation及WSL workspaceGeneration均不能代表PTY所有者（它们会因重复bind改变而物理连接仍存活）。descriptor只读透传到既有Main、preload、远端session记录和Provider，不新增Host或第二状态store。

同ConnectionEntry的重复bind、同Host代理重绑owner稳定；物理连接或窗口Host重建才更换owner。registry回收仅约束当前workspaceKey，防止同窗口切到另一远端时清除其它工作区保活终端。旧caller没有metadata时保留原有回退，不推断假owner。

```mermaid
sequenceDiagram
  participant Host as 窗口Host/连接注册表
  participant Main as Main/既有端口桥
  participant UI as 远端session记录/Provider
  participant Registry as 终端registry
  Host->>Host: 创建连接一次生成物理owner
  Host->>Main: descriptor(owner)
  Main->>UI: scoped port + 只读owner
  UI->>Registry: 当前workspace/owner和服务代理
  alt 同物理owner
    Registry->>Registry: 保留xterm和PTY，重绑订阅
  else 物理owner已更换
    Registry->>Registry: 旧绑定失效并dispose，创建新PTY
  end
```

验收分两层：实际registry桥接测试覆盖重复bind稳定、多个逻辑session共享连接、物理断开重连换owner，以及迟到data/旧write隔离；Windows真实PTY层证明对应进程退出与重连后新进程工作，不以桥接替身代替后者。

### PTY创建未完成时的代理换代

pending create同样属于registry条目生命周期：组件detach不能取消并重建同owner的PTY。条目先记录最新服务代理与当前挂载视图的ready订阅；create完成后使用条目最新代理安装数据/退出订阅，并通知仍挂载视图更新terminalId、主题和resize。旧视图的ready回调随组件清理撤销。真正owner结束才取消该条目；迟到create结果只通过发起create的原服务回收孤儿，不能用新owner的同名PTY id回收新终端。

新增验收：create挂起→同owner新proxy重挂→完成create，仅一个PTY创建，当前代理可输入/订阅/resize；已释放旧代理迟到回调无效。create挂起→换真实owner→新PTY先返回相同id→旧create晚到，旧孤儿只在原owner释放，新owner仍可写。

### resize在途结果与代理/owner切换

resize的实际串行/coalesce由保活连接持有，视图只提交最新尺寸。旧proxy的resize在途时，同owner的新proxy追加尺寸须在旧请求结算后通过新proxy发送；真实owner更换则旧连接dispose，旧完成不得继续发新owner的PTY id。组件的异步完成以视图effect代际校验，旧finally不能清除新视图in-flight或递归使用旧services。测试使用resize barrier验证此实际闭包路径，真实PTY仍另验。
