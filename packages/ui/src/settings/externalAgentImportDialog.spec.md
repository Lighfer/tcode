# 外部 Agent 导入弹窗的扫描时机

## 行为

外部 Agent（如 Claude Code、Codex）的 skills、commands、MCP 配置由 `ExternalAgentImportDialog` 扫描后供用户勾选导入。

- 弹窗首次打开时由类别状态 hook（`useExternalAgentImportCategoryState`）自动扫描一次。
- 关闭后再次打开必须重新扫描：外部 Agent 的配置可能在弹窗关闭期间新增，不沿用上一次的扫描结果。
- 扫描结果为空时，空状态区域提供“重新扫描”按钮，用户不必关闭弹窗即可重新检测。

## 所有者

扫描状态与扫描动作由 `useExternalAgentImportCategoryState` 持有；弹窗只在“再次打开”和“点击重新扫描”两处调用它的 `loadDiscovery`，不另存扫描结果。

## 验收

- 打开弹窗看到“没有可导入项”后关闭；在外部 Agent 的配置目录新增一项，再次打开弹窗，新增项出现在列表中，无需重启应用。
- 空状态下点击“重新扫描”，按钮触发新一轮扫描，列表按最新结果刷新。
- 首次打开只扫描一次，不因“再次打开重扫”而重复扫描。
