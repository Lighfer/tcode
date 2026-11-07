# 内置浏览器页面加载失败的详情文本

## 行为

页面加载失败时，错误页显示一条主提示（按失败类型，如“该站点的 HTTPS 证书不受信任”），下方灰色小字是“页面加载失败：{详情}”。

- 详情只保留 Chromium 的错误码描述，例如 `ERR_CERT_AUTHORITY_INVALID (-202)`，便于排查。
- 通过 IPC 导航失败时，Electron 会把原文包成 `Error invoking remote method '<内部通道名>': Error: … loading '<地址>'`。内部通道名和完整地址不属于用户需要看的信息（地址栏已显示地址），展示前去掉。
- 主提示、重新加载按钮和“忽略证书校验”指引的判断仍只依赖加载失败的错误码，不依赖详情文本。

## 所有者

详情文本整理由 `embeddedBrowserHelpers.ts` 的 `normalizeBrowserLoadFailureMessage` 持有；`UnifiedBrowserView` 在写入错误态前调用，不在其他位置另行拼接。

## 验收

- 打开证书不受信任的 HTTPS 站点，错误页详情为 `ERR_CERT_AUTHORITY_INVALID (-202)`，不含 `tcode:browser-view-load-url` 和完整地址（`browserLoadFailureMessage.test.ts`）。
- 不带前缀或地址的原文（如 `ERR_CONNECTION_REFUSED`）保持不变。

## 加载中的停止入口

工具栏的刷新按钮在页面加载中变成“停止加载”（图标为 ×，标题 `browser.stopLoading`），空闲时才是“刷新”。慢页面加载期间地址栏已显示新地址、页面区域仍是上一页，用户靠这一位的变化区分“仍在加载”与“已卡住”，并可随时中止。

- 按钮形态由 `embeddedBrowserHelpers.ts` 的 `resolveBrowserReloadControl` 按 `browserState.isLoading` 决定；点击停止调用 `UnifiedBrowserView` 的 `handleStopLoading`，只执行 `webview.stop()`。
- 停止后的加载状态和地址栏由 webview 的 `did-stop-loading` 统一回写，不在停止处另设状态。
- 本条没有给标签页图标增加加载动画。

验收：加载中该按钮的提示为“停止加载”，点击后加载中止、按钮恢复为“刷新”，地址栏回到当前页地址。`browserReloadControl.test.ts` 覆盖形态切换与中英文文案；停止后的回写需在真实客户端用慢页面确认。
