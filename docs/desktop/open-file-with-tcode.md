# 用 TCode 打开文件（系统文件关联）

## 行为

- Windows 安装包只向系统登记 TCode 能打开的附件类型为**备选程序**（`OpenWithProgids`），不写扩展名默认值，不改变用户当前默认打开程序。macOS / Linux 通过打包配置声明对应文档类型。
- 用户从文件管理器或聊天应用的「打开方式」选择 TCode 后，文件按本地路径加入**当前聚焦会话输入框**的附件，不自动发送。
- TCode 未运行时，启动后附件出现在聚焦会话的输入框；已在运行时，窗口切到前台并把附件加入当前输入框。
- 多个窗口时，附件进入最近一次聚焦的主窗口；同一次启动参数同时含 deep link 或工作区路径时，先处理 deep link / 工作区，再投递附件。
- 一次打开多个文件按顺序加入，仍受输入框附件上限（10 个）约束，超出部分按现有提示丢弃。
- 仅桌面端生效；远程工作区输入框按现有规则处理本地路径附件。
- 强制升级期间忽略打开请求；被忽略的路径只记录扩展名，不记录完整路径。

## 登记的类型

唯一来源是 `packages/desktop/scripts/attachment-file-associations.mjs`，打包配置、安装器生成脚本和主进程共用：

| 类别             | 扩展名                                     |
| ---------------- | ------------------------------------------ |
| PDF              | pdf                                        |
| 图片             | png、jpg、jpeg、gif、webp、svg             |
| 视频             | mp4、m4v、mov、webm                        |
| 文本             | txt、md、json、csv、log                    |
| Office           | docx、xlsx、xls、xlsm、pptx                |
| 网页、配置、数据 | html、xml、yaml、yml、toml、ini、conf、sql |

代码文件（js、ts、py 等）与内置预览无法支持的 mkv、avi 不登记。Windows 由 afterPack 生成
`build/generated/tcode-file-associations.nsh`，安装与卸载只在 `installer.nsh` 中清理 TCode 自己的
ProgID 和备选登记；旧安装器写过的扩展名默认值只在仍指向旧 TCode ProgID 时清理。

## 数据流

```text
系统打开方式
  ├─ macOS：app open-file 事件（模块顶层注册）
  ├─ Windows / Linux 冷启动：process.argv 中的文件路径
  └─ Windows / Linux 运行中：second-instance 的 additionalData 或 argv
        ↓ extractOpenAttachmentPathsFromArgs / extractOpenAttachmentPathsFromSingleInstanceData
        ↓ handleOpenAttachmentPaths：异步 stat，仅保留本机普通文件，授权 tcode-media 本地预览读取
        ↓ 窗口未就绪时缓存，ready 后投递
  Main ──IPC OpenAttachmentPaths──▶ preload（无订阅者时缓存并回放）
        ↓ 聚焦会话 composer（listenAddToChatEvents && !disabled）
        ↓ createChatComposerPathAttachment → addPreparedAttachments
        ↓ 图片、视频、PDF 通过 createLocalMediaPreviewUrl 补预览地址（授权 30 分钟过期）
```

只有聚焦会话的输入框订阅，同一时刻只有一个接收方，不会重复添加。预览为只读，不新增编辑能力。
