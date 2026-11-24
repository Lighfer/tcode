# 独立 CLI 会话 runtime adapter

依据 CLI 会话控制设计：公开工厂 `createCliSessionControlRuntime({ workspace, sessionStore, createRootApp, limits? })` 返回 `control`、`attachRoot(app, provenance)`、`close()`；业务 DTO、8 操作和 wait 规则均复用 `@tcode/session-control`。

本 adapter 是本进程托管 roots 的生命周期 owner。可信独立 CLI 启动装配先创建 manager，再把 control 绑定到当前根，最后 attachRoot。来源标记由可信启动注入：`new-independent-root` 的当前主根可读写，`unverified-history` 只证明调用身份，不可写。独立 CLI 装配给根会话的可信上下文带 `readAnyLocalSession`：list/read 读本机 CLI 会话库（列表默认只列根会话，按最近更新排序，有界扫描），按 ID 可读任意会话；非托管会话 status 为 unknown、只宣称 readSession，读取不恢复 runtime、不认领 owner。正文只返回 active 分支，并按产品对话界面同一判据（`active-transcript`）过滤隐藏提醒。
