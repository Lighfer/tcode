# REPL 浏览器截图匹配

`NodeReplRunResult` 是 Worker 返回的内容，不能作为浏览器截图或 CUA 应用身份的最终凭据。node-repl-host 主线程 broker 持有本次调用 token 和真实响应账本；工具结果的可信元数据必须来自该账本。

core/repl 公开 `matchBrowserScreenshotImageIndices(images, browserScreenshots)`，按 MIME 和完整 base64 字节匹配真实截图，每份账本截图只认领一个输出位置。它不改变图片字节、顺序或 CUA image/image_ref 配对，不从 Worker 自报的索引推导授权，不发送会话能力统计。

验收覆盖重复图片单次认领、MIME或字节不一致、多个真实截图、空账本和空图片。host 侧继续验证 token 生命周期、session/turn 归属、latest exact CUA frame 与伪造 Worker 结果，测试放入 `.agent-runtime/upstream-sync-3.17.2/qa/runtime`。
