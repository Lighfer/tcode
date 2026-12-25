# New tab launcher

起始页的搜索、现有工具入口与最近网站投影。公开入口为 index.ts / contract.ts。

- 宿主按当前模式、任务和工作区条件提供内置工具入口及对应的打开命令，启用开发者工具时追加调试入口；组件不拥有标签 registry。
- `app-shell/AnimatedSidePanePanel` 在新标签页直接渲染 `NewTabLauncher`，保留现有插件 UI 推荐与扩展分区；搜索打开的文件经 `buildNewTabFileOpenTarget` 携带当前 `workspacePath`、`workspaceIdentity` 与 `remoteSessionId`，远程会话不读取本机同名文件。
- 文件查询通过 hook 调用注入的 fileService，查询及工作区身份变化即丢弃旧响应。
- browserRecentVisitsStore 是网站历史唯一来源，范围为工作区和远端连接；同工作区任务与草稿共享历史。不从点击生成访问记录。
- 最近访问卡片只展示本地存储的 `previewDataUrl` 或 favicon，不请求远端缩略图；普通浏览器标签页的最近访问列表不重复展示预览卡片。
- 搜索输入、焦点、展开状态仅属于当前起始页。能力条件由宿主决定；不创建新工具或跨端历史同步。
- 规格与验收见 docs/ui/side-pane-tabs.md 的 New tab 增量内容。
- 工具区不管理显示偏好或数量上限，按宿主提供的顺序渲染全部入口。旧偏好不再读取；搜索、历史的独立状态保持。
