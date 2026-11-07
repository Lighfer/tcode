# ApplyPatch

直接复用 ZCode 的结构化补丁契约、解析器、应用算法和工具 handler。文件 IO 仅经 FileSystemPort，权限、路径、编码、换行和 revision 使用现有工具边界。

先解析并校验整批文件，再逐文件写入。支持新增、更新、移动和删除，空/非法/匹配失败有明确错误；更新保留已检测编码和换行，并检查并发 revision。结果进入既有工具结算、文件变更和差异投影。逐文件 IO 中途失败不承诺跨文件事务回滚。

## 结果展示

ApplyPatch 的结构化结果按文件产出一条 `file_diffs` 展示载荷：`files[]` 每项含 `filePath`、`type`（add/update/delete/move）、可选 `movePath`、`additions`、`deletions` 和有界 `structuredPatch`。工具行与变更分组里的逐文件增删行数、终端侧已修改文件列表读取这条载荷（单文件 Write/Edit 读 `file_diff`）。回合末尾的汇总与撤销不读这条载荷，见“变更记录与撤销”。

- 展示限长：每个文件沿用单文件展示的 8 个 hunk、160 行上限；所有文件合计不超过 800 行 diff，预算用完后其余文件仍然列出，只保留真实的增删行数，`structuredPatch` 为空且 `truncated` 为 true。文件数超过 200 的部分不进入载荷，载荷顶层 `truncated` 为 true。增删行数始终是真实值，不随展示截断变化。
- 输出不符合 `ApplyPatchOutputSchema` 时不产出展示载荷，不凭空造数据。
- 两处严格 schema 必须同步：CLI contracts 的 `toolResultDisplayPayloadSchema` 与 shared 协议的 `toolResultDisplaySchema`，少一侧载荷会被静默剥掉。公开分享白名单不含 `file_diffs`，沿用此前 ApplyPatch 不外露 diff 的行为。

## 变更记录与撤销

ApplyPatch 成功后与 Write、Edit 走同一套工作区检查点：补丁涉及的每个文件各写一条检查点记录（变更前内容、变更后内容），再计入当前回合的文件变更统计。回合末尾的“N 个文件已更改”汇总、文件详情和“撤销”都读取这批检查点；没有检查点，补丁改过的文件既不出现在汇总里，也无法撤销。

- 工具结果的每个文件项带 `originalFile`（变更前内容，新增文件为 null）和 `content`（变更后内容，删除文件为 null），都是 LF 规范化后的文本，口径与 Write、Edit 的检查点来源一致。模型只收到摘要文本，不收到这两个字段。旧会话里没有这两个字段的结果不生成检查点。
- 检查点按补丁顺序展开：新增记为“变更前不存在”；删除记为“变更后不存在”；移动展开成源文件删除加目标文件新增。撤销按相反顺序还原；目标文件被外部改动过时整批拒绝，与 Write、Edit 一致。
- 为保证“变更前”内容可靠，写入任何文件之前先拒绝两种输入：同一个文件在一次补丁里出现多次（包括作为移动的源或目标），以及移动目标已存在。拒绝时返回可恢复错误并写明路径，模型应把同一文件的修改合并成一段，或先删除已有目标再另行移动。

验收：多 hunk、多文件、增删改移、Unicode、GBK/GB18030、CRLF、权限拒绝、越界、冲突和 IO 中断；多文件结果在回合末尾出现文件变更汇总并可整批撤销（含删除与移动），重复路径与已存在的移动目标在写入前被拒绝，两侧 schema 都能解析展示载荷，超限时按上述规则截断。测试目录 .agent-runtime/upstream-sync/qa；真实文件保存在隔离 fixtures 下，不修改用户工作文件。
