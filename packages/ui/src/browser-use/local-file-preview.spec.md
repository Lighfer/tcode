# 内置浏览器本地非网页文件预览

内置浏览器导航到本地 `file:` 地址时，`UnifiedBrowserView.nonHtmlLocalFilePath` 只识别
无 host、扩展名不是 `.html` / `.htm`、解码后不以 UNC 双分隔符开头的普通本地路径。
满足条件时，视图保留地址栏上一次已提交的网页地址，把文件路径交给宿主而不把文本、PDF、
Office 或图片当网页加载。HTML 仍走现有本地网页预览准入与非网页网络拦截。

`app-shell/AnimatedSidePanePanel` 同时向 `browser` 与 `browser-use` 两种挂载传入文件打开回调：
本机工作区经 `base-local` 作用域和文件所在目录打开，远程工作区沿用当前 `workspacePath`、
`workspaceIdentity` 与 `remoteSessionId`，绝不按本机同名路径替代。回调复用现有文件预览通道，
不调用外部 shell 打开；没有该回调时仍维持原有浏览器拒绝路径。
