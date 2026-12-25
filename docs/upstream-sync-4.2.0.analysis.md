# TCode 0.0.23 对照 ZCode 4.2.0

[官方更新日志](https://zcode.z.ai/cn/changelog) 2026 年 12 月 8 日的 4.2.0 共 28 项。其中 25 项在 TCode 中实现或按内网部署方式适配。购买加油包、Z.AI 登录令牌及登录区域选择这 3 项依赖已移除的账号和付费服务，保持关闭。反馈日志只保留本地导出。各项实测范围见[验收记录](./upstream-sync-4.2.0.validation.md)。

## 对比范围

- 上游目标为 [ZCode 4.2.0 公开源码](https://github.com/zai-org/ZCode/commit/82a618d43999f50b22115cfba5d602ec2c6b9e8b)。公开提交的父版本是 [4.0.0](https://github.com/zai-org/ZCode/commit/a4b4445141eb7d3b3e99eada9292775383bfc44e)，两次快照之间也包含 4.1.2 的变更。
- 本地从 TCode 提交 `8c1f8960` 和已有未提交工作树复核。原同步基线为 ZCode [3.18.2](https://github.com/zai-org/ZCode/commit/fec975905a2abd4c07e35c40d51fa097a2258ec9)。已有工作树包含浏览器扩展接入、回复语言和新增语言资源等相邻版本改动。下表只计算 4.2.0 的 28 项。未引入 4.2.1 及后续版本。
- 本地用 Hub 代替云服务，桌面使用窗口内 Host 管理工作区。文件经改名、拆分或改由其他模块负责时，按调用、存储、重启和最终打包路径判断。上游账号体系、外部遥测、源码服务器和在线下载流程不整套移入。保留 TCode 的更新源、离线依赖、工作区身份及权限边界。

## 逐项核对

序号按官方 4.2.0 条目顺序排列。文件名称用于定位 TCode 实现或对应的测试入口。

| 官方条目                   | TCode 行为                                                                        | 核对入口与边界                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1 · 加油包                 | 不适用。没有购买入口和支付请求                                                    | `usageStatsService.ts` 保持不支持该服务                                                                |
| 2 · Google 接口与 Gemini 4 | 用户可选择两种 Google API 格式，支持模型参数，限制服务端存储                      | `provider-data-schema.ts`、`model-execution.ts`，通过本地协议测试                                      |
| 3 · MiniMax M4 与 TokenHub | 内置模型、聚合入口及推理输出参数随本地配置交付                                    | `config/provider/tcode-builtin.json`，未调用公网服务                                                   |
| 4 · 以 TCode 打开文件      | 注册备选程序。启动或再次打开时把文件加入当前输入框，图片可预览，不自动发送        | `desktopOAuthDeepLink.ts`、`localMediaPreviewProtocol.ts`、`useComposerAttachments.ts`，拒绝目录和链接 |
| 5 · 子代理名称             | 界面就地显示规则，服务和 CLI 拒绝保留名称的大小写和空白变体                       | `SubagentsSection.tsx`、`subagentsService.ts`、`subagent/profile.ts`                                   |
| 6 · 重复生成               | 检测回答、思考、工具参数和重复调用。停止本次请求并在预算内重试，保留用户取消语义  | `repetition-loop.ts`、`turn-repetition-guard.ts`，异常日志不保存原文片段                               |
| 7 · Windows 清单保护       | 更新和卸载前核验安装清单，成功清理后才移除集成入口，用户文件保留                  | `installer.nsh`、`windows-install-manifest.mjs`，真实安装器验证两类坏清单                              |
| 8 · 迁移中断与损坏         | 核验任务库和预写日志，按迁移记录恢复，保留原目录和目标中已有文件                  | `startup-integrity.ts`、`task-index-file-recovery.ts`、`paths.ts`                                      |
| 9 · 记忆写入授权           | 默认模式下修改记忆 Markdown 进入正常权限决策。后台记忆提取沿用独立策略            | `permission-flow.ts`、`memory-agent-loop.ts`，权限分支测试                                             |
| 10 · 工作流命令            | 编译阶段收集声明，执行阶段使用同一集合校验。未声明或格式错误的请求不能进入执行层  | `world-run.ts`、`engine-world.ts`、`world-run-admission.test.ts`                                       |
| 11 · 已打开的工作流草稿    | 设置同步到本地和在线远端。按工作区版本刷新命令及模式，丢弃过期响应，重连补发      | `remoteDynamicWorkflowUserMode.ts`、`windowRemoteConnectionRegistry.ts`、`tcodeSessionStore`           |
| 12 · 密钥无效              | 将本地配置错误和供应商鉴权失败与可重试故障区分开                                  | `failure-classifier.ts`、`provider-finish-business-error.ts`                                           |
| 13 · Windows 输入框        | 设置最小高度，125% 缩放下保留输入内容、下划线与显隐按钮                           | `ApiKeyInput.tsx`，桌面渲染核对                                                                        |
| 14 · Linux 圆角            | 仅在窗口变换期间扩展区域，静止后恢复对应的圆角                                    | `desktopWindowTransform.ts`、`desktopWindowChrome.ts`，状态与样式测试，未在 Linux 桌面实测             |
| 15 · 远端升级失败          | 区分下载、校验、解压、上传和安装失败，重开向导仍可查看阶段和操作日志              | `remoteDeployFailurePhases.test.ts`、`SSHDialog.tsx`，采用 TCode 远程连接流程                          |
| 16 · Z.AI 登录令牌         | 不适用。不持久化官方令牌，也不新增登录提醒                                        | 官方账号及 OAuth 入口维持不可用                                                                        |
| 17 · SFTP 中断             | 连接关闭后结束上传并清理两侧流，保留取消与失败原因                                | `ssh-backend.ts`，通道关闭测试，无真实 SFTP 服务                                                       |
| 18 · 分支差异              | 固定比较基点，按字面路径限定子目录，区分无共同历史和上游缺失，超限给出截断提示    | `gitCliRepo.ts`、`upstream420GitGaps.test.ts`，使用临时 Git 仓库                                       |
| 19 · 冲突差异              | 未暂存冲突比较 HEAD 与工作树，保留暂存区本身的语义                                | `gitCliRepo.ts`，实际 Git 冲突夹具                                                                     |
| 20 · 多文件展开            | 按文件独立管理展开、查找、加载、失败重试和刷新                                    | `GitPane/useGitPaneDiffLoader.ts`，React 组件逻辑与状态测试                                            |
| 21 · 项目记忆目录          | 业务数据和项目记忆共同迁移。Agent 与服务重启后读同一根，其他 CLI 存储保持原路径   | `paths.ts`、`memoryService.ts`、`projectMemoryCrossProcess.test.ts`                                    |
| 22 · 日志隐私              | 只允许本地导出。流式脱敏并严格解码，单文件 8 MiB、总计 32 MiB，失败清理临时输出   | `logRedaction.ts`、`exportLogs.ts`，覆盖链接、替换、截断和异常文件                                     |
| 23 · Hook 缺少脚本         | 显示未绑定或无法访问的具体原因，隐藏不可用授权按钮，运行期使用对应错误码          | `HooksList.tsx`、`workspace-hook-runtime-admission.test.ts`                                            |
| 24 · 超长技能描述          | 超过 1024 字符时保留可用前缀并告警，避免拆开代理对，继续加载技能                  | `skillsService.ts`、CLI 技能适配器及 `description-boundary.test.ts`                                    |
| 25 · 工作树残留            | 可重试删除受管范围内已失去 Git 登记的空残留。占用、链接和有内容的普通目录仍受保护 | `gitWorktreeRepo.ts`、`managed-worktree-tasks/removal.ts`，不递归强删未知内容                          |
| 26 · 登录区域              | 不适用。没有官方登录地区选择和偏好保存                                            | `WelcomeScreen.tsx`，保留内网工作方式                                                                  |
| 27 · 附件上限              | 文件选择、拖放、粘贴、系统打开、恢复和编辑共用单条 10 个的限制                    | `chatAttachments.ts`、`useComposerAttachments.ts`，超限提示与来源元数据一起核对                        |
| 28 · 分组工具图标          | 隐藏重复的前导 SVG，保留外层图标                                                  | `ToolSummaryRow.tsx`，组件契约及正式包 CSS 计算样式                                                    |

## 插件如何更新

正式桌面和四个平台的远端 Agent 都核对了下表的 15 个内置包。文件随产品交付，插件是否展示或可启动仍按平台、权限和依赖判断。

| 包及交付版本                                                                                                     | 实际处理                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Android Emulator 0.1.3、iOS Simulator 0.1.1                                                                      | Android 只用本机工具、离线 Gradle，说明同步去除联网安装步骤。iOS 保留上游项目发现和构建限制，通过升版让旧缓存更新 |
| Browser Use 0.5.3、Design 0.8.0                                                                                  | 补全扩展文档及打包门禁。浏览器默认使用内置浏览器，外部扩展需显式选择。Design 审查限定本机和回环地址，未接云端生图 |
| Documents 0.2.10、PDF 0.2.11、Presentations 0.2.10、Spreadsheets 0.2.10                                          | 补齐四个查看器技能和演示文稿环境说明。统一接入本地 LibreOffice 启动器，保留隔离配置，缺少外部程序时明确提示       |
| node-repl-host 0.7.2                                                                                             | 移除上游已撤回的无进展提示。保留最后一帧截图、对应引用及校验信息。构建身份纳入实际服务文件摘要                    |
| TCode Guide 0.3.1                                                                                                | 更新超长技能描述的诊断说明，通过补丁版本更新旧缓存                                                                |
| Document Skills 0.1.9、Plugin Creator 0.1.1、Restore Legacy Sessions 0.1.0、Skill Creator 0.1.0、Visualize 0.1.2 | 保留对应本地能力和固定资源，未发现为 4.2.0 单独换包的依据                                                         |

**Computer Use 独立发布 0.6.8。** 同步 SDK 向宿主传递观察结果的变化，沿用 0.6.7 的 Windows 原生模块。由 Hub 按客户端、Electron 版本和平台选择 ZIP。未安装的用户不会随桌面升级自动安装。详细选择规则、原生能力限制和启停要求见[发布说明](./computer-use-release.md)。

Hub 独立维护的 9 个 Craft 编辑器、Video2Code、Excalidraw 和 MCP 页面开发包没有本次需要替换的输入。保留现网登记。Archify 与 UI UX Pro Max 继续使用 Hub 镜像内的固定技能包。未引入上游在线图片搜索、站点发布或其他已移除的云端插件。

## 额外发现的集成问题

1. 仅换项目记忆读取路径会让旧记忆留在原地。改成同时迁移两处业务目录，避免更改整个 CLI 的存储根而影响插件和会话。
2. 本地工作流设置原先未传给已连接的远端。现在由窗口连接注册表协同设置服务推送最新值，旧连接不会覆盖重连后的选择。
3. 远端服务把系统凭据库声明为外部依赖，原组件包却没带对应平台的实现。现在按目标平台打包并安装，旧组件仍可部署。
4. WSL 实际连接时，命令曾经过额外一层解释，导致路径和变量展开错误。切换到 `wsl.exe --exec`，显式交给指定 Shell 处理。上游基线与目标快照均已使用这种方式，属于 TCode 既有接入问题。
5. Windows 暂时占用 npm 目录时可能导致打包中断。现在只对已证实的短时占用错误有限重试，其他错误立即失败并恢复原目录。
6. 升级时，旧配置缺少内置模型修订号会导致用户选择被重置。迁移现在保留明确指定的模型和思考档位。同步摘要、保存和重载都区分跟随主模型与指定模型。应用控制接口也能识别名称中包含 `$` 的供应商。
7. 远端原本已注册用户配置服务，桌面连接却没有拿到对应代理。现在由远端在握手时声明能力，连接按设备转发。旧端缺少能力时不能回写本机。Windows 与 WSL 之间验证了双向同步、冲突拒绝和断线重连。
8. 设置页选中远端后，记忆开关仍可能写入本机。改为由所选设备保存，读取记忆和刷新子智能体也使用该设备。网络和工具的全局偏好仍由桌面管理。
9. 远端构建会重建本机 Agent 暂存目录，旧复制逻辑只保留了插件，导致直接复用时缺少 `/workflow` 依赖的三个文件。现由共享脚本复制，打包前和构建后的资源目录都要通过检查。
10. 桌面首次连接 WSL 时，模型配置同步写入连接选择却没有携带目标设备的操作版本，设置服务拒绝写入，导致连接中断。同步现在跳过未变化的连接选择，修改和失败回滚都核对目标设备版本。若写入前已有另一窗口提交，不回滚对方的选择。
11. 当前版本的备份即使没有账号也会包含空的连接选择。导入原先没有传本机操作版本，导致该类备份无法恢复。现在文件导入和 WebDAV 下载都先检查供应商配置格式，再使用本机快照提交。旧包缺少连接选择时保留当前选择。
