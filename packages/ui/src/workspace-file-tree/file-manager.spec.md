# 文件浏览标签

## HTML 可视化入口

文件预览默认仍显示源码，不创建浏览器 guest 或执行 HTML。HTML/HTM（含大小写）顶部提供“可视化预览”，点击才通过 useAppPanels 的现有浏览器所有者打开/激活本地 file URL；以冻结的任务、workspace key 和 URL 复用，再次点击重新加载最新字节。原文件标签保留。路径沿现有编码函数处理，不起 HTTP 服务、不放宽 webview 配置、不回退系统浏览器。

只有桌面、本地、具有真实文件路径的文件可执行；远程 identity/remoteSessionId、Web、无文件路径必须明确说明不可用原因，不能把远端路径当本机文件。不可用原因在预览正文顶部直接显示，窄屏可换行，不要求手机用户悬停禁用按钮。文件树现有入口与预览按钮共享浏览器落点；已有工作流产物直开语义保持。加载失败和删除使用原错误路径。异步打开不得串任务或复活已关闭标签。验收及临时用例见 docs/preview-interaction-office.plan.md。

状态仍由现有 useAppPanels 和 taskSidePaneMemory 持有。新建文件浏览标签固定目录目标、workspaceIdentity 和所属任务；目录浏览和预览共享这个目标，不改变任务执行目录，不创建第二套文件服务。文件操作继续通过 useWorkspaceServices 路由，不能以本地同名路径替代远端文件。

侧栏文件入口及现有“在文件树中显示”统一打开右侧文件浏览标签。重复打开可产生独立实例；导航只更新指定实例，不激活或覆盖其它标签。关闭、拖动排序、关闭其它、恢复已关闭标签和任务切换沿原命令；普通更新不能复活已关闭标签。目录外的显式文件引用保持现有规则。

查看其他项目目录时先准备目标 Host 的连接，再在当前任务所属的面板中打开目标；不激活目标工作区或切换当前任务。连接准备期间显式切换界面会撤销旧打开意图。文件目标身份与面板归属分别固定，避免异步导航完成后把打开请求写到已离开的任务面板。

```mermaid
sequenceDiagram
 participant UI as 项目文件入口
 participant Directory as 项目目录导航
 participant Connection as 现有连接注册表
 participant Pane as 当前任务面板
 UI->>Directory: 目标路径与完整身份，保留当前工作区
 Directory->>Connection: 准备或复用所属连接
 Connection-->>Directory: 原连接就绪
 Directory->>Directory: 复核导航序号、界面与来源
 Directory-->>Pane: 当前意图仍有效时打开目标文件标签
 Note over UI,Pane: 不激活目标工作区，不改当前任务及草稿
```

桌面宽面板并排显示预览与可调宽目录，目录显隐偏好按 workspaceIdentity.trim() || workspacePath 保存；紧凑面板或手机选中文件后暂时收起目录。仅文件浏览 UI 状态可恢复，不能把它作为远端权限或目录存在的事实。隐藏、切换和调整大小时保留现有重内容延迟渲染与媒体全屏保护。

验收包括同名文件、两个远端同路径、中文目录、目录与文件删除、损坏预览、任务切换、目录开关重启、窄屏和键盘；不扩大本轮到全面板或浮动输入。所有新增测试位于 .codex-runtime。
