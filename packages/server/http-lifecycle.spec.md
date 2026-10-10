# Web 服务端退出与旁路控制

HTTP 适配器拥有其 WebSocketServer、浏览器连接及未转接的远程连接，ServiceCollection 拥有业务服务和应用级 Hub 控制监督器。
退出不能只关闭 HTTP 请求而遗留升级后的 WebSocket，也不能让 Hub 长轮询或进程锁留住服务端。

## 规则

- `closeHttpServerAndWait` 是 HTTP 适配器的幂等关闭入口；拒绝新的升级，关闭该适配器已接纳的 WebSocket，释放未转接的远程连接，再等 HTTP 监听停止。
- SIGINT/SIGTERM 先停止并等待应用级服务资源（包括 Hub 控制所有者），再关闭 HTTP 适配器。相同资源只进入一次退出过程。
- 手机继续采用 web-remote-replayable；服务端退出不保存新的任务队列或快照，恢复仍由既有 Host 所有者处理。
- Desktop 的实时连接仍采用 desktop-continuous；只释放传输资源，不增加第二个任务所有者。

```mermaid
sequenceDiagram
  participant Entry as 服务端入口
  participant Owner as 应用级服务与 Hub 监督器
  participant HTTP as HTTP 与 WebSocket 适配器
  Entry->>Owner: 取消旁路并等待资源释放
  Owner-->>Entry: 控制锁已释放
  Entry->>HTTP: 幂等关闭
  HTTP->>HTTP: 拒绝升级，终止已接纳连接
  HTTP-->>Entry: 监听停止
```

## 验收

测试文件和证据放在 .codex-runtime。实际连接 `/ws` 后退出，两次关闭共用同一过程，socket 断开且监听停止；
没有连接时也能退出；已释放所有者的同一配置根可以重新启动 Hub 控制服务。不能用固定 sleep 代替资源退出事实。
