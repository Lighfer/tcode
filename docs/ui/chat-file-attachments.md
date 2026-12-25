# 对话附件与预览

对话输入框与已发送消息共用同一套附件能力：文本类、PDF、视频、Office/PPTX 可预览，
图片进入图片预览；其它类型保持静态，不提供可点击入口。预览读取沿用原消息行的
`attachment/read` 授权，不新增按任意路径读取的接口。

## 附件预览落点

```text
点击附件卡片
  ├─ 图片 -------------------------------------> ImagePreviewDialog（只含图片，可左右切换）
  ├─ PreviewPane 能预览的格式（文本、PDF、视频、docx/xlsx/xls/xlsm/pptx）
  │    ├─ 当前端有右侧面板（桌面、宽屏 Web）--> 右侧面板「附件预览」tab（复用文件预览 PreviewPane）
  │    └─ 手机 /remote 移动壳 ----------------> ChatMediaAttachmentPreviewDialog（文本/PDF/视频弹窗）
  └─ 其它（zip、旧版 doc 等）------------------> 不可点击
```

- 可点判定集中在 `packages/shared/src/media-preview.ts` 的
  `resolveAttachmentSidePanePreviewKind`（UI 经 `packages/ui/src/lib/chatAttachmentMetadata.ts`
  的 `resolveAttachmentPreviewKind` 调用），与 Agent 授权共用。已发送的消息中，话题历史（`topic-history`）与
  长粘贴文本（`clipboard-text`）在有读取权限时使用文本弹窗，不进入右侧面板。
  输入框里的粘贴文本只显示来源和已知行数，编辑时恢复的文件引用没有行数就省略计数。
- 判据是「当前端有右侧面板」：宿主只在有右侧面板的布局把 `onOpenAttachmentPreview` 下发到
  `SessionPane`；手机远控移动壳不下发。不能用 `onOpenCodeViewer` 判断，移动壳也会下发抽屉预览。
- 有右侧面板时视频不进入图片 gallery；无右侧面板时保持图片 + 视频 gallery，文本附件使用
  `ChatMediaAttachmentPreviewDialog` 的文本弹窗，修复过去点击文本附件无反应的问题。
- tab 内容直接复用文件预览组件 `PreviewPane`，通过 `readSource` 注入附件读取来源：
  已发送附件经 `attachment/read`（精确 session、ref、row target 与原始序号）读取，单次不超过
  512 KiB，PDF/PPTX 的大分段在 renderer 拆开拼回；输入框附件持有 Blob 或已授权的本机路径，
  tab 自己创建并回收 objectUrl，与输入框附件生命周期解耦。
- Markdown 在附件 tab 默认显示原文（带高亮），可切到预览；读取失败统一显示本地化的
  「这个附件已无法预览。」，原始错误写日志，tab 不自动关闭。
- 读取来源随 tab 挂载创建，卸载或关闭 tab 时 abort 在途请求并 revoke 本模块创建的 objectUrl；
  不加超时。

## tab 身份与去重

```text
已发送附件：attachment-preview:<workspaceKey>:sent:<sessionId>:<ref>
输入框附件：attachment-preview:<workspaceKey>:composer:<输入框附件 id>
同身份再点 -> 只激活已打开的 tab，不新开
```

`workspaceKey` 使用 `workspaceIdentity?.trim() || workspacePath`；远程附件同时携带
`remoteSessionId`，预览组件经 `V4PaneConversationProvider` 按同一工作区身份读取附件。

## 实现入口

- `packages/ui/src/attachment-preview/`：`AttachmentPreviewSidePane.tsx`、`attachmentReadSource.ts`。
- `packages/ui/src/lib/workspaceSidePane.ts`：`openAttachmentPreviewSidePane`、可见性归属与草稿迁移。
- `packages/ui/src/hooks/useAppPanels.ts`：`handleOpenAttachmentPreview`。
- `packages/ui/src/v4/ConversationComposer.tsx`、`ConversationRowView.tsx`：输入框与已发送附件的点击落点。
- `packages/ui/src/app-shell/AnimatedSidePanePanel.tsx`：右侧面板 tab 渲染分派。
- 服务端授权与读回校验：`packages/shared/src/media-preview.ts`、
  `apps/tcode-cli/packages/bootstrap/src/tcode-protocol-v4/v4-gateway.ts`、
  `v4-gateway-binary-cache.ts`、`packages/bootstrap/src/app/prompt-attachment-data-url.ts`。

## 回归测试

- `packages/ui/test/attachmentPreviewSidePane.test.ts`：输入框与已发送附件的 tab 身份、去重与工作区隔离。
- `packages/ui/test/attachmentReadSource.test.ts`：Blob/已发送/本机路径读取来源、分段拼接、objectUrl 登记与错误收口。
- `packages/shared/src/media-preview.test.ts`：可点类型判定与读回 MIME 校验。
- `apps/tcode-cli/packages/bootstrap/src/tcode-protocol-v4/` 授权读取与 data URL 解码测试。
