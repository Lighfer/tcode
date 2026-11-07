# Markdown 文件预览

文件树、代码评审等入口打开 `.md` 文件并选择“预览”时，由 `previewPaneContent.tsx` 交给 `MarkdownPreviewContent`，再由 `MessageResponse` 渲染。聊天消息复用同一个 `MessageResponse`，但没有“所在文件”。

## 相对路径的解析基准

- 预览里的相对图片和相对链接以 Markdown 文件所在目录为基准，与通行的 Markdown 语义一致：`sample.png`、`./img/a.png`、`../assets/a.png` 都相对该文件的目录。
- 解析结果必须仍在工作区内。`..` 越过工作区根的目标不改写，保持不可用，不去猜测其他位置。
- 文件在工作区外，或无法判断所在目录（缺少文件路径或工作区路径）时，退回按工作区根解析，与改动前一致。
- 绝对路径、`~/` 路径、`file://`、`http(s)`、`data:`、`#` 锚点不改写。只改写原本就会被当作本地文件目标的写法：带路径分隔符的相对路径、带扩展名的裸文件名，以及以 `../` 开头的路径。
- 聊天消息里的 Markdown 没有所在文件，继续按工作区根解析，不受影响。

## 代码块配色

- 预览里的代码块跟随应用主题与代码预览设置，与聊天消息、代码查看器的配色一致。`MarkdownPreviewContent` 的两个入口（文本源与文件源）都必须传入 `theme` 与 `codePreviewSettings`；缺省时 `MessageResponse` 按 `system` 取色，应用主题与系统主题不一致时深色界面里会出现浅色主题的深灰文字。

## 所有者

- 基准目录：`MarkdownPreviewContent` 由 `sourcePath` 与 `workspacePath` 计算（`resolveMarkdownDocumentBaseDirectory`，相对工作区根、以 `/` 分隔，根目录为空串），经 `MessageResponse` 的 `relativeLinkBaseDirectory` 传入。
- 改写：`MessageResponse` 的 rehype 阶段在安全过滤（rehype-harden）之前，用 `rebaseMarkdownRelativeTarget` 把文档相对目标改写成工作区根相对目标（如 `./preview-samples/sample.png`）。之后的过滤、`resolveMarkdownFileLink` 与图片读取链路不变。过滤会把 `..` 按 URL 归一后丢掉，所以必须在它之前改写。

## 验收

1. 工作区子目录 `preview-samples` 里放 `sample.md` 与 `sample.png`，内容含 `![本地示例图](sample.png)`：预览显示图片；同一张图只放在工作区根目录时不再显示。
2. `docs/guide.md` 里的 `![图](../assets/a.png)` 显示工作区根下 `assets/a.png`；`../../x.png` 越过工作区根，保持“图片不可用”。
3. 聊天消息里 `![图](sample.png)` 仍按工作区根解析。
4. 应用保持深色主题、系统为浅色时，从文件树打开含 ts 代码块的 `.md`：代码块文字使用深色主题配色，与聊天消息里的同一段代码一致。
