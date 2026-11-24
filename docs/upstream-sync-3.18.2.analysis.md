# TCode 对 ZCode v3.18.2 上游同步侦察分析报告

> **基线日期**：2026-11-22 | **工作流阶段**：Phase 1（只读侦察、归因与规划，未改动任何 TCode 产品源码或根仓库 `.git` 状态）

## 1. 基线与差异规模

- **本地仓库基线**：`main` @ `8bb539b8820c1ff1c5b9ba46ad904ad75e7ccdb9`（版本 `0.0.21`），[freshness] 基线新鲜：main（与 origin/main 同步），相对 origin/main：ahead 0 / behind 0（阈值 50）
- **隔离上游克隆**：`.agent-runtime/upstream-sync-3.18.2/zcode-repo`（来源 `https://github.com/zai-org/ZCode.git`）
- **上游版本跨度**：`3.17.2`（`a9fe401eede6e6e5e01be9048679c206fe6f02d9`）→ 中间提交 `3.18.0`（`b95ebaff`）、`3.18.1`（`c5904686`）→ 目标 `3.18.2`（`fec975905a2abd4c07e35c40d51fa097a2258ec9`）
- **完整分类索引**：[.agent-runtime/upstream-sync-3.18.2/diff-index.json](file:///C:/Users/WorkStation/Projects/FullStack/tcode/.agent-runtime/upstream-sync-3.18.2/diff-index.json)
- **Diff 统计**：
  - 启用重命名检测（`--find-renames`）：**5140** 个变更条目（+434847 / -45066）
  - 关闭重命名检测：5806 个条目（+613316 / -223535）
  - 分阶段变化（不检测重命名）：`3.17.2..3.18.0` = 5,099 文件；`3.18.0..3.18.1` = 111 文件；`3.18.1..3.18.2` = 46 文件
- **官方更新日志核对**（`https://zcode.z.ai/cn/changelog`，Release v3.18.2 / 2026年11月13日）：共 **56** 条（**25** 条新功能 + **31** 条问题修复），本次裁决结果：**同步 46 条**、**拆分处理 1 条**（第 20 条）、**明确排除/保持惰性 9 条**。

### 按 Worker 划分的上游差异分布（总计 5,140 / 已分类 5,140，100% 覆盖）

| Worker / 归属域              | 总变更 | 新增(A) | 修改(M) | 删除(D) | 重命名(R) | 含排除/惰性路径 | 与 TCode 定制重叠 |
| ---------------------------- | -----: | ------: | ------: | ------: | --------: | --------------: | ----------------: |
| `docs-and-skills`            |    396 |      35 |     360 |       1 |         0 |              15 |                 1 |
| `root-and-other`             |     13 |       4 |       9 |       0 |         0 |               0 |                 0 |
| `cli-author`                 |   1227 |     582 |     604 |      39 |         2 |              31 |                22 |
| `foundation-contracts`       |    194 |     124 |      70 |       0 |         0 |               2 |                12 |
| `services-author`            |    225 |      76 |     148 |       1 |         0 |              33 |                 4 |
| `desktop-author`             |    156 |      53 |     103 |       0 |         0 |               7 |                 6 |
| `desktop-tests-and-fixtures` |   2233 |     442 |    1113 |      34 |       644 |              77 |                 0 |
| `ui-author`                  |    675 |     201 |     445 |       9 |        20 |              34 |                18 |
| `web-share`                  |      2 |       0 |       2 |       0 |         0 |               0 |                 0 |
| `scripts-and-thirdparty`     |     19 |      10 |       9 |       0 |         0 |               0 |                 0 |

## 2. 源码完整性、二进制占位与工具链阻塞检查

1. **新功能源码完整性结论（无新增闭源二进制占位）**：
   - 整个 `a9fe401e..fec97590` 区间仅变更 4 个二进制资源文件：`config/provider/regression/fixtures/color.png`、`marker.pdf`、`docs/images/desktop/design.png`、`visualize.png`。
   - `apps/zcode-cli/packages/design-plugin`（0.7.2，共 **394** 个文件）、`packages/design-runtime`（13 文件）、`packages/session-control`（27 文件）、`packages/plugin-api`（14 文件）全部包含完整 TypeScript / MJS / Shell / Markdown / HTML 源码，无闭源二进制黑盒。
   - `apps/zcode-cli/packages/zcode-cua-plugin`（0.6.5）在本区间 **0 文件变更**，上游仍保持开源占位外壳；TCode 延续既有策略，由 Hub 与 Git 固定目录 `apps/tcode-cli/dependencies/computer-use/` 分发独立 Windows x64 原生包。
2. **Windows C++ 原生宿主关键工具链阻塞（Phase 2/3 前置注意）**：
   - 3.18.2 新增/强化 `scripts/windows-runtime-host/`（纯 C++ 源码，含 `main.cpp` Job containment 宿主与 `installer-process-helper.cpp` 安装残留进程清理器），**仓库内不存放预编译 `.exe`**。
   - 桌面 CLI 启动与 NSIS 打包均强依赖编译产物；**当前侦察环境本机缺少 Windows CMake、MSVC (`cl.exe` / VS 2022) 及 mingw-w64 交叉编译器**（WSL 仅含 Linux `g++`）。Phase 2/3 执行 Windows 打包及宿主联调前，必须在已安装 CMake 与 Visual Studio 2022 C++ Build Tools 的 Windows 机器上先验证 `pnpm --filter @tcode/desktop run prepare:windows-runtime-host`。

## 3. npm 新增/升级依赖与 Electron 44.7.0 / Node 24.14.0 兼容性审计

- **运行时基线**：Electron 保持 **44.7.0 (unchanged)**，Node 为 **24.14.0 (root >=24.0.0, apps/tcode-cli engines.node=24.14.0)**，包管理器 **10.33.2**。

### 必须随同步引入或升级的依赖

| 包名                                                             | 变化                                                               | 所在包 / 配置                                                                     | 用途与打包注意点                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `electron-updater`                                               | ^6.8.3 -> 6.8.10                                                   | `packages/desktop`                                                                | 公开 autoUpdater.netSession 代理/证书配置及下载/退出修复                                |
| `pkijs`                                                          | NEW 3.4.3                                                          | `packages/desktop (and REQUIRED_ASAR_RUNTIME_MODULES)`                            | 主进程 CA/自签名证书链及名称约束校验                                                    |
| `@napi-rs/keyring`                                               | NEW 2.1.2                                                          | `packages/desktop, packages/shared, packages/server, apps/tcode-cli/packages/cli` | 系统凭据加解密与无密钥环回退；需要 asarUnpack + 平台裁剪 + stage-credential-keyring.mjs |
| `parse5`                                                         | NEW 7.3.0                                                          | `packages/design-runtime`                                                         | 宿主侧 HTML Design 源码解析与安全写回                                                   |
| `zod`                                                            | NEW 4.6.5                                                          | `packages/session-control, packages/plugin-api, apps/tcode-cli/packages/core`     | 新子包契约运行时校验                                                                    |
| `yauzl / @types/yauzl`                                           | NEW ^3.3.0 / ^2.10.3                                               | `packages/services, apps/tcode-cli/packages/adapters`                             | 插件 ZIP 解析，desktop electron-builder 需保底 pend 子依赖闭包                          |
| `@modelcontextprotocol/server`                                   | NEW 2.0.0                                                          | `packages/desktop`                                                                | Extension Host 视图 MCP server 包装                                                     |
| `@floating-ui/dom / @radix-ui/react-popper`                      | NEW 1.7.6 / 1.2.8                                                  | `packages/ui`                                                                     | ProjectIdentityHoverCard 与插件平面定位                                                 |
| `core-js`                                                        | NEW ^3.51.0                                                        | `packages/web`                                                                    | 旧版本浏览器分享/远控页 array polyfills                                                 |
| `esbuild / electron-to-chromium / vitest / node-forge`           | devDeps updates (^0.25.0 / 1.5.452 / ^4.1.5 / ^1.4.0)              | `packages/desktop, apps/tcode-cli/packages/*`                                     | 构建与测试工具链                                                                        |
| `@electron/rebuild>node-abi / @radix-ui/react-menu@2.1.16 patch` | pnpm.overrides 4.37.0 / patches/@radix-ui__react-menu@2.1.16.patch | `root package.json`                                                               | Electron 44 ABI 对齐与 Radix 菜单修复                                                   |

### 明确排除或上游未使用的依赖（TCode 禁止或可精简不装）

| 包名                       | 上游版本                             | TCode 处理建议                     | 证据原因                                                                                                                                |
| -------------------------- | ------------------------------------ | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `@larksuiteoapi/node-sdk`  | 1.61.1 (desktop) / 1.64.0 (services) | `DO_NOT_INSTALL_OR_EXCLUDE`        | 仅用于已排除的飞书机器人渠道                                                                                                            |
| `@rive-app/react-webgl2`   | ^4.27.3 (ui)                         | `DO_NOT_INSTALL_OR_PRUNE`          | 仅在未被引用的 ai-elements/persona.tsx 中导入（0 调用方）                                                                               |
| `lottie-web`               | 5.13.0 (ui)                          | `DO_NOT_INSTALL_IF_CLOUD_EXCLUDED` | 仅用于 CloudDialogMediaHero / MarketingBanner 云内容弹窗                                                                                |
| `qrcode`                   | ^1.5.4 (ui)                          | `CONDITIONAL_EXCLUDE`              | 仅用于 BotsDialog 与上游 WebRemoteControlDialog；当前 TCode 仓库无 packages/ui/src/web-remote-control，可不引入除非后续引入桌面扫码远控 |
| `@agentclientprotocol/sdk` | ^0.21.1 (services)                   | `UNUSED_IN_UPSTREAM_SRC`           | 仅写入 package.json，在 packages/services/src 无任何导入调用                                                                            |

## 4. TCode 保留定制与红线守卫交叉检查

- **已核查并保持的五大核心定制提交**：`8bb539b8`（Bash 输出防失控写入、预览刷新按钮、分享发布者 IP）、`bf216eb0`（草稿首发侧栏标签交接）、`39797ed3`（Hub 模型请求带会话与项目名、资源管理器右键菜单开关、Hub 性能优化）、`9f350d7b`（本地崩溃转储与 guest 销毁归因）、`5624c937`（WebFetch 私网/内网开关守卫）。
- **共有 63 个文件路径与上游 3.18.2 差异存在交集**（已在 `diff-index.json` 标出 `TCODE_CUSTOM_OVERLAP`），均禁止整文件直接覆盖，必须逐 hunk 合并：
  - `packages/desktop/scripts/update-feed.mjs`、`packages/desktop/src/main/desktopSpellcheckPolicy.ts`、`packages/shared/src/tcodeEndpoint.ts`：上游零变动，但合并 `autoUpdater.ts`、`manifestUpdateProvider.ts`、`desktopNetworkPolicy.ts` 与 `electron-builder.config.js` 时严禁丢弃 Hub generic 更新源、禁止拼写外联策略及 `resolveRuntimeTCodeEndpointOrigin()`。
  - `packages/shared/src/env.ts`：上游新增 6 行 `ZCODE_CLIENT_LANGUAGE_ENV`，TCode 的 `TCODE_TELEMETRY_ENABLED` 必须继续硬编码 `false`（且保持 `telemetryGuard.test.ts` 通过）。
  - `packages/ui/src/Root.tsx`、`SettingsPage.tsx`、`settingsPageHelpers.tsx`、`App.tsx`、`SessionPane.tsx`、`useAppPanels.ts`、`AnimatedSidePanePanel.tsx`：集中整合草稿交接、预览刷新、资源管理器右键设置，同时严禁渲染语音按钮、手机推送开关、云登录/Start 套餐与机器人对话框。

## 5. 官方 56 条更新总览（v3.17.2 → v3.18.2）

|   # | 行号 | 类型     | 官方发布原文                                                  | 裁决         | 归属 Worker                                                            |
| --: | ---: | -------- | ------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------- |
|   1 |   L9 | 新功能   | 输入框支持语音输入，语音内容实时转成文字。                    | **不适用**   | `ui-author / services-author`                                          |
|   2 |  L10 | 新功能   | 支持 Worktree，并行任务开发。                                 | **同步**     | `services-author / ui-author / cli-author`                             |
|   3 |  L11 | 新功能   | 新增 Design 能力，支持设计系统检查。                          | **同步**     | `cli-author / foundation-contracts / ui-author`                        |
|   4 |  L12 | 新功能   | 新增日语、俄语、韩语三种界面语言。                            | **同步**     | `foundation-contracts / ui-author / desktop-author`                    |
|   5 |  L13 | 新功能   | 新增 Session 管理 Tool，增强自管理能力。                      | **同步**     | `foundation-contracts / services-author / cli-author`                  |
|   6 |  L14 | 新功能   | 统一登录授权入口。                                            | **不适用**   | `services-author / ui-author`                                          |
|   7 |  L15 | 新功能   | 增加插件推荐开关。                                            | **同步**     | `foundation-contracts / cli-author / ui-author`                        |
|   8 |  L16 | 新功能   | 内置浏览器支持点选页面元素，本地网页可直接修改并保存。        | **同步**     | `foundation-contracts / services-author / desktop-author / ui-author`  |
|   9 |  L17 | 新功能   | 内置浏览器新增设备尺寸预设，页面可导出为 PNG 或 PDF。         | **同步**     | `desktop-author / ui-author`                                           |
|  10 |  L18 | 新功能   | 可在输入框编辑最近发送或排队中的消息。                        | **同步**     | `foundation-contracts / cli-author / ui-author`                        |
|  11 |  L19 | 新功能   | 分享支持设置有效期，并新增分享管理页面。                      | **同步**     | `foundation-contracts / services-author / ui-author`                   |
|  12 |  L20 | 新功能   | 本地网页改动后自动刷新，可设置单击 HTML 直接打开。            | **同步**     | `foundation-contracts / ui-author`                                     |
|  13 |  L21 | 新功能   | 归档的会话支持永久删除。                                      | **同步**     | `foundation-contracts / cli-author / services-author / ui-author`      |
|  14 |  L22 | 新功能   | 连续的工具执行自动分组汇总，阅读更专注。                      | **同步**     | `ui-author`                                                            |
|  15 |  L23 | 新功能   | 选中回复文字可添加批注，随引用一起发送。                      | **同步**     | `ui-author`                                                            |
|  16 |  L24 | 新功能   | 回复流式输出时逐词渐显，阅读更自然。                          | **同步**     | `ui-author`                                                            |
|  17 |  L25 | 新功能   | 文件卡片和正文链接支持在文件管理器中定位。                    | **同步**     | `ui-author`                                                            |
|  18 |  L26 | 新功能   | 浏览器记住各会话最近访问的页面，重启后保留。                  | **同步**     | `ui-author`                                                            |
|  19 |  L27 | 新功能   | 授权时可直接选择权限模式，可记住完全访问。                    | **同步**     | `cli-author / ui-author`                                               |
|  20 |  L28 | 新功能   | 设置新增项目编辑、每设备记忆和手机推送开关。                  | **拆分处理** | `ui-author / foundation-contracts / desktop-author`                    |
|  21 |  L29 | 新功能   | 使用统计记录不再自动过期清除。                                | **同步**     | `cli-author / services-author`                                         |
|  22 |  L30 | 新功能   | 图片预览整合操作菜单，可添加到对话、复制或另存。              | **同步**     | `ui-author`                                                            |
|  23 |  L31 | 新功能   | 站点部署新增访问统计。                                        | **不适用**   | `cli-author`                                                           |
|  24 |  L32 | 新功能   | 新增麦克风权限引导，权限被拒后可重新授权。                    | **不适用**   | `desktop-author / ui-author`                                           |
|  25 |  L33 | 新功能   | 新增 macOS 字体平滑设置，默认跟随系统显示。                   | **同步**     | `foundation-contracts / ui-author`                                     |
|  26 |  L37 | 问题修复 | 修复会话前进、后退导航无法使用的问题。                        | **同步**     | `ui-author`                                                            |
|  27 |  L38 | 问题修复 | 托盘图标不再显示常驻红点，角标只计本次新增未读。              | **同步**     | `desktop-author / ui-author`                                           |
|  28 |  L39 | 问题修复 | 修复 Windows 安装失败后文件残留、清理报错的问题。             | **同步**     | `desktop-author`                                                       |
|  29 |  L40 | 问题修复 | 应用更新改为手动确认安装，关闭窗口不再中断下载。              | **同步**     | `desktop-author`                                                       |
|  30 |  L41 | 问题修复 | 更新器支持代理与自签名证书，退出登录后仍可检查更新。          | **同步**     | `desktop-author / foundation-contracts`                                |
|  31 |  L42 | 问题修复 | 修复登录验证码偶发无法加载的问题。                            | **不适用**   | `ui-author / desktop-author`                                           |
|  32 |  L43 | 问题修复 | 修复时间、日期格式不跟随界面语言等本地化问题。                | **同步**     | `ui-author / desktop-author`                                           |
|  33 |  L44 | 问题修复 | 模型失效时发送会提示重选，横幅关闭后不再误弹。                | **同步**     | `ui-author / cli-author`                                               |
|  34 |  L45 | 问题修复 | 修复切换模型后设置偶发不生效或卡顿的问题。                    | **同步**     | `cli-author / ui-author`                                               |
|  35 |  L46 | 问题修复 | 修复内置浏览器网页无法接收键盘输入的问题。                    | **同步**     | `desktop-author`                                                       |
|  36 |  L47 | 问题修复 | 机器人会话支持富文本和更大附件，服务恢复后可续答。            | **不适用**   | `services-author / ui-author`                                          |
|  37 |  L48 | 问题修复 | 修复部分模型内置工具导致回复内容异常的问题。                  | **同步**     | `cli-author`                                                           |
|  38 |  L49 | 问题修复 | 修复工作流脚本可能绕出沙箱的安全问题。                        | **同步**     | `cli-author`                                                           |
|  39 |  L50 | 问题修复 | 修复设置页窄窗口下控件重叠的问题。                            | **同步**     | `ui-author`                                                            |
|  40 |  L51 | 问题修复 | 额度重置核销前增加确认页，避免误核销。                        | **不适用**   | `ui-author / services-author`                                          |
|  41 |  L52 | 问题修复 | 修复用默认应用打开文件时路径错误的问题。                      | **同步**     | `desktop-author / ui-author`                                           |
|  42 |  L53 | 问题修复 | 修复添加图片时预览偶发丢失的问题。                            | **同步**     | `ui-author`                                                            |
|  43 |  L54 | 问题修复 | 修复删除或归档任务后相关页面未关闭的问题。                    | **同步**     | `desktop-author / ui-author`                                           |
|  44 |  L55 | 问题修复 | 修复个别异常数据导致对话无法继续同步的问题。                  | **同步**     | `foundation-contracts / cli-author / services-author`                  |
|  45 |  L56 | 问题修复 | 修复国内用户通过网站登录失败的问题。                          | **不适用**   | `ui-author / services-author`                                          |
|  46 |  L57 | 问题修复 | 修复摘要信息反复刷新的问题。                                  | **同步**     | `ui-author`                                                            |
|  47 |  L58 | 问题修复 | 点选网页元素不再切换到完整视图或弹出面板遮挡内容。            | **同步**     | `ui-author`                                                            |
|  48 |  L59 | 问题修复 | 对话栏可拖得更窄，减少对页面的遮挡。                          | **同步**     | `ui-author`                                                            |
|  49 |  L60 | 问题修复 | 修复项目搜索菜单可被误拖动的问题。                            | **同步**     | `ui-author`                                                            |
|  50 |  L61 | 问题修复 | 修复子代理来源说明显示不全或错乱的问题。                      | **同步**     | `ui-author`                                                            |
|  51 |  L62 | 问题修复 | 修复更新时残留旧进程导致更新失败、需重启电脑的问题。          | **同步**     | `desktop-author`                                                       |
|  52 |  L63 | 问题修复 | 更新备份失败时仍可继续安装，失败提示也更准确。                | **同步**     | `desktop-author`                                                       |
|  53 |  L64 | 问题修复 | 修复 Linux 桌面版在没有系统密钥环服务时无法登录的问题。       | **同步**     | `foundation-contracts / desktop-author / services-author / cli-author` |
|  54 |  L65 | 问题修复 | 修复国内账号未关联 BigModel 时无法使用 Start 套餐权益的问题。 | **不适用**   | `services-author / ui-author`                                          |
|  55 |  L66 | 问题修复 | 修复切换数据存储目录后可能无法登录或需要重新登录的问题。      | **同步**     | `foundation-contracts / services-author / desktop-author`              |
|  56 |  L67 | 问题修复 | 修复 Windows 在系统限制或路径含特殊字符时检查更新失败的问题。 | **同步**     | `desktop-author`                                                       |

## 6. 逐条详细核查与适配实施说明（全部 56 条）

### #1（新功能，changelog L9）：输入框实时语音输入

**不适用**（映射可信度：`exact` | 归属：`ui-author / services-author`）。依赖云端 zcode-server 实时 ASR ticket 与音频上传，违背 TCode 零外联与纯内网边界。

官网原文：输入框支持语音输入，语音内容实时转成文字。

官方证据：[packages/ui/src/voice-input/ui/VoiceInputControls.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/voice-input/ui/VoiceInputControls.tsx#L1)（`VoiceInputButton`）；[packages/services/src/voice-input/voiceInputService.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/voice-input/voiceInputService.ts#L1)（`createVoiceInputService`）。

本地现状：`packages/ui/src/v4/ConversationComposer.tsx:1`（无语音输入入口）。

采用与适配：明确排除；不移植 voice-input UI 按钮、services 与 desktop 麦克风 IPC。

定制关系/约束：保留 Composer 纯文本/附件/选区引用输入链路，不引入云端 ASR 外联。

验收要点：UI 不渲染语音按钮；packages/desktop、services、ui 不含 voice-input/ASR 活跃外联代码。

### #2（新功能，changelog L10）：支持 Worktree 并行任务开发

**同步**（映射可信度：`exact` | 归属：`services-author / ui-author / cli-author`）。本地无受管 Worktree 生命周期与隔离 cwd 状态；多并行任务容易互相污染同一工作树。

官网原文：支持 Worktree，并行任务开发。

官方证据：[packages/services/src/managed-worktree-tasks/service.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/managed-worktree-tasks/service.ts#L1)；[packages/ui/src/project-sidebar/ManagedWorktreesDialog.tsx:378](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/project-sidebar/ManagedWorktreesDialog.tsx#L378)（`ManagedWorktreesDialog`）；[packages/ui/src/app-shell/WorkspaceShellLayout.tsx:384](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/app-shell/WorkspaceShellLayout.tsx#L384)。

本地现状：`packages/ui/src/project-sidebar/ManagedWorktreesDialog.tsx`（本地缺失）。

采用与适配：完整同步 shared/services/cli/ui 的 managed-worktree-tasks 模块，复用 workspaceIdentity 与 activeTaskCwd 隔离。

定制关系/约束：必须保持 workspaceIdentity?.trim() || workspacePath 身份规则，worktree 任务 cwd 不得覆盖主项目身份键。

验收要点：本地项目可开启 worktree 新建并行任务、查看状态、切换目录、清理无引用 worktree 且不误删运行中任务或主目录文件。

### #3（新功能，changelog L11）：新增 Design 能力与设计系统检查

**同步**（映射可信度：`exact` | 归属：`cli-author / foundation-contracts / ui-author`）。3.18.2 全量开源 design-plugin 0.7.2 与 packages/design-runtime，无未开源二进制占位。

官网原文：新增 Design 能力，支持设计系统检查。

官方证据：[apps/zcode-cli/packages/design-plugin/package.json:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/design-plugin/package.json#L1)（`@zcode/design-plugin`）；[packages/design-runtime/src/sourceEdit.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/design-runtime/src/sourceEdit.ts#L1)；[apps/zcode-cli/packages/design-plugin/hooks/hooks.json:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/design-plugin/hooks/hooks.json#L1)。

本地现状：`apps/tcode-cli/packages/design-plugin`（本地缺失）；`packages/design-runtime`（本地缺失）。

采用与适配：新增 packages/design-runtime（含 parse5 7.3.0）与 apps/tcode-cli/packages/design-plugin 0.7.2，纳入 source-assets 与 builtin 官方插件定义。

定制关系/约束：适配 .tcode-plugin/plugin.json 与 TCODE_PLUGIN_ROOT；检查 design-resources/design-skeletons 中 Google Fonts 链接确保内网离线降级；Windows hook 执行兼顾 sh/run-hook.cmd。

验收要点：Design 插件可在内置插件中发现/启停；design-lint.mjs / design-tokens.mjs / import-design-system.mjs 单测通过；离线环境无外联阻塞。

### #4（新功能，changelog L12）：新增日语、俄语、韩语界面语言

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / ui-author / desktop-author`）。本地仅支持中英双语，旧设置 schema 对其他语言会触发重置。

官网原文：新增日语、俄语、韩语三种界面语言。

官方证据：[packages/shared/src/locale.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/locale.ts#L1)（`resolveLocaleFromLanguageTag`）；[packages/ui/src/i18n/locales/ja-JP.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/i18n/locales/ja-JP.ts#L1)（`jaJP`）；[packages/ui/src/i18n/locales/ko-KR.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/i18n/locales/ko-KR.ts#L1)（`koKR`）；[packages/ui/src/i18n/locales/ru-RU.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/i18n/locales/ru-RU.ts#L1)（`ruRU`）；[packages/desktop/src/main/desktopApplicationLocaleBootstrap.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/desktopApplicationLocaleBootstrap.ts#L1)。

本地现状：`packages/ui/src/i18n/LocaleSwitcher.tsx:1`（当前仅支持 zh-CN 与 en-US）。

采用与适配：同步 shared/locale.ts（保留旧字段兼容降级）、ui 3 个新语言包、shared env ZCODE_CLIENT_LANGUAGE（适配名规则），mac-electron-locales 校验与 desktopApplicationLocaleBootstrap。

定制关系/约束：新增语言包及原有 zh-CN/en-US 必须按 TCode 品牌与现有 8bb539b8/39797ed3/5624c937 定制词条同步补齐（避免 ZCode 品牌直漏与缺失关键 UI 翻译）。

验收要点：5 种语言可在设置页切换、重启保留、跟随系统解析正确；macOS lproj 资源与旧设置降级兼容验证通过。

### #5（新功能，changelog L13）：新增 Session 管理 Tool（自管理与跨会话控制）

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / services-author / cli-author`）。本地无 packages/session-control、AppControl 服务及 session-control 工具边界。

官网原文：新增 Session 管理 Tool，增强自管理能力。

官方证据：[apps/zcode-cli/packages/core/src/tool/session-control/index.ts:323](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/core/src/tool/session-control/index.ts#L323)（`sessionControlToolsByKind`）；[packages/services/src/app-control/index.ts:67](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/app-control/index.ts#L67)（`createAppControlService`）；[packages/services/src/app-control/discovery.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/app-control/discovery.ts#L1)；[scripts/architecture/session-control-boundary.mjs:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/scripts/architecture/session-control-boundary.mjs#L1)。

本地现状：`packages/session-control`（本地缺失）。

采用与适配：引入 packages/session-control（含 zod 4.6.5）、CLI core/bootstrap/cli-session-control、services/app-control、ui/useAppControlNavigation 及边界 lint 脚本。

定制关系/约束：严格保留 workspaceIdentity 隔离、CommandInbox 串行准入与目标界面导航不越权规则（后台子代理不因发起者 yolo 跳过审批）。

验收要点：lint 含 session-control-boundary 通过；list/read/send/wait/open/archive 等工具不伪造 identity 且审批边界完整。

### #6（新功能，changelog L14）：统一登录授权入口

**不适用**（映射可信度：`exact` | 归属：`services-author / ui-author`）。属 ZCode 官方云账号与区域 OAuth 登录重构，TCode 无云登录账号体系。

官网原文：统一登录授权入口。

官方证据：[docs/zcode-login-rework.md:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/docs/zcode-login-rework.md#L1)；[packages/ui/src/WelcomeScreen.tsx:239](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/WelcomeScreen.tsx#L239)（`LoginPanel`）；[packages/web/src/auth/WebRegionalLoginActions.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/web/src/auth/WebRegionalLoginActions.tsx#L1)。

本地现状：`packages/ui/src/WelcomeScreen.tsx:1`（TCode 仅提供 API Key/Hub 配置与跳过登录）。

采用与适配：保持不适用，保留 TCode API Key 与跳过登录入口；officialMcpInert 等守卫保持通过。

定制关系/约束：不恢复 WelcomeScreen OAuth、LoginPanel 协议外链与 WebRegionalLoginActions。

验收要点：登录引导页仅见本地 API Key/跳过与内网模型配置；无云 OAuth 外联请求。

### #7（新功能，changelog L15）：增加插件推荐开关

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / cli-author / ui-author`）。3.18.2 将按需插件发现与默认关闭的插件自动推荐开关结合，减少启动上下文污染。

官网原文：增加插件推荐开关。

官方证据：[packages/ui/src/settings/PluginAutoRecommendationSetting.tsx:10](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/settings/PluginAutoRecommendationSetting.tsx#L10)（`PluginAutoRecommendationSetting`）；[apps/zcode-cli/packages/core/src/tool/handlers/plugin-discovery.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/core/src/tool/handlers/plugin-discovery.ts#L1)；[apps/zcode-cli/packages/bootstrap/src/plugin-discovery/search.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/plugin-discovery/search.ts#L1)。

本地现状：`packages/ui/src/settings/PluginAutoRecommendationSetting.tsx`（本地缺失）。

采用与适配：同步 shared validationAppSettings 字段（默认 false）、plugin-discovery 协议/CLI 逻辑与 PluginAutoRecommendationSetting 组件。

定制关系/约束：搜索与推荐来源仅指向内网 Hub 插件市场与内置官方插件（tcode-plugins-official），严禁连接官方公网市场 CDN。

验收要点：设置开关默认关闭、切换持久化正确；启用后仅匹配内网 Hub 与本地官方目录，开关关闭时不注入推荐工具。

### #8（新功能，changelog L16）：内置浏览器点选元素与本地网页编辑保存

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / services-author / desktop-author / ui-author`）。本地缺失 design-runtime、guest design bridge 与原子源码写回路径。

官网原文：内置浏览器支持点选页面元素，本地网页可直接修改并保存。

官方证据：[packages/design-runtime/src/pageRuntime.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/design-runtime/src/pageRuntime.ts#L1)；[packages/design-runtime/src/sourceEdit.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/design-runtime/src/sourceEdit.ts#L1)；[packages/desktop/src/preload/embeddedBrowserDesignBridge.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/preload/embeddedBrowserDesignBridge.ts#L1)；[packages/ui/src/browser-use/useBrowserDesignMode.ts:487](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/browser-use/useBrowserDesignMode.ts#L487)（`useBrowserDesignMode`）；[packages/services/src/file/fileService.ts:108](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/file/fileService.ts#L108)（`withDesignSourceLock`）。

本地现状：`packages/ui/src/browser-use/UnifiedBrowserView.tsx:1`（当前仅有普通元素选择芯片，无源码属性写回）。

采用与适配：同步 design-runtime、embeddedBrowserDesignBridge、fileService 设计源读写、useBrowserDesignMode 与 useBrowserDesignSourceWriter。

定制关系/约束：保留 TCode popup sessionStorage 与 9f350d7b guest 销毁归因日志；写回限定本机 file:// / localhost 且严格按路径+inode 加锁防越界。

验收要点：点选网页元素生成引用；本地设计稿属性修改直接写回 HTML 文件且不丢失其余字节；Cmd/Ctrl+Z 撤销有效；跨 iframe 或超 256KB 消息被过滤。

### #9（新功能，changelog L17）：内置浏览器设备尺寸预设与导出 PNG/PDF

**同步**（映射可信度：`exact` | 归属：`desktop-author / ui-author`）。需补充设备预设选项、主进程 guest 页面截图捕获与 printToPDF 导出通路。

官网原文：内置浏览器新增设备尺寸预设，页面可导出为 PNG 或 PDF。

官方证据：[packages/desktop/src/main/desktopCaptureBrowserGuestPage.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/desktopCaptureBrowserGuestPage.ts#L1)；[packages/ui/src/browser-use/useResponsiveBrowserViewportControl.ts:14](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/browser-use/useResponsiveBrowserViewportControl.ts#L14)（`useResponsiveBrowserViewportControl`）；[packages/ui/src/browser-use/useBrowserPageExport.ts:16](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/browser-use/useBrowserPageExport.ts#L16)（`useBrowserPageExport`）。

本地现状：`packages/ui/src/browser-use/useResponsiveBrowserViewportControl.ts:1`（本地已有基础响应式视口控制，缺设备预设与 PNG/PDF 导出）。

采用与适配：同步 desktopCaptureBrowserGuestPage、desktopSaveFile/desktopPrintToPdf 相关 IPC、EmbeddedBrowserPaneParts 工具栏菜单与 useBrowserPageExport。

定制关系/约束：保留既有 embedded-browser 独立分区与网络策略。

验收要点：切换手机/平板/桌面预设改变视口；导出 PNG 与 PDF 可通过系统保存对话框写出有效魔数文件。

### #10（新功能，changelog L18）：输入框编辑最近发送或排队中消息

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / cli-author / ui-author`）。本地 Composer 不支持就地编辑已发送/排队消息，且排队列修改配置需联动。

官网原文：可在输入框编辑最近发送或排队中的消息。

官方证据：[packages/ui/src/composer-edit-mode/useComposerEditMode.ts:296](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/composer-edit-mode/useComposerEditMode.ts#L296)（`useComposerEditMode`）；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/fork-edit-retry.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/fork-edit-retry.ts#L1)；[packages/shared/src/zcode-protocol-v4/rows.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/zcode-protocol-v4/rows.ts#L1)。

本地现状：`packages/ui/src/composer-edit-mode`（本地缺失）。

采用与适配：同步 packages/ui/src/composer-edit-mode、useDraftConfigControl editScopeId 隔离逻辑及 CLI fork-edit-retry / product-projection 补丁。

定制关系/约束：保持 CommandInbox 串行 admission 语义与 desktop/web 双端恢复，退出编辑态保留/还原草稿 config（含 bf216eb0 侧栏标签交接保护）。

验收要点：已发送最近消息与排队项可进入编辑态修改并重发/保存；取消编辑恢复原草稿文本与 Plan/Model 配置；附件与选区引用正确保留。

### #11（新功能，changelog L19）：分享支持设置有效期并新增分享管理页面

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / services-author / ui-author`）。客户端需同步 TTL 协商与 /api/v1/shares/mine 全套接口；Hub 后端已在工作区同步开发（注意不得将不存在字段传 null）。

官网原文：分享支持设置有效期，并新增分享管理页面。

官方证据：[packages/shared/src/conversation-share.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/conversation-share.ts#L1)；[packages/services/src/conversation-share/conversationShareHttpClient.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/conversation-share/conversationShareHttpClient.ts#L1)；[packages/ui/src/conversation-share-interaction/SettingsShareManagement.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/conversation-share-interaction/SettingsShareManagement.tsx#L1)；[packages/web/src/share-manage/ConversationShareManagePage.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/web/src/share-manage/ConversationShareManagePage.tsx#L1)。

本地现状：`apps/tcode-hub/src/http/shareRoutes.ts:1`（Hub 分享后端已由 hub-share 协同适配）；`packages/shared/src/conversation-share.ts:1`（本地尚无 min_ttl_ms/max_ttl_ms 与 /shares/mine 契约）。

采用与适配：同步 shared/conversation-share.ts、conversationShareHttpClient/Service、UI ConversationShareExpiryPicker & SettingsShareManagement & packages/web/src/share-manage。

定制关系/约束：端点固定走 resolveRuntimeTCodeEndpointOrigin()（Hub 内网服务），保留 Hub 既有的分享发布者 IP 统计标签（8bb539b8）及无登录约束（401 云登录分支在无 user 场景需妥善兼容）。

验收要点：发布对话时可选有效期（受服务端 capabilities 上下限约束）；设置页分享管理可分页查询、筛选、撤销（预览返回 410 code 3218）、恢复与彻底删除。

### #12（新功能，changelog L20）：本地网页改动自动刷新与单击 HTML 设置

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / ui-author`）。本地编辑 HTML/CSS 时需手动刷新内置浏览器，且文件树无单击打开 HTML 开关。

官网原文：本地网页改动后自动刷新，可设置单击 HTML 直接打开。

官方证据：[packages/ui/src/browser-use/useBrowserFileLiveReload.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/browser-use/useBrowserFileLiveReload.ts#L1)（`useBrowserFileLiveReload`）；[packages/ui/src/settings/FileTreeHtmlOpenSetting.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/settings/FileTreeHtmlOpenSetting.tsx#L1)；[packages/ui/src/workspace-file-tree/WorkspaceFileTree.tsx:610](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/workspace-file-tree/WorkspaceFileTree.tsx#L610)。

本地现状：`packages/ui/src/browser-use/useBrowserFileLiveReload.ts`（本地缺失）。

采用与适配：同步 shared 设置 schema（fileTreeHtmlClickOpensBrowser）、useBrowserFileLiveReload、FileTreeHtmlOpenSetting 及 WorkspaceFileTree 分支。

定制关系/约束：注意使用 useBaseWorkspaceServices() 读取本机设置，且文件监听精准 scoped 到当前 HTML 及其静态依赖，避免整盘/大目录全量刷新。

验收要点：改动当前展示的 HTML 或其引用的 CSS 后内置浏览器自动刷新；同目录无关文件变更不触发；开启设置后文件树单击 HTML 在内置浏览器打开。

### #13（新功能，changelog L21）：归档的会话支持永久删除

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / cli-author / services-author / ui-author`）。3.17.2 已引入部分 session-data-files 设施，3.18.2 在归档管理 UI 落地单个与全量永久删除（带 running/in-use/changed 预检保护）。

官网原文：归档的会话支持永久删除。

官方证据：[apps/zcode-cli/packages/bootstrap/src/zcode-protocol/session-data/permanent-deletion.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol/session-data/permanent-deletion.ts#L1)；[packages/ui/src/project-sidebar/useArchiveManagement.ts:31](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/project-sidebar/useArchiveManagement.ts#L31)（`useArchiveManagement`）。

本地现状：`packages/ui/src/project-sidebar/useArchiveManagement.ts:1`（本地归档管理缺永久删除 preflight/执行入口）。

采用与适配：同步 CLI permanent-deletion、shared V4SessionDeletionPreview 契约、Host/Controller 接口及 ArchiveManagement UI。

定制关系/约束：保留 workspaceIdentity 隔离、running 任务保护及先删自有文件再删 DB 的顺序。

验收要点：仅对已归档且空闲的会话允许永久删除；运行中或被其他 fork/artifact 引用的资产不误删；重启后记录不再出现。

### #14（新功能，changelog L22）：连续的工具执行自动分组汇总

**同步**（映射可信度：`exact` | 归属：`ui-author`）。新版统一将连续的工具调用自动分组并支持摘要预览，精简时间线噪音。

官网原文：连续的工具执行自动分组汇总，阅读更专注。

官方证据：[packages/ui/src/v4/conversationAssistantWorkItems.ts:157](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/conversationAssistantWorkItems.ts#L157)（`groupConsecutiveAssistantSummaries`）；[packages/ui/src/v4/SessionPane.tsx:2184](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/SessionPane.tsx#L2184)。

本地现状：`packages/ui/src/v4/conversationAssistantWorkItems.ts:1`（本地为旧版按工具类型局部开关分组）。

采用与适配：同步 conversationAssistantWorkItems.ts、ToolCallBlocks/renderers/\*、ToolLayout.tsx、WorkflowToolSummary.tsx 与 SessionPane.tsx 接线。

定制关系/约束：保留已有中文消息与暗色/亮色样式一致性，同步 5 种语言包词条。

验收要点：连续工具与思考片段折叠分组清晰、计数准确、展开查看详情无闪烁；回归 tool-summary-groups.test.mjs。

### #15（新功能，changelog L23）：选中回复文字可添加批注并随引用发送

**同步**（映射可信度：`exact` | 归属：`ui-author`）。本地仅支持选区引用或侧边讨论，不支持多段正文内嵌批注编号随引用发送。

官网原文：选中回复文字可添加批注，随引用一起发送。

官方证据：[packages/ui/src/selection-comment/useSelectionCommentSupport.ts:7](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/selection-comment/useSelectionCommentSupport.ts#L7)（`useSelectionCommentSupport`）；[packages/ui/src/selection-comment/SelectionCommentEditor.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/selection-comment/SelectionCommentEditor.tsx#L1)；[packages/ui/src/selection-comment/ConversationAnnotationMarks.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/selection-comment/ConversationAnnotationMarks.tsx#L1)；[packages/ui/src/v4/ConversationSelectionTooltip.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/ConversationSelectionTooltip.tsx#L1)。

本地现状：`packages/ui/src/selection-comment`（本地缺失）。

采用与适配：同步 packages/ui/src/selection-comment 全目录及 ConversationSelectionTooltip / ConversationComposer / message 接线。

定制关系/约束：遵循现有 DESIGN.md 配色与 Lexical 引用芯片序列化格式，兼容 composer-edit-mode。

验收要点：选中助手回复片段可添加批注、编号标注在原文与 Composer 引用芯片对应一致、随消息发出后可正确还原展示。

### #16（新功能，changelog L24）：回复流式输出时逐词渐显

**同步**（映射可信度：`exact` | 归属：`ui-author`）。本地流式文本直接整块突变，官方新方案不产生第二份文本 DOM，避免了虚拟滚动跳动。

官网原文：回复流式输出时逐词渐显，阅读更自然。

官方证据：[packages/ui/src/components/ai-elements/message.tsx:848](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/components/ai-elements/message.tsx#L848)（`segmentRevealUnits`）；[packages/ui/src/styles.css:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/styles.css#L1)。

本地现状：`packages/ui/src/components/ai-elements/message.tsx:1`（当前关闭了 Streamdown 动画且无 rehype 逐词插件）。

采用与适配：同步 message.tsx 的 createStreamingRevealPlugin、styles.css 过渡动画及 MessageResponse effect 提交逻辑。

定制关系/约束：需测试桌面 30ms 帧率与手机 web-remote-replayable 150ms 帧率下的速度估计，不引入额外渲染重排。

验收要点：英文按词、中日文按字平滑渐显；切回历史/挂载大文本(>600字符)不重播；虚拟滚动测高不抖动。

### #17（新功能，changelog L25）：文件卡片和正文链接支持在文件管理器中定位

**同步**（映射可信度：`partial` | 归属：`ui-author`）。TCode 在 3.17.2 仅同步了 OpenSplitButton 定位入口，遗漏了 message.tsx 正文文件链接右键菜单中的定位能力；另外 useFileContextActions 与上游存在微小差异。

官网原文：文件卡片和正文链接支持在文件管理器中定位。

官方证据：[packages/ui/src/OpenSplitButton.tsx:133](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/OpenSplitButton.tsx#L133)（`handleReveal`）；[packages/ui/src/components/ai-elements/message.tsx:1831](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/components/ai-elements/message.tsx#L1831)；[packages/ui/src/hooks/useFileContextActions.ts:115](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/hooks/useFileContextActions.ts#L115)（`revealFileInFileManager`）。

本地现状：`packages/ui/src/OpenSplitButton.tsx:155`（本地文件卡片已有 revealFileInFileManager）；`packages/ui/src/components/ai-elements/message.tsx:1278`（本地正文链接右键菜单仅含 copyAbsolutePath/copyRelativePath，缺少定位菜单项！）。

采用与适配：补齐 packages/ui/src/components/ai-elements/message.tsx 正文链接右键“在文件管理器中打开/定位”菜单及 i18n，同步复核 OpenSplitButton 与 useFileContextActions 行为（注意 web-share vite.config.ts 排除循环/无效依赖边界）。

定制关系/约束：遵守 packages/web-share/vite.config.ts 注解的静态导入边界，避免公开分享包拖入桌面 WorkspaceServices。

验收要点：文件卡片操作菜单与回复正文 Markdown 文件链接右键均可打开资源管理器/Finder 并选中文件（目录直接打开）；web-share 打包不报错。

### #18（新功能，changelog L26）：浏览器记住各会话最近访问的页面，重启后保留

**同步**（映射可信度：`exact` | 归属：`ui-author`）。本地内置浏览器未按会话持久化最近访问历史，重启后无法在空态中快捷打开上次页面。

官网原文：浏览器记住各会话最近访问的页面，重启后保留。

官方证据：[packages/ui/src/store/browserRecentVisitsStore.ts:263](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/store/browserRecentVisitsStore.ts#L263)（`getBrowserVisitScopeKey`）；[packages/ui/src/browser-use/UnifiedBrowserView.tsx:148](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/browser-use/UnifiedBrowserView.tsx#L148)。

本地现状：`packages/ui/src/store/browserRecentVisitsStore.ts`（本地缺失）。

采用与适配：同步 browserRecentVisitsStore.ts、EmbeddedBrowserPaneParts 空态展示列表、UnifiedBrowserView 与归档删除清理链路。

定制关系/约束：必须包含 workspaceIdentity 与 remoteSessionId scope 隔离；任务永久删除时调用 clearBrowserRecentVisitsForTask 清理。

验收要点：不同会话浏览器历史互不串台；重开客户端后空态可展示最近访问页并点击直达；永久删除任务后同步清理对应历史。

### #19（新功能，changelog L27）：授权时可直接选择权限模式，可记住完全访问

**同步**（映射可信度：`exact` | 归属：`cli-author / ui-author`）。3.18.2 完善了 PermissionDialog 模式下拉交互（修复按钮嵌套结构，独立模式选择器），并在运行时支持直接授权同时切换/记住完全访问模式。

官网原文：授权时可直接选择权限模式，可记住完全访问。

官方证据：[packages/ui/src/PermissionDialog.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/PermissionDialog.tsx#L1)；[apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts:20](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/core/src/runtime/permission-full-access.ts#L20)（`grantPermissionMode`）。

本地现状：`packages/ui/src/PermissionDialog.tsx:1`（本地已有基础版 PermissionDialog）；`apps/tcode-cli/packages/core/src/runtime/permission-full-access.ts:1`（本地已有 permission-full-access.ts）。

采用与适配：同步 PermissionDialog.tsx、相关 V4 协议/bootstrap 权限提交接口及 permission-full-access.ts 增量。

定制关系/约束：必须保留 TCode 现有的模型风险审核与 5624c937 网络私网/WebFetch 守卫，不得因记住完全访问绕过已禁用的全局联网策略。

验收要点：权限弹窗可通过下拉选择模式并允许；未持久化草稿不触 SQLite 外键错误；刷新/新轮保留所选模式。

### #20（新功能，changelog L28）：设置新增项目编辑、每设备记忆和手机推送开关

**拆分处理**（映射可信度：`exact` | 归属：`ui-author / foundation-contracts / desktop-author`）。同一条官方更新包含三项独立功能：项目编辑（纳入）、每设备记忆开关（纳入）、手机推送开关（明确排除）。

官网原文：设置新增项目编辑、每设备记忆和手机推送开关。

官方证据：[packages/ui/src/project-sidebar/ProjectEditor.tsx:92](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/project-sidebar/ProjectEditor.tsx#L92)（`ProjectEditor`）；[packages/ui/src/settings/MemorySettingsSection.tsx:29](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/settings/MemorySettingsSection.tsx#L29)（`MemoryDeviceSettings`）；[packages/ui/src/SettingsPage.tsx:1806](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/SettingsPage.tsx#L1806)（`mobilePushEnabled`）；[packages/desktop/src/main/index.ts:1137](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/index.ts#L1137)。

本地现状：`packages/ui/src/project-sidebar/ProjectEditor.tsx`（本地缺失）；`packages/ui/src/settings/MemorySettingsSection.tsx:1`（本地无每设备记忆开关）。

采用与适配：1) 同步 ProjectEditor 及 ProjectManagement 接入（以 Host + projectId 为键）；2) 同步 MemorySettingsSection 的 MemoryDeviceSettings 每设备配置写入；3) SettingsPage 与 settingsPageHelpers 不渲染手机推送开关控件（如 shared schema 保留字段，保持默认不暴露 UI 且不连接外部推送网关）。

定制关系/约束：保留 39797ed3 项目名解析与 workspaceProjectAdmission 规则；确认 SettingsPage 与设置搜索索引（settingsSearchIndex.ts）中不出现手机推送项。

验收要点：设置与侧栏可编辑项目并正确刷新目录；记忆设置可按本机/远端设备独立保存开关；设置页及设置搜索中不显示手机推送开关。

### #21（新功能，changelog L29）：使用统计记录不再自动过期清除

**同步**（映射可信度：`exact` | 归属：`cli-author / services-author`）。本地每次写入 usage 时仍按 30 天窗口自动清理历史记录。

官网原文：使用统计记录不再自动过期清除。

官方证据：[apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/usage.ts:15](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/adapters/src/storage/session-store/repositories/usage.ts#L15)；[apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts:985](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/adapters/src/storage/session-store/sqlite-session-store.ts#L985)。

本地现状：`apps/tcode-cli/packages/adapters/src/storage/session-store/repositories/usage.ts:1`（本地仍包含 30 天自动清理 pruneUsage）。

采用与适配：同步删除 usage.ts、sqlite-session-store.ts 及 contracts/adapters 中的自动 pruneUsage 逻辑。

定制关系/约束：与 Hub 内网用量统计互不冲突（Hub 侧保留其自身配置的保留期策略 apps/tcode-hub/src/usage/usageRetention.ts，不改 Hub 策略）；不增加外联上报。

验收要点：写入超 30 天时间跨度的本地 SQLite usage 数据后不会被自动删除，设置页统计图完整保留历史曲线。

### #22（新功能，changelog L30）：图片预览整合操作菜单（添加到对话/复制/另存）

**同步**（映射可信度：`exact` | 归属：`ui-author`）。本地图片预览操作分散且不支持一键复制到剪贴板或从对话内图片提及直达该增强菜单。

官网原文：图片预览整合操作菜单，可添加到对话、复制或另存。

官方证据：[packages/ui/src/image-preview-editor/ImagePreviewActions.tsx:334](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/image-preview-editor/ImagePreviewActions.tsx#L334)（`ImagePreviewActions`）；[packages/ui/src/lib/copyPreviewImage.ts:3](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/lib/copyPreviewImage.ts#L3)（`copyPreviewImage`）；[packages/ui/src/lib/imagePreviewDownload.ts:156](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/lib/imagePreviewDownload.ts#L156)（`downloadImagePreview`）；[packages/ui/src/v4/ConversationImageFileMention.tsx:571](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/ConversationImageFileMention.tsx#L571)（`ConversationImageFileMention`）。

本地现状：`packages/ui/src/image-preview-editor/ImagePreviewActions.tsx`（本地缺失）。

采用与适配：同步 ImagePreviewActions、useImageFilePreview、copyPreviewImage、imagePreviewDownload、image-preview-dialog.tsx 及 Radix 焦点的预览回归修复。

定制关系/约束：遵守 Chromium 剪贴板写权限与安全文件下载限流；中文/5 种语言包词条同步。

验收要点：图片预览内可添加到对话（焦点正确回落输入框）、复制图片、另存为及在本地文件上下文定位/默认应用打开。

### #23（新功能，changelog L31）：站点部署新增访问统计

**不适用**（映射可信度：`exact` | 归属：`cli-author`）。ZCode Sites 插件及其访问统计依赖公网站点部署与账号服务，属于 TCode 明确排除功能。

官网原文：站点部署新增访问统计。

官方证据：[apps/zcode-cli/packages/zcode-site-plugin/commands/site-analytics.md:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/zcode-site-plugin/commands/site-analytics.md#L1)；[apps/zcode-cli/packages/zcode-site-plugin/src/ui/analytics.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/zcode-site-plugin/src/ui/analytics.tsx#L1)。

本地现状：`apps/tcode-cli/packages/zcode-site-plugin`（本地已排除）。

采用与适配：维持不纳入 zcode-site-plugin。

定制关系/约束：确认官方插件定义清单、插件市场和默认启用集合不包含 zcode-site。

验收要点：客户端与 Hub 内不出现 zcode-site 插件与访问统计面板。

### #24（新功能，changelog L32）：新增麦克风权限引导，权限被拒后可重新授权

**不适用**（映射可信度：`exact` | 归属：`desktop-author / ui-author`）。专用于已被排除的语音输入（#1）权限申请链路。

官网原文：新增麦克风权限引导，权限被拒后可重新授权。

官方证据：[packages/desktop/src/main/microphone-access/desktopMicrophoneAccess.ts:58](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/microphone-access/desktopMicrophoneAccess.ts#L58)；[packages/ui/src/voice-input/ui/useMicrophonePermissionGuide.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/voice-input/ui/useMicrophonePermissionGuide.ts#L1)。

本地现状：`packages/desktop/src/main/microphone-access`（本地缺失）。

采用与适配：同步排除；不注册桌面麦克风权限 IPC（Check/Reset/OpenSettings）也不打包相关引导文案逻辑。

定制关系/约束：packages/desktop/src/main/desktopMainIpcPlatform.ts 合并时跳过 registerDesktopMicrophoneIpcHandlers。

验收要点：桌面 IPC 与设置/输入区域不包含麦克风权限检测、重置或跳转能力。

### #25（新功能，changelog L33）：新增 macOS 字体平滑设置，默认跟随系统显示

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / ui-author`）。macOS 端默认禁用过或写死字体平滑，新设置允许按开关跟随系统。

官网原文：新增 macOS 字体平滑设置，默认跟随系统显示。

官方证据：[packages/ui/src/SettingsPage.tsx:454](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/SettingsPage.tsx#L454)；[packages/ui/src/store/index.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/store/index.ts#L1)；[packages/ui/src/styles.css:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/styles.css#L1)。

本地现状：`packages/ui/src/SettingsPage.tsx:1`（本地无此开关）。

采用与适配：同步 store/SettingsPage/styles.css/settingsSearchIndex/settingsCodePreview 相关 hunk，Windows 非 macOS 下维持隐藏条件避免误显。

定制关系/约束：保留仅在 macOS 渲染该设置控件的条件，同时满足跨平台类型检查。

验收要点：仅在 macOS 环境显示字体平滑开关，切换即时更新 DOM class 并在代码预览反映；Windows 环境不误显该 macOS 专属项。

### #26（问题修复，changelog L37）：修复会话前进、后退导航无法使用的问题

**同步**（映射可信度：`exact` | 归属：`ui-author`）。旧版前进后退在目标被归档、缓存未命中或连续切换时未正确提交历史游标或阻断新导航。

官网原文：修复会话前进、后退导航无法使用的问题。

官方证据：[packages/ui/src/app-shell/useWorkspaceTaskNavigation.ts:143](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/app-shell/useWorkspaceTaskNavigation.ts#L143)（`navigateHistory`）；[packages/ui/src/App.tsx:1240](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/App.tsx#L1240)。

本地现状：`packages/ui/src/app-shell/useWorkspaceTaskNavigation.ts:1`（本地仍为旧 taskNavGoBack/Forward 实现）。

采用与适配：同步 zcodeSessionStoreNavigation.ts、useWorkspaceTaskNavigation.ts 与 App.tsx / UnifiedBrowserView 相关修复。

定制关系/约束：替换 zcodeSessionStore 符号名为 tcodeSessionStore，维持与 app-control 导航历史的统一。

验收要点：打开会话 A→B 后点击或快捷键后退到 A、前进到 B 稳定生效；切走不存在目标时准确剔除无效项且不覆盖用户最新导航。

### #27（问题修复，changelog L38）：托盘图标不再显示常驻红点，角标只计本次新增未读

**同步**（映射可信度：`exact` | 归属：`desktop-author / ui-author`）。旧实现将所有历史未读任务都计入托盘/任务栏角标，导致重启后常驻红点无法消除。

官网原文：托盘图标不再显示常驻红点，角标只计本次新增未读。

官方证据：[packages/desktop/src/main/unreadBadge.ts:56](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/unreadBadge.ts#L56)（`syncUnreadBadgeForPlatform`）；[packages/ui/src/project-sidebar/view.ts:157](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/project-sidebar/view.ts#L157)（`mergeBaselineForHosts`）；[packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx:40](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx#L40)（`unreadBaseline`）。

本地现状：`packages/desktop/src/main/unreadBadge.ts:1`（本地含旧全量任务未读数字与点阵渲染）；`packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx:1`（本地调用旧 countProjectTreeUnreadTasks）。

采用与适配：同步 view.ts 基线比较逻辑、useProjectTree 的 onlineHostIds 显式透传、ProjectDirectoryProvider 模块级基线与 unreadBadge.ts 清理。

定制关系/约束：保留本地任务列表蓝点（全量未读）与系统角标（本次新增未读）的语义分叉；通知总开关关闭时角标归零。

验收要点：带历史未读任务启动桌面端时，侧栏蓝点可见但托盘/任务栏角标为 0；运行中新建或后台完成任务触发角标 +1，点开查看后归零。

### #28（问题修复，changelog L39）：修复 Windows 安装失败后文件残留、清理报错的问题

**同步**（映射可信度：`exact` | 归属：`desktop-author`）。普通 NSIS 构建中缺失正确安装清单/备份恢复边界，安装失败时容易残余半状态文件或报错。

官网原文：修复 Windows 安装失败后文件残留、清理报错的问题。

官方证据：[packages/desktop/build/installer.nsh:261](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/build/installer.nsh#L261)（`customInstallSectionStarted`）；[packages/desktop/scripts/patch-nsis-install-section.mjs:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/scripts/patch-nsis-install-section.mjs#L1)；[packages/desktop/scripts/test-installer-preserve-files.mjs:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/scripts/test-installer-preserve-files.mjs#L1)。

本地现状：`packages/desktop/build/installer.nsh:1`（本地为 3.17.2 版本 NSIS 脚本）。

采用与适配：同步 installer.nsh、patch-nsis-install-section.mjs 与 electron-builder.config.js NSIS 宏补丁及烟雾测试。

定制关系/约束：注意将路径宏/产品名/进程名（ZCode→TCode）按品牌隔离规则替换为 TCode。

验收要点：Windows NSIS smoke test 与 nsis-install-section-patch.test.ts 通过；安装失败后能按预期清理不报错。

### #29（问题修复，changelog L40）：应用更新改为手动确认安装，关闭窗口不再中断下载

**同步**（映射可信度：`exact` | 归属：`desktop-author`）。自动退出安装与异常 relaunch 组合会导致安装循环，或关闭窗口中断后台更新包下载。

官网原文：应用更新改为手动确认安装，关闭窗口不再中断下载。

官方证据：[packages/desktop/src/main/autoUpdater.ts:1389](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/autoUpdater.ts#L1389)；[packages/desktop/src/main/desktopWindowLifecycle.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/desktopWindowLifecycle.ts#L1)。

本地现状：`packages/desktop/src/main/autoUpdater.ts:1`（本地 macOS/Linux 在 before-quit 仍可触发退出即装）。

采用与适配：同步 autoUpdater.ts 显式确认状态机及窗口生命周期交互。

定制关系/约束：务必保留 TCode Hub generic / update-feed 更新源选择与 forceUpdateGuard 行为（禁止回流 ZCode 云端渠道默认值）。

验收要点：下载更新期间关闭窗口不中止下载；下载完毕后退出重开或托盘不强制静默重装，仅点击安装按钮触发 quitAndInstall。

### #30（问题修复，changelog L41）：更新器支持代理与自签名证书，退出登录后仍可检查更新

**同步**（映射可信度：`exact` | 归属：`desktop-author / foundation-contracts`）。代理与自签名 CA 对更新器下载（独立 netSession）原先无效；同时退出登录后检查更新不应被登录凭据缺失阻塞。

官网原文：更新器支持代理与自签名证书，退出登录后仍可检查更新。

官方证据：[packages/desktop/src/main/desktopNetworkPolicy.ts:358](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/desktopNetworkPolicy.ts#L358)（`applyDesktopChromiumNetworkPolicies`）；[packages/desktop/src/main/manifestUpdateProvider.ts:220](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/manifestUpdateProvider.ts#L220)（`resolveZcodeJwtToken`）；[packages/desktop/package.json:93](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/package.json#L93)（`pkijs`）。

本地现状：`packages/desktop/src/main/desktopNetworkPolicy.ts:1`（本地未覆盖 autoUpdater.netSession 且未用 pkijs 校验证书约束）；`packages/desktop/scripts/update-feed.mjs:1`（TCode 更新源固定指向 Hub generic feed）。

采用与适配：1) 同步 pkijs 3.4.3、electron-updater 6.8.10 与 desktopNetworkPolicy.ts 对 autoUpdater.netSession 的代理+CA 校验（含 app.asar REQUIRED_ASAR_RUNTIME_MODULES）；2) 同步无登录检查更新的容错边界。

定制关系/约束：TCode 更新源统一走 Hub 无登录 generic feed（update-feed.mjs）与 resolveRuntimeTCodeEndpointOrigin()，不携带 ZCode JWT 访问外部域名；auto-update-ca-constraints-smoke 与 network-smoke 需在本地复跑。

验收要点：配置内网 HTTP 代理或自签名根 CA 后可正常检查并下载 Hub 更新包；pkijs 打包进 app.asar；不登录任何云账号可稳定检查更新。

### #31（问题修复，changelog L42）：修复登录验证码偶发无法加载的问题

**不适用**（映射可信度：`exact` | 归属：`ui-author / desktop-author`）。属于 ZCode 云登录验证码视图修复，TCode 已去除云账号登录路径。

官网原文：修复登录验证码偶发无法加载的问题。

官方证据：[packages/ui/src/WelcomeScreen.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/WelcomeScreen.tsx#L1)。

本地现状：`packages/ui/src/WelcomeScreen.tsx:1`（本地无云账号验证码登录界面）。

采用与适配：维持不适用，保留本地 API Key 登录页。

定制关系/约束：无验证码或外部云登录 iframe 加载。

验收要点：WelcomeScreen 不出现外部登录验证码页面。

### #32（问题修复，changelog L43）：修复时间、日期格式不跟随界面语言等本地化问题

**同步**（映射可信度：`exact` | 归属：`ui-author / desktop-author`）。先前多处硬编码 zh-CN 回退或固定 hour:"2-digit" 导致英/日/韩/俄界面出现错误中文或错乱的 12/24 小时制前缀。

官网原文：修复时间、日期格式不跟随界面语言等本地化问题。

官方证据：[packages/ui/src/v4/messageTimeLabel.ts:10](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/messageTimeLabel.ts#L10)（`resolveHourDigits`）；[packages/ui/src/i18n/IntlProvider.tsx:53](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/i18n/IntlProvider.tsx#L53)（`resolveLocalePreferenceFromSettings`）；[packages/desktop/src/main/desktopApplicationMenu.ts:37](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/desktopApplicationMenu.ts#L37)（`resolveSystemApplicationLocale`）；[packages/desktop/src/main/about.ts:100](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/about.ts#L100)（`getAboutMessages`）。

本地现状：`packages/ui/src/v4/messageTimeLabel.ts:1`（本地仍使用早期硬编码逻辑且只适配中英）。

采用与适配：同步 messageTimeLabel.ts、EmbeddedBrowserPaneParts、ModelTrajectoryFormat、workflowObservationFormat、IntlProvider、about.ts 与 desktopWindowsOpenFolderContextMenu.ts。

定制关系/约束：保留 TCode 系统菜单与关于窗口品牌名称（TCode）。

验收要点：切换 5 种界面语言后，消息时间戳、时间线分组、浏览器空态日期、关于窗口和右键菜单回退语种全部匹配所选界面语言。

### #33（问题修复，changelog L44）：模型失效时发送会提示重选，横幅关闭后不再误弹

**同步**（映射可信度：`exact` | 归属：`ui-author / cli-author`）。模型从 Registry 移除（如配置变更或删除模型）后发送按钮静默失效无原因，或关闭横幅后更换另一失效模型被旧关闭状态吞掉。

官网原文：模型失效时发送会提示重选，横幅关闭后不再误弹。

官方证据：[packages/ui/src/v4/composer/composerSubmissionConfig.ts:1168](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/composer/composerSubmissionConfig.ts#L1168)（`resolveSessionModelUnavailable`）；[packages/ui/src/v4/SessionPane.tsx:2040](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/SessionPane.tsx#L2040)（`sessionModelUnavailable`）；[packages/ui/src/ChatErrorBanner.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/ChatErrorBanner.tsx#L1)；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/prompt-turn.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/prompt-turn.ts#L1)。

本地现状：`packages/ui/src/v4/composer/composerSubmissionConfig.ts:1`（本地尚无 resolveSessionModelUnavailable）。

采用与适配：同步 composerSubmissionConfig.ts、SessionPane.tsx、ChatErrorBanner.tsx 及 CLI prompt-turn/SlashCommandPlugin 相关指纹控制 hunk。

定制关系/约束：保留 TCode Hub/Custom OpenAI provider 配置界面跳转路径。

验收要点：会话绑定模型被删后提示横幅明确告知原因并引导重选；用户关闭后不再反复误弹；若另选另一个不可用模型则正常重新提示。

### #34（问题修复，changelog L45）：修复切换模型后设置偶发不生效或卡顿的问题

**同步**（映射可信度：`exact` | 归属：`cli-author / ui-author`）。跨模型切档位分步提交、Host 旧读取晚到覆写及锁误杀同模型调档导致切换设置丢失或 UI 响应停滞。

官网原文：修复切换模型后设置偶发不生效或卡顿的问题。

官方证据：[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/model-config.ts:112](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/handlers/model-config.ts#L112)（`switchModelConfig`）；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/input-admission.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/commands/input-admission.ts#L1)；[packages/ui/src/v4/SessionPane.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/SessionPane.tsx#L1)。

本地现状：`apps/tcode-cli/packages/bootstrap/src/tcode-protocol-v4/commands/handlers/model-config.ts:1`（本地仍为先 setModel 再 setThoughtLevel 两步流）。

采用与适配：同步 CLI model-config.ts、input-admission.ts 及 UI SessionPane / useDraftConfigControl 模型配置同步 hunks。

定制关系/约束：保持 Highspeed 账号分支不启用，保留 TCode 会话请求身份头注入（39797ed3）。

验收要点：快速切换不同模型及同一模型下调节思考档位即时生效且不闪回旧值；连续切草稿/编辑态后下一轮发送使用最新选定模型。

### #35（问题修复，changelog L46）：修复内置浏览器网页无法接收键盘输入的问题

**同步**（映射可信度：`exact` | 归属：`desktop-author`）。guest 未持窗口焦点时按 Esc/Enter/Backspace 等按键会被 ZCode 宿主页面截获或丢失。

官网原文：修复内置浏览器网页无法接收键盘输入的问题。

官方证据：[packages/desktop/src/main/browserView/browserCommandInput.ts:358](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/browserView/browserCommandInput.ts#L358)（`dispatchKeyEvent`）；[packages/desktop/src/main/browserView/browserGuestManager.ts:3840](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/browserView/browserGuestManager.ts#L3840)（`sendInputEvent`）。

本地现状：`packages/desktop/src/main/browserView/browserCommandInput.ts:1`（本地缺失 sendInputEvent 分支）。

采用与适配：同步 browserCommandInput.ts、browserCommandTypes.ts、browserGuestManager.ts 与测试 fixture。

定制关系/约束：保留 9f350d7b guest 销毁归因监控与既有 popup/权限契约。

验收要点：内置浏览器文本框与快捷键可稳定响应键盘输入及组合键，不触发宿主页面停会话或误改输入框；回归 keypress-host-isolation E2E。

### #36（问题修复，changelog L47）：机器人会话支持富文本和更大附件，服务恢复后可续答

**不适用**（映射可信度：`exact` | 归属：`services-author / ui-author`）。涉及飞书/微信/Telegram 外部机器人公网对接（需 @larksuiteoapi/node-sdk 等），TCode 不开放外联机器人通道。

官网原文：机器人会话支持富文本和更大附件，服务恢复后可续答。

官方证据：[packages/services/src/bots/botsService.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/bots/botsService.ts#L1)；[packages/services/src/bots/providers/feishuProvider.ts:1843](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/bots/providers/feishuProvider.ts#L1843)；[packages/services/src/bots/weixinChannelRuntime.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/bots/weixinChannelRuntime.ts#L1)。

本地现状：`packages/ui/src/BotsDialog.tsx`（TCode 已排除外联机器人通道）。

采用与适配：维持排除；不引入 @larksuiteoapi/node-sdk，不启 bots 服务和 BotsDialog。

定制关系/约束：保留零外联边界。

验收要点：packages/desktop 与 packages/services 打包不含 @larksuiteoapi/node-sdk 运行要求；无机器人轮询启动。

### #37（问题修复，changelog L48）：修复部分模型内置工具导致回复内容异常的问题

**同步**（映射可信度：`exact` | 归属：`cli-author`）。特定供应商内置服务端工具流输出会因为缺字段或顺序错位引起回复异常/整轮报错。

官网原文：修复部分模型内置工具导致回复内容异常的问题。

官方证据：[apps/zcode-cli/packages/adapters/src/model/provider-builtin-tool-compat/compat.ts:143](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/adapters/src/model/provider-builtin-tool-compat/compat.ts#L143)（`ProviderBuiltinToolStreamRewriter`）；[apps/zcode-cli/packages/adapters/src/model/reasoning-history-normalization.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/adapters/src/model/reasoning-history-normalization.ts#L1)。

本地现状：`apps/tcode-cli/packages/adapters/src/model/provider-builtin-tool-compat/compat.ts:1`（本地为 3.17.2 版本 compat.ts）。

采用与适配：同步 provider-builtin-tool-compat/compat.ts、reasoning-history-normalization.ts、message-history.ts 与 mcp-format/stream 回归单测。

定制关系/约束：保留 TCode 默认禁用官方联网工具与 5624c937 内网守卫，不因此打开未授权工具。

验收要点：provider-builtin-tool-compat 与 reasoning-history-normalization 单测全部通过；含多轮内置工具卡片及推理签名块回放不报错、不残留格式前缀。

### #38（问题修复，changelog L49）：修复工作流脚本可能绕出沙箱的安全问题

**同步**（映射可信度：`exact` | 归属：`cli-author`）。工作流用户脚本可通过获取外层函数 .constructor 访问宿主 realm 的 Function 并调用 globalThis.\_\_send 等内部通道，构成明显安全漏洞。

官网原文：修复工作流脚本可能绕出沙箱的安全问题。

官方证据：[apps/zcode-cli/packages/dynamic-workflow-runtime/src/child-source.ts:112](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/dynamic-workflow-runtime/src/child-source.ts#L112)（`__emitLine`）；[apps/zcode-cli/packages/dynamic-workflow-runtime/tests/security.test.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/dynamic-workflow-runtime/tests/security.test.ts#L1)。

本地现状：`apps/tcode-cli/packages/dynamic-workflow-runtime/src/child-source.ts:1`（本地仍挂载 globalThis 宿主回调）。

采用与适配：直接同步 child-source.ts 及其 security.test.ts / child-source-bundled.test.ts / failures.test.ts。

定制关系/约束：无特殊分歧，需高优先级随 CLI 一起先构建后检验。

验收要点：dynamic-workflow-runtime/tests/security.test.ts 全量通过；子脚本无法访问或伪造宿主通道与外层 Function。

### #39（问题修复，changelog L50）：修复设置页窄窗口下控件重叠的问题

**同步**（映射可信度：`exact` | 归属：`ui-author`）。模型供应商头和设置分组操作栏在窄窗口换行时会和下方元素重叠。

官网原文：修复设置页窄窗口下控件重叠的问题。

官方证据：[packages/ui/src/settings/model-provider-section/ProviderFamilyModeHeader.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/settings/model-provider-section/ProviderFamilyModeHeader.tsx#L1)；[packages/ui/src/SettingsPage.tsx:284](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/SettingsPage.tsx#L284)；[packages/ui/src/settings/SettingsResourceHeaderActions.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/settings/SettingsResourceHeaderActions.tsx#L1)。

本地现状：`packages/ui/src/SettingsPage.tsx:1`（保留了 39797ed3 的设置溢出修复）。

采用与适配：同步 ProviderFamilyModeHeader、SettingsResourceHeaderActions、SettingsPageParts、SubagentsSection 与 SettingsPage.tsx 窄窗 CSS hunk。

定制关系/约束：与 39797ed3 既有溢出修复以及隐藏手机推送开关规则合并时逐块比对，不破坏 PC 端视觉对齐。

验收要点：将桌面窗口调窄至最小可拖宽度时，设置各分区标题、开关、按钮均无文字截断或按钮重叠。

### #40（问题修复，changelog L51）：额度重置核销前增加确认页，避免误核销

**不适用**（映射可信度：`exact` | 归属：`ui-author / services-author`）。仅服务于 ZCode 云端 Coding Plan / Start 套餐额度券核销，TCode 无该云业务。

官网原文：额度重置核销前增加确认页，避免误核销。

官方证据：[packages/ui/src/components/coding-plan-quota-reset/CodingPlanQuotaResetDialog.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/components/coding-plan-quota-reset/CodingPlanQuotaResetDialog.tsx#L1)。

本地现状：`packages/services/src/session/offPeakInert.test.ts:1`（TCode 已移除云端套餐与额度核销逻辑）。

采用与适配：维持排除/保持惰性。

定制关系/约束：确认设置与账单界面不出现额度核销入口。

验收要点：套餐核销组件不激活且无相关服务外联。

### #41（问题修复，changelog L52）：修复用默认应用打开文件时路径错误的问题

**同步**（映射可信度：`partial` | 归属：`desktop-author / ui-author`）。经比对 a9fe401e..fec97590 差异，desktopMainIpcHelpers.ts、file-open-apps/\* 与 lib/path.ts 均无变更；关联路径处理散见于 officeViewerOpen.ts URI 解码与 ImagePreviewActions.tsx 本机路径守卫，且本地 desktopMainIpcRemote.ts 漏接了 openFileUrlInDefaultApp。存在一定官方提交归因缺口（可能已提前合入 3.17.2 基线）。

官网原文：修复用默认应用打开文件时路径错误的问题。

官方证据：[packages/desktop/src/main/desktopMainIpcHelpers.ts:28](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/desktopMainIpcHelpers.ts#L28)（`openPathInDefaultApp`）；[packages/desktop/src/main/desktopMainIpcHelpers.ts:13](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/desktopMainIpcHelpers.ts#L13)（`openFileUrlInDefaultApp`）；[packages/ui/src/plugin-ui/officeViewerOpen.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/plugin-ui/officeViewerOpen.ts#L1)；[packages/ui/src/image-preview-editor/ImagePreviewActions.tsx:79](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/image-preview-editor/ImagePreviewActions.tsx#L79)。

本地现状：`packages/desktop/src/main/desktopMainIpcHelpers.ts:13`（本地已定义该函数，但 desktopMainIpcRemote.ts 尚未接线 openFileUrlInDefaultApp）。

采用与适配：移植 officeViewerOpen.ts 与 ImagePreviewActions.tsx 路径解码/校验；在 desktopMainIpcRemote.ts 核对并补齐 openFileUrlInDefaultApp（或确认是否允许 file:// 外部打开安全边界），并在 Windows 上对含中文、空格、URI 转义字符的文件名做真实回归。

定制关系/约束：保持 isAllowedExternalOpenUrl 安全白名单，不因放开 file:// URL 引入任意路径执行风险。

验收要点：在含空格/中文/URI 编码路径的本地文件上，通过预览卡片或图片预览“使用默认应用打开”均能正确唤起对应程序。

### #42（问题修复，changelog L53）：修复添加图片时预览偶发丢失的问题

**同步**（映射可信度：`exact` | 归属：`ui-author`）。面板收起再挂载或编辑/拖拽切换 scope 时内存 ref 映射清空，导致已添加图片缩略图无法预览。

官网原文：修复添加图片时预览偶发丢失的问题。

官方证据：[packages/ui/src/plugin-ui/adapters/usePluginUiContextImages.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/plugin-ui/adapters/usePluginUiContextImages.ts#L1)；[packages/ui/src/v4/composer/useComposerAttachments.ts:138](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/composer/useComposerAttachments.ts#L138)；[packages/ui/src/v4/ConversationComposer.tsx:402](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/ConversationComposer.tsx#L402)（`useContextImageAttachments`）。

本地现状：`packages/ui/src/v4/composer/useComposerAttachments.ts:1`（本地为旧附件缓存逻辑）。

采用与适配：同步 usePluginUiContextImages.ts、useComposerAttachments.ts、useContextImageAttachments.ts 及 ConversationComposer / ConversationImageFileMention 接线。

定制关系/约束：与 bf216eb0 草稿首发保留侧栏逻辑协调验证。

验收要点：拖拽、粘贴、点选网页元素或插件注入图片后切换分屏再返回，缩略图与大图预览均不丢失。

### #43（问题修复，changelog L54）：修复删除或归档任务后相关页面未关闭的问题

**同步**（映射可信度：`exact` | 归属：`desktop-author / ui-author`）。之前仅在前端单向突变处触发少数 tab 关闭且遗漏自动归档/后台删除，导致浏览器 guest 等子页面长期残留在后台耗费资源。

官网原文：修复删除或归档任务后相关页面未关闭的问题。

官方证据：[packages/desktop/src/host/windowHostControllerService.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/host/windowHostControllerService.ts#L1)；[packages/ui/src/hooks/useAppPanels.ts:1697](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/hooks/useAppPanels.ts#L1697)（`subscribeTasksRemoved`）；[packages/desktop/test/e2e/conversation-session/task-management/conversation-session-archived-task-closes-side-pane-tabs.test.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/test/e2e/conversation-session/task-management/conversation-session-archived-task-closes-side-pane-tabs.test.ts#L1)。

本地现状：`packages/ui/src/lib/taskLifecycleEvents.ts:1`（本地仍使用易漏的命令侧本地事件广播）。

采用与适配：同步 windowHostControllerService.ts、services IWindowControllerService 信号通道及 useAppPanels.ts subscribeTasksRemoved，移除旧 taskLifecycleEvents.ts。

定制关系/约束：务必与 bf216eb0 的草稿首发侧栏标签交接保护（adoptDraftSidePaneTabs）对齐，确保草稿首发不被误判定为关闭。

验收要点：归档或删除带有 Browser/Terminal/预览标签的任务后，相关 tab 立即关闭且对应 guest WebContents 销毁；取消归档不复活旧标签。

### #44（问题修复，changelog L55）：修复个别异常数据导致对话无法继续同步的问题

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / cli-author / services-author`）。若持久库或流中存在单条字段异常的历史行，V4 strict schema 会拒绝整窗口投影，导致对话无法继续拉取和同步。

官网原文：修复个别异常数据导致对话无法继续同步的问题。

官方证据：[packages/shared/src/zcode-protocol-v4/rows.ts:480](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/zcode-protocol-v4/rows.ts#L480)（`UnreadableConversationRow`）；[apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/conversation-topic-publisher.ts:568](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/zcode-protocol-v4/conversation-topic-publisher.ts#L568)；[packages/ui/src/v4/topicWireDecoder.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/topicWireDecoder.ts#L1)。

本地现状：`packages/shared/src/tcode-protocol-v4/rows.ts:1`（本地缺失 UnreadableConversationRow 降级 union）。

采用与适配：同步 rows.ts / snapshot.ts / transport.ts 降级 schema，以及 CLI projection-rows/materialization/topic-publisher 和 UI 渲染占位处理。

定制关系/约束：映射协议命名空间 zcode-protocol-v4 -> tcode-protocol-v4，保留 desktop-continuous 与 web-remote-replayable 双链路兼容性。

验收要点：构造含损坏字段历史行的对话仍可正常加载其余消息与继续发送新消息，不卡死在同步失败态。

### #45（问题修复，changelog L56）：修复国内用户通过网站登录失败的问题

**不适用**（映射可信度：`exact` | 归属：`ui-author / services-author`）。针对官网 OAuth 重定向回调与旧浏览器 AbortSignal.any 登录失败的修复，属于已排除的云端账号登录链。

官网原文：修复国内用户通过网站登录失败的问题。

官方证据：[packages/web/src/auth/webRegionalOAuth.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/web/src/auth/webRegionalOAuth.ts#L1)。

本地现状：`packages/web/src/auth/WebLoginPage.tsx:1`（TCode 不启用云端网站登录）。

采用与适配：不适用；保留 Web 端仅服务内网远控/分享管理边界。

定制关系/约束：不启用 zaiWebOAuthProvider 及外部域名 OAuth 回调。

验收要点：无面向官网账号系统的网站登录重试或外联认证请求。

### #46（问题修复，changelog L57）：修复摘要信息反复刷新的问题

**同步**（映射可信度：`exact` | 归属：`ui-author`）。流式工具执行期间依赖字段微小变化会导致 QueuedSummaryContent 持续触发刷新动画。

官网原文：修复摘要信息反复刷新的问题。

官方证据：[packages/ui/src/ToolCallBlocks/QueuedSummaryContent.tsx:43](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/ToolCallBlocks/QueuedSummaryContent.tsx#L43)（`AnimatedSummaryContent`）；[packages/ui/src/ToolCallBlocks/ToolLayout.tsx:527](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/ToolCallBlocks/ToolLayout.tsx#L527)（`ToolLayout`）。

本地现状：`packages/ui/src/ToolCallBlocks/QueuedSummaryContent.tsx:1`（本地使用旧版 shouldRefreshQueuedSummaryContent）。

采用与适配：同步 QueuedSummaryContent.tsx、ToolLayout.tsx、ToolSummaryRow.tsx、conversationTimelineLiveTail.ts 与对应浏览器单测。

定制关系/约束：无特殊分歧，注意同步 i18n 文案引用。

验收要点：工具运行及排队摘要更新过程文本平滑稳定，无反复闪现和父容器重挂；queued-summary-streaming.test.mjs 通过。

### #47（问题修复，changelog L58）：点选网页元素不再切换到完整视图或弹出面板遮挡内容

**同步**（映射可信度：`exact` | 归属：`ui-author`）。用户点选元素期望直接引用到左侧输入框，自动切完整视图或弹出空面板会遮挡原网页与聊天栏。

官网原文：点选网页元素不再切换到完整视图或弹出面板遮挡内容。

官方证据：[packages/ui/src/side-pane-full-view/index.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/side-pane-full-view/index.ts#L1)；[packages/ui/src/browser-use/useBrowserDesignMode.ts:536](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/browser-use/useBrowserDesignMode.ts#L536)（`setMode`）。

本地现状：`packages/ui/src/side-pane-full-view/enterRequest.ts:1`（本地仍存在 enterRequest 自动放大触发逻辑）。

采用与适配：同步删除 enterRequest.ts，移植 useBrowserDesignMode.ts / UnifiedBrowserView.tsx / BrowserDesignInspector.tsx 点选行为。

定制关系/约束：兼容已有 side-pane-full-view 悬浮输入框手工切换功能。

验收要点：点击“选择元素”或在普通/设计页点选元素时侧栏保持并排视图不放大，普通页不弹调整面板遮挡页面；回归 browser-design-mode.test.ts 断言。

### #48（问题修复，changelog L59）：对话栏可拖得更窄，减少对页面的遮挡

**同步**（映射可信度：`exact` | 归属：`ui-author`）。宽屏下 35% 最小宽度占比过大，导致右侧浏览器或文档预览空间局促。

官网原文：对话栏可拖得更窄，减少对页面的遮挡。

官方证据：[packages/ui/src/app-shell/WorkspaceShellLayout.tsx:2784](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/app-shell/WorkspaceShellLayout.tsx#L2784)。

本地现状：`packages/ui/src/app-shell/WorkspaceShellLayout.tsx:1`（本地 conversation-column minSize 仍受百分比 "35%" 限制）。

采用与适配：同步 WorkspaceShellLayout.tsx minSize="360px" 及相关 conversation-timeline-resize、ConversationDraftEmptyState 修复。

定制关系/约束：保留 PC 端 360px 下限（与手机端 0px 区分）并确保输入框与工具栏按钮在 360px 下不溢出。

验收要点：在宽屏展开右侧栏时可将对话栏向左拖窄至 360px 附近，Composer 与标题不截断；conversation-timeline-resize.test.mjs 通过。

### #49（问题修复，changelog L60）：修复项目搜索菜单可被误拖动的问题

**同步**（映射可信度：`exact` | 归属：`ui-author`）。无边框标题栏区域的窗口拖拽属性渗透进弹出项目搜索菜单，导致拖动列表或滚动条误拖窗口。

官网原文：修复项目搜索菜单可被误拖动的问题。

官方证据：[packages/ui/src/project-sidebar/ProjectComposerMenu.tsx:363](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/project-sidebar/ProjectComposerMenu.tsx#L363)（`ProjectComposerMenu`）。

本地现状：`packages/ui/src/project-sidebar/ProjectComposerMenu.tsx:1`（本地缺失 [app-region:no-drag]）。

采用与适配：同步 ProjectComposerMenu.tsx 类名及相关项目菜单样式修复（含 @radix-ui/react-menu@2.1.16 patch）。

定制关系/约束：无特殊分歧，同步检查顶部项目菜单交互。

验收要点：在桌面端标题栏旁打开项目搜索菜单，鼠标拖动搜索框或条目区域不会拖动应用窗口。

### #50（问题修复，changelog L61）：修复子代理来源说明显示不全或错乱的问题

**同步**（映射可信度：`exact` | 归属：`ui-author`）。动态工作流长名称（如 <name> (<siteId>@<ordinal>)）在旧版固定宽度徽标中会被截断且排版错位。

官网原文：修复子代理来源说明显示不全或错乱的问题。

官方证据：[packages/ui/src/InteractionRequestOriginBadge.tsx:153](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/InteractionRequestOriginBadge.tsx#L153)（`InteractionRequestOriginBadge`）。

本地现状：`packages/ui/src/InteractionRequestOriginBadge.tsx:1`（本地仍使用 Badge + max-w-40 truncate 截断显示）。

采用与适配：同步 InteractionRequestOriginBadge.tsx、WorkflowAgentFace.tsx（SubagentCollectionIcon）及 interaction-origin-badge.test.mjs。

定制关系/约束：兼容现有 39797ed3 / 5624c937 交互弹窗样式。

验收要点：子代理发起权限或询问卡片时来源名称与 siteId 完整换行显示、不撑破窄屏容器。

### #51（问题修复，changelog L62）：修复更新时残留旧进程导致更新失败、需重启电脑的问题

**同步**（映射可信度：`exact` | 归属：`desktop-author`）。需将 Windows C++ 原生源码目录（windows-runtime-host + installer-process-helper）与 NSIS 脚本同步引入；当前侦察机缺少 Windows CMake 及 Visual Studio 2022/mingw-w64 工具链（关键前置阻塞！）。

官网原文：修复更新时残留旧进程导致更新失败、需重启电脑的问题。

官方证据：[scripts/windows-runtime-host/installer-process-helper.cpp:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/scripts/windows-runtime-host/installer-process-helper.cpp#L1)；[packages/desktop/build/installer.nsh:322](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/build/installer.nsh#L322)（`ZCodeStopPreviousInstallProcesses`）；[packages/desktop/electron-builder.config.js:556](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/electron-builder.config.js#L556)（`assertSignedWindowsHelper`）。

本地现状：`scripts/windows-runtime-host/installer-process-helper.cpp`（本地缺失且需本机 CMake+MSVC/MinGW 工具链编译）。

采用与适配：同步 scripts/windows-runtime-host/\*、build-windows-runtime-host.mjs、installer.nsh 与 electron-builder.config.js；要求构建机安装 Visual Studio 2022 Build Tools（含 C++ 桌面工作负载）与 CMake 后编译产出 helper 二进制再进行打包。

定制关系/约束：将可执行文件/进程名适配为 TCode（如 tcode-installer-process-helper.exe / tcode-runtime-host.exe）并与 3.17.2 source-assets 门禁协同。

验收要点：Windows 环境编译出二进制后运行 installer-process-helper.test.mjs 与 nsis smoke test 通过；升级覆盖运行时能安全结束残留旧进程无需重启电脑。

### #52（问题修复，changelog L63）：更新备份失败时仍可继续安装，失败提示也更准确

**同步**（映射可信度：`exact` | 归属：`desktop-author`）。部分环境文件锁定导致旧版本备份失败时，新版本安装被阻断或提示模糊。

官网原文：更新备份失败时仍可继续安装，失败提示也更准确。

官方证据：[packages/desktop/build/installer.nsh:347](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/build/installer.nsh#L347)（`ZCodeCleanupSnapshot`）。

本地现状：`packages/desktop/build/installer.nsh:1`（本地安装器备份失败可能中断升级或用残余备份错误还原）。

采用与适配：与 #28/#51 合并同步 packages/desktop/build/installer.nsh 与相关测试夹具。

定制关系/约束：文案中英文均按 TCode 名称调整。

验收要点：模拟备份创建失败时安装流程可继续完成或给出明确卸载重试报错，不残留坏备份覆盖文件。

### #53（问题修复，changelog L64）：修复 Linux 桌面版在没有系统密钥环服务时无法登录的问题

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / desktop-author / services-author / cli-author`）。虽然功能描述带“无法登录”，但底层是 TCode 本地模型 API Key 与本机安全凭据库加密核心（credentialService / adapters/shared-credentials），无系统密钥环时 TCode 保存个人模型 API Key 一样报错不可用，因此必须纳入！

官网原文：修复 Linux 桌面版在没有系统密钥环服务时无法登录的问题。

官方证据：[packages/shared/src/credential-security/systemCredentialCipher.ts:42](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/credential-security/systemCredentialCipher.ts#L42)（`enablePrivateFileKeyFallback`）；[packages/desktop/src/main/index.ts:308](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/index.ts#L308)（`fallbackEnabled`）；[packages/desktop/scripts/desktop-native-package-policy.mjs:49](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/scripts/desktop-native-package-policy.mjs#L49)；[scripts/stage-credential-keyring.mjs:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/scripts/stage-credential-keyring.mjs#L1)。

本地现状：`packages/shared/src/credential-security`（本地尚未同步 credential-security 与 @napi-rs/keyring 2.1.2）。

采用与适配：全量引入 packages/shared/src/credential-security、@napi-rs/keyring 2.1.2（含 electron-builder asarUnpack 与 desktop-native-package-policy 裁剪、stage-credential-keyring）、services/credential 与 cli adapters 加密接入。

定制关系/约束：确保仅服务本地模型 API Key/MCP 凭据存储，不因引入凭据模块恢复任何 ZCode 云账号 OAuth 凭据自动导入或外发。

验收要点：credential-security-linux-fallback.test.ts 通过；桌面构建产物仅包含目标平台 @napi-rs/keyring-\*.node 并可正常读写加密后的本机 API Key。

### #54（问题修复，changelog L65）：修复国内账号未关联 BigModel 时无法使用 Start 套餐权益的问题

**不适用**（映射可信度：`exact` | 归属：`services-author / ui-author`）。专属于 Z.ai CN 账号与 BigModel Start 付费套餐体系，违反 TCode 纯内网无云账号边界。

官网原文：修复国内账号未关联 BigModel 时无法使用 Start 套餐权益的问题。

官方证据：[packages/services/src/model-provider/accountProviderConnectionResolver.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/model-provider/accountProviderConnectionResolver.ts#L1)；[packages/shared/src/model-provider-family.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/model-provider-family.ts#L1)。

本地现状：`packages/shared/src/officialMcpInert.test.ts:1`（TCode 已禁用智谱/Z.ai 云账号与 Start 套餐）。

采用与适配：保持排除/惰性；不接入 StartPlanBalanceCard、accountProviderRequestAuthService 等云账号家族解析。

定制关系/约束：保持内网自定义/Hub 受管模型配置与 officialMcpInert 守卫。

验收要点：模型设置页不显示 Start 套餐卡片及 Z.ai/BigModel 云授权状态；不发往 Z.ai 鉴权域。

### #55（问题修复，changelog L66）：修复切换数据存储目录后可能无法登录或需要重新登录的问题

**同步**（映射可信度：`exact` | 归属：`foundation-contracts / services-author / desktop-author`）。同 #53 属于 TCode 本机加密凭据库（个人模型 Key 与配置凭据）在不同数据目录之间迁移时的解密一致性，必须同步以避免切换数据目录后本机已配模型 Key 失效。

官网原文：修复切换数据存储目录后可能无法登录或需要重新登录的问题。

官方证据：[packages/shared/src/credential-security/systemCredentialCipher.ts:333](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/credential-security/systemCredentialCipher.ts#L333)（`shareKeyWithCopiedCredentials`）；[packages/services/src/setting/settingService.ts:486](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/setting/settingService.ts#L486)（`SettingServiceDependencies`）。

本地现状：`packages/services/src/setting/settingService.ts:1`（本地数据目录切换未绑定系统加密 key）。

采用与适配：与 #53 成套同步 SettingServiceDependencies.shareCredentialKeyWithDataRoot、main/host 注入以及 shareKeyWithCopiedCredentials。

定制关系/约束：仅作用于本地存储的模型/工具凭据迁移与校验，切换失败必须保留原数据根目录且不回滚丢失原有数据。

验收要点：设置中切换数据存储目录后，原已保存的本地模型 API Key 与设置仍可正常解密读取，无报错或强制重置；system-credential-data-root.test.ts 逻辑通过。

### #56（问题修复，changelog L67）：修复 Windows 在系统限制或路径含特殊字符时检查更新失败的问题

**同步**（映射可信度：`exact` | 归属：`desktop-author`）。企业内网 Windows 常开启 PowerShell ConstrainedLanguageMode（禁 .NET 方法调用），或用户安装路径带单引号/空格/中文导致签名校验与更新检查直接失败。

官网原文：修复 Windows 在系统限制或路径含特殊字符时检查更新失败的问题。

官方证据：[packages/desktop/scripts/powershell-command.mjs:39](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/scripts/powershell-command.mjs#L39)（`escapePowerShellLiteral`）；[packages/desktop/test/powershell-command.test.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/test/powershell-command.test.ts#L1)。

本地现状：`packages/desktop/scripts/powershell-command.mjs:1`（本地仍使用 -EncodedCommand $zcodeArg0 与 [Console]::OutputEncoding .NET 调用）。

采用与适配：同步 powershell-command.mjs、powershell-command.d.mts 与 powershell-command.test.ts；同时更新注释/临时目录前缀命名风格（如 tcode-signature-）。

定制关系/约束：与 Hub update-feed 签名验签链路完全兼容。

验收要点：powershell-command.test.ts 通过；含单引号、排版引号与中文路径的二进制签名查询成功；受限语言模式下不报 .NET 方法禁用错误。

## 7. 非 Changelog 重大关联变更与扩展体系评估

### 关联变更：扩展进程（Extension Host / @tcode-dev/plugin-api / 插槽体系）

- **裁决**：条件评估/最小隔离同步（归属：`foundation-contracts / desktop-author / services-author / ui-author`）
- **官方入口**：[docs/plugins/extension-host.md:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/docs/plugins/extension-host.md#L1)；[packages/plugin-api/package.json:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/plugin-api/package.json#L1)；[packages/desktop/src/extension-host/viewServer.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/extension-host/viewServer.ts#L1)；[packages/desktop/src/main/extensionHostSupervisor.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/extensionHostSupervisor.ts#L1)
- **现状分析**：3.18.2 新增完整扩展体系（共 102+ 变更文件）。经排查，design-plugin 0.7.2 与现有 12 个 Hub 离线插件不依赖扩展进程；若随 3.18.2 引入以对齐插件平台和避免 App/SettingsPage/useAppPanels 大面积撕裂，必须做好权限与零外联管控。
- **实施与边界**：同步 plugin-api、shared/extension-host、services/extensions、desktop/extension-host 与 ui/extension-slots；确保扩展进程只本地执行受信任插件，不支持公网自动下载与未授权外联，Web/手机端照官方契约隐藏扩展入口。
- **验收要点**：无扩展插件时扩展示警/分区不显示；扩展恶意越界路径访问被 viewServer realpath 拒绝；无扩展时不影响现有启动和冷启动性能。

### 关联变更：Windows 原生进程宿主（windows-runtime-host）

- **裁决**：同步（存在本机编译工具链阻塞）（归属：`desktop-author`）
- **官方入口**：[scripts/windows-runtime-host/main.cpp:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/scripts/windows-runtime-host/main.cpp#L1)；[scripts/windows-runtime-host/installer-process-helper.cpp:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/scripts/windows-runtime-host/installer-process-helper.cpp#L1)；[scripts/build-windows-runtime-host.mjs:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/scripts/build-windows-runtime-host.mjs#L1)；[packages/services/src/windows-runtime-host/index.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/services/src/windows-runtime-host/index.ts#L1)
- **现状分析**：上游仓库未带预编译 .exe，必须用 CMake + Visual Studio 2022（或 mingw-w64）从 C++ 源码构建。当前侦察环境未安装 Windows cmake/cl.exe/mingw-w64（WSL 内仅装有 Linux g++，无 mingw 交叉编译器）。
- **实施与边界**：同步 C++ 源码（适配产品/路径命名）及打包检测脚本，同时同步准备 Windows 构建机 MSVC/CMake 工具链后再执行打包与测试。
- **验收要点**：在具备 CMake+MSVC 的构建机上 build-windows-runtime-host.mjs 成功生成宿主与安装 helper，且 CLI Job 回收与 NSIS 安装测试全通。

### 关联变更：Agent 崩溃本地诊断归因

- **裁决**：同步（需保留内网隐私与 RUM 屏蔽）（归属：`foundation-contracts / desktop-author`）
- **官方入口**：[packages/shared/src/agent-crash-diagnostic/agentCrashDiagnostic.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/agent-crash-diagnostic/agentCrashDiagnostic.ts#L1)；[packages/desktop/test/agent-crash-diagnostic.node.test.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/test/agent-crash-diagnostic.node.test.ts#L1)
- **现状分析**：优化 Agent 子进程异常退出时的本地日志诊断与脱敏，注意源码中提及向 RUM 上报分支不得违反 TCode 零外联禁遥测准则。
- **实施与边界**：同步本地诊断分类与凭据脱敏逻辑，确保只写本地日志（配合 9f350d7b 本地 crash dump 策略），严禁向互联网 RUM 域名发包。
- **验收要点**：agent-crash-diagnostic.node.test.ts 与 telemetryGuard 通过；无外网遥测请求。

### 关联变更：插件启动预算、目录发现与会话内按需安装审批

- **裁决**：同步（归属：`cli-author / foundation-contracts / ui-author`）
- **官方入口**：[apps/zcode-cli/packages/bootstrap/src/plugin-startup-budget/module.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/plugin-startup-budget/module.ts#L1)；[apps/zcode-cli/packages/bootstrap/src/plugin-discovery/refresh.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/bootstrap/src/plugin-discovery/refresh.ts#L1)；[packages/shared/src/zcode-protocol-v4/pluginInstall.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/zcode-protocol-v4/pluginInstall.ts#L1)；[packages/ui/src/v4/PluginInstallCard.tsx:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/ui/src/v4/PluginInstallCard.tsx#L1)
- **现状分析**：旧版共用 3 秒总预算会导致超时后整进程彻底跳过插件；新版拆分布局预算并允许降级 toast 提示及会话内受控安装确认。
- **实施与边界**：同步预算控制、降级事件提示与 PluginInstallCard，安装来源强制锁定内网 Hub 市场。
- **验收要点**：首装或大缓存冷启动不再永久丢失插件加载；会话内推荐安装经审批卡片走 Hub 安装流程。

### 关联变更：CLI 上下文组成、提示词缓存稳定、Legacy Fork 与工作流 WebSearch 预算

- **裁决**：同步（归属：`cli-author`）
- **官方入口**：[packages/shared/src/zcode-protocol-v4/context-composition/contract.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/shared/src/zcode-protocol-v4/context-composition/contract.ts#L1)；[apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/core/src/runtime/methods/context-refresh.ts#L1)；[apps/zcode-cli/packages/core/src/runtime/methods/session-fork.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/core/src/runtime/methods/session-fork.ts#L1)；[apps/zcode-cli/packages/core/src/subagent/runner.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/core/src/subagent/runner.ts#L1)
- **现状分析**：CLI 内核在上下文缓存命中、子代理生命周期和状态落盘并发上有多处关键稳定修复。
- **实施与边界**：成套同步 core/adapters/bootstrap 相关增量；保留 8bb539b8 bash 文件输出限流、39797ed3 请求身份头与 5624c937 webfetch 私网守卫。
- **验收要点**：apps/tcode-cli 下 core/adapters/bootstrap 全量相关单测通过，8bb539b8/39797ed3/5624c937 回归测试不退化。

### 关联变更：服务端 CLI（tcode-server-cli）Docker 僵尸锁与版本回收

- **裁决**：同步（归属：`services-author`）
- **官方入口**：[packages/zcode-server-cli/src/runtime/lock.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/zcode-server-cli/src/runtime/lock.ts#L1)；[packages/zcode-server-cli/src/runtime/releaseManager.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/zcode-server-cli/src/runtime/releaseManager.ts#L1)；[packages/zcode-server-cli/src/platform/serviceManager.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/zcode-server-cli/src/platform/serviceManager.ts#L1)
- **现状分析**：对 SSH/Docker 远程托管后端稳定性与磁盘空间控制直接有益。
- **实施与边界**：同步到 packages/tcode-server-cli，注意保留本地远端资产与脚本命名。
- **验收要点**：packages/tcode-server-cli packaging.test.ts 及构建检查通过。

### 关联变更：web-share 打包隔离修复与 node-repl-host 构建身份文件

- **裁决**：同步（归属：`cli-author / ui-author`）
- **官方入口**：[packages/web-share/vite.config.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/web-share/vite.config.ts#L1)；[apps/zcode-cli/packages/node-repl-host/scripts/build.mjs:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/node-repl-host/scripts/build.mjs#L1)
- **现状分析**：随 3.18.2 引入 session-control 与 message 文件菜单改动配套所需的构建边界修正。
- **实施与边界**：同步 web-share/vite.config.ts 与 node-repl-host build-identity 生成逻辑。
- **验收要点**：packages/web-share vite 构建通过；node-repl-host dist/build-identity.json 产出并触发正确缓存更新。

### 关联变更：CLI 内存诊断日志与导出日志 JSONL 脱敏修复

- **裁决**：同步（归属：`cli-author / desktop-author`）
- **官方入口**：[apps/zcode-cli/packages/adapters/src/memory-diagnostics/recorder.ts:1](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/apps/zcode-cli/packages/adapters/src/memory-diagnostics/recorder.ts#L1)；[packages/desktop/src/main/exportLogs.ts:178](https://github.com/zai-org/ZCode/blob/fec975905a2abd4c07e35c40d51fa097a2258ec9/packages/desktop/src/main/exportLogs.ts#L178)
- **现状分析**：3.18.1 新增 CLI 内存诊断并修复导出诊断包时的 JSONL 破坏问题。
- **实施与边界**：同步 adapters/memory-diagnostics（含 exports 子路径）与 exportLogs.ts allowlist 规则。
- **验收要点**：export-logs JSONL 每行保持合法 JSON 且敏感键均脱敏，token 计数键完整保留。

## 8. 17 个内置官方插件与 12 个 Hub 离线插件清单

### 17 个内置官方插件（含 TCode 额外兼容项 `document-skills` 0.1.9）

| 插件名                              | 上游目标版本 | 本地版本 | 裁决                                 | 关键说明                                                                                                                                     |
| ----------------------------------- | ------------ | -------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `visualize`                         | 0.1.2        | 0.1.1    | `sync-with-offline-guard`            | defaultEnabled改为false；保留TCode固定vendor与runtime-manifest，禁止恢复公网CSP                                                              |
| `node-repl-host`                    | 0.7.0        | 0.7.0    | `sync-compatible-changes`            | 新增dist/build-identity.json与CUA build-id/协议细化，保留TCode MCP维护生命周期                                                               |
| `android-emulator`                  | 0.1.1        | 0.1.0    | `sync`                               | 路径与tool-security加固；保持默认关闭与Gradle离线约束                                                                                        |
| `browser-use`                       | 0.5.1        | 0.5.1    | `retain-verify`                      | a9..fec9零diff；继续保留TCode独立浏览器与子代理限制                                                                                          |
| `documents`                         | 0.2.2        | 0.2.1    | `sync-bump-with-tcode-assets`        | 仅version bump + agents/visual-judge.md color调整；保留document-skills兼容与离线渲染                                                         |
| `pdf`                               | 0.2.3        | 0.2.2    | `sync-bump-with-tcode-assets`        | 仅version bump + agents/visual-judge.md color调整；保留离线cMaps/WASM约束                                                                    |
| `presentations`                     | 0.2.2        | 0.2.1    | `sync-bump-with-tcode-assets`        | 仅version bump + agents/visual-judge.md color调整                                                                                            |
| `spreadsheets`                      | 0.2.2        | 0.2.1    | `sync-bump-with-tcode-assets`        | 仅version bump + agents/visual-judge.md color调整；保留LibreOffice离线重算                                                                   |
| `image-search`                      | 0.1.1        | 无       | `exclude`                            | 依赖Z.ai云JWT MCP，继续排除                                                                                                                  |
| `ios-simulator`                     | 0.1.0        | 0.1.0    | `retain-no-diff`                     | a9..fec9零diff                                                                                                                               |
| `restore-legacy-sessions`           | 0.1.0        | 0.1.0    | `retain-no-diff`                     | a9..fec9零diff                                                                                                                               |
| `plugin-creator`                    | 0.1.1        | 0.1.1    | `retain-no-diff`                     | a9..fec9零diff                                                                                                                               |
| `skill-creator`                     | 0.1.0        | 0.1.0    | `retain-no-diff`                     | a9..fec9零diff                                                                                                                               |
| `zcode-guide`                       | 0.3.0        | 0.3.0    | `sync-adapted`                       | 仅skills/diagnosing-hooks/SKILL.md更新；保留TCode路径与Hub说明                                                                               |
| `design`                            | 0.7.2        | 无       | `sync-adapt-brand-and-offline-check` | 全新内置插件(394文件)，含完整源码与design-resources；适配.tcode-plugin、TCODE_PLUGIN_ROOT，审查skeletons外链Google Fonts字体在内网的降级行为 |
| `computer-use`                      | 0.6.5        | 无       | `keep-tcode-hub-distribution`        | a9..fec9零diff，上游仍为占位；TCode继续经Hub独立分发Windows x64原生包(0.6.5/0.6.6)                                                           |
| `zcode-site`                        | 0.5.0/0.5.1  | 无       | `exclude`                            | 定义0.5.0/package.json 0.5.1新增站点访问统计，属TCode明确排除范围                                                                            |
| `document-skills`（TCode 本地兼容） | —            | 0.1.9    | `retain`                             | 保留 TCode 历史聚合兼容入口                                                                                                                  |

### 12 个 Hub 离线插件（`apps/tcode-cli/dependencies/offline-plugins/manifest.json`）

共 12 项（`video2code@0.6.1`、`excalidraw@0.3.4`、`zcode-mcp-app-dev@0.1.1`、九大 Craft 插件 `@0.2.4`：`photocraft`、`vectorcraft`、`pdfcraft`、`designcraft`、`wordcraft`、`gridcraft`、`deckcraft`、`cadcraft`、`soundcraft`）。

> 保持 Hub 离线插件包原字节与版本号（预发布号比较规则），在 Phase 3 针对新版 pluginInstall、startup-budget、office-runtime 与 node-repl-host 0.7.0 契约做生命周期回归。
