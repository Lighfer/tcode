# 桌面端官方 OAuth / 套餐 Webview 移除

## 行为

TCode 桌面端不再提供智谱 / Z.ai / BigModel 官方账号登录、支付回调或编程套餐内嵌 Webview。

- `tcode://` 只服务 workspace 打开与 share import
- Main 不注册、不转发 OAuth / payment deep link
- Preload 不再暴露 `registerOAuthState` / `onOAuthCallback` / `onPaymentCallback`
- Host 远程 workspace 不注册 `IOAuthService`、`ICodingPlanSubscriptionService`
- 启动强更不再请求 `zcode.z.ai /api/v1/client/configs`；官方强更缺省不拦截启动

MCP 服务器自己的 OAuth 不在本文件范围。

## Deep link 投递

Main 只在窗口的 renderer 发出就绪信号后，才把工作区打开与 `tcode://share/import` 转发给该窗口；就绪前收到的请求缓存在 Main，就绪信号到达时一次性投递给对应窗口。

- 就绪信号由 renderer 的 Root 平台监听 `useRootPlatformEffects` 发出：先注册 `onOpenWorkspacePath` 与 `onShareImport`，再调用 `platform.notifyRendererReady()`；Web 端该方法为空实现
- renderer 必须发出该信号：缺失时 Main 的缓存队列不会被清空，运行中的实例对分享导入与工作区打开请求没有任何反应
- 就绪信号同时会登记应用启动遥测；遥测总开关关闭（`TCODE_TELEMETRY_ENABLED=false`）时，上报在 `telemetryCore.sendReport` 入口终止，不发起网络请求

## 所有者

- Deep link：`desktopOAuthDeepLink` 只路由 workspace / share
- 窗口 chrome：普通 webview preload，不再切换 coding-plan 专用 preload
- 启动 gate：`forceUpdateGuard` 对官方远端配置 fail-closed（不拉、不拦）

## 验收

- 冷启动或二次实例收到 `tcode://oauth/...`、`tcode://payment/...` 时忽略，不向 renderer 投递
- 运行中的实例收到 `tcode://share/import?code=<分享码>` 后，无需任何额外操作即导入为新任务（E2E）
- 遥测总开关关闭时，启动遥测与每日活跃上报不产生任何网络请求（有单测）
- 启动不因官方 client configs 失败或缺失而阻断
- 远程 workspace host 服务集合不含 OAuth / Coding Plan 通道
