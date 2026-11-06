# 桌面窗口与应用图标恢复

## 规则与所有者

- Windows 窗口被完整遮挡后重新获得焦点时，沿 `attachWindowsWindowRepaint` 的现有调度立即重绘，再在 32 毫秒后重绘一次。重复事件替换待执行的第二次重绘；窗口或 webContents 已销毁时不访问绘制接口。不关闭 GPU，不重载 Renderer，不改变会话和 Host。
- macOS 应用图标由 `editors.ts` 解析。先解析 `.icns` 并缩放到 32×32；非空但 alpha 全为零的图标也视为失败，再异步调用 NSWorkspace 绘制 32×32 PNG，最后才调用 Electron `getFileIcon`。NSWorkspace 失败或透明时记录原因并继续原有兜底。
- 图标 Promise 缓存仍由 Main 独占，以 bundle 路径为键；并发调用共享解析，成功结果在进程内复用，返回 null 或拒绝时仅逐出当前 Promise，允许后续重试。Windows 原有应用标识和打开方式不变。

```mermaid
sequenceDiagram
  participant Caller as 文件应用菜单
  participant Main as Main 图标缓存
  participant OS as macOS
  Caller->>Main: 获取 bundle 图标
  Main->>Main: 复用 Promise 或解析 icns
  alt icns 缺失或透明
    Main->>OS: 异步 NSWorkspace 绘制
    OS-->>Main: PNG 或失败
    Main->>Main: 必要时 getFileIcon 兜底
  end
  Main-->>Caller: 图标或 null
  Main->>Main: 失败时逐出当前缓存项
```

## 验收

1. Windows 的 focus、show、resized 都立即重绘；32 毫秒内重复事件仅保留一次尾帧重绘，销毁后不绘制。
2. 非透明 icns 不启动系统进程；透明 icns 与缺失 icns 使用 NSWorkspace，非透明 NSWorkspace 输出不进入通用图标兜底。
3. NSWorkspace 拒绝、空图或透明输出回退；同一路径并发仅执行一次解析，最终失败不阻断后续查询。
4. 受控 Main 方法／Electron 端口测试不能替代 Windows 实际遮挡恢复及 macOS 原生图标验收；macOS 安装与实机验收延期。
