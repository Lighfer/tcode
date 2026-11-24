# TCode 对 ZCode v3.18.2 上游同步实施计划

> **范围说明**：本文件为 Phase 1 上游侦察与规划交付物，指导 Phase 2/3 各 Worker 并行与串行实施。同步源基线为 ZCode `a9fe401eede6e6e5e01be9048679c206fe6f02d9`（v3.17.2）→ `fec975905a2abd4c07e35c40d51fa097a2258ec9`（v3.18.2），本地基准为 `main` @ `8bb539b8820c1ff1c5b9ba46ad904ad75e7ccdb9`（`0.0.21`）。
> 详尽逐条证据见 [upstream-sync-3.18.2.analysis.md](upstream-sync-3.18.2.analysis.md)、结构化来源见 [upstream-sync-3.18.2.sources.json](upstream-sync-3.18.2.sources.json)、全量 5,140 条分类索引见 `.agent-runtime/upstream-sync-3.18.2/diff-index.json`。

## 1. 阶段编排与依赖顺序

```mermaid
flowchart TD
  P0["Phase 0 前置: 安装依赖 & 验证 Windows CMake/VS2022 C++ 编译链"] --> W1A["Wave 1: foundation-contracts (shared/session-control/design-runtime/plugin-api/deps)"]
  P0 --> W1B["Wave 1: hub-share (Hub /api/v1/shares/mine & TTL 契约, 已并行推进)"]
  W1A --> W2A["Wave 2: cli-author (apps/tcode-cli/* & design-plugin 0.7.2 & 内置插件)"]
  W1A --> W2B["Wave 2: services-author (services/client/provider/server/tcode-server-cli)"]
  W1B --> W2B
  W1A --> W3A["Wave 3: desktop-author (main/host/extension-host/preload/build/windows-runtime-host)"]
  W2A --> W3A
  W2B --> W3A
  W1A --> W3B["Wave 3: ui-author (packages/ui/web/share-ui/web-share & 5语种)"]
  W2B --> W3B
  W3A --> W4["Wave 4: 集成检查、12 Hub离线插件回归、Windows打包与零外联验收"]
  W3B --> W4
```

### 状态所有权与关键边界时序

```mermaid
sequenceDiagram
  participant UI as UI (Design/Edit/Share/Worktree)
  participant Host as Desktop Main & Window Host
  participant CLI as apps/tcode-cli Runtime & Inbox
  participant Hub as 内网 Hub (apps/tcode-hub)

  Note over UI,CLI: 所有写入与会话控制严格按 workspaceIdentity?.trim() || workspacePath 隔离
  UI->>Host: 分享创建/查询/延寿/撤销 (/api/v1/shares/mine)
  Host->>Hub: 走 resolveRuntimeTCodeEndpointOrigin() (省略缺失字符串字段，不传 null)
  UI->>Host: 浏览器 Design 源码写回 (仅 file:///localhost)
  Host->>Host: fileService.withDesignSourceLock (realpath + dev/ino 串行锁)
  UI->>CLI: Composer 编辑态 / SessionTool 控制命令
  CLI->>CLI: CommandInbox 串行准入 + UnreadableConversationRow 逐行降级
  Host->>UI: onDynamicTasksRemovedSignal (权威目录删/归档广播 -> 关闭对应侧栏标签与 guest)
```

---

## 2. Phase 0：依赖与 Windows 原生编译环境前置

1. **Windows C++ 编译工具链前置阻塞**：
   - 上游 `scripts/windows-runtime-host/` 包含 `main.cpp`（CLI Job 宿主）与 `installer-process-helper.cpp`（NSIS 旧进程清理），**无预编译 `.exe`**。
   - 侦察环境实测缺少 Windows `cmake`、MSVC `cl.exe`（VS 2022）及 `mingw-w64`。Phase 2/3 构建 Windows 产物前必须在配备 **CMake + Visual Studio 2022 C++ Build Tools** 的 Windows 环境执行 `pnpm --filter @tcode/desktop run prepare:windows-runtime-host` 验证生成可执行文件。
2. **npm 依赖增删清单**（保持 `electron@44.7.0`、`node@24.14.0`、`pnpm@10.33.2`）：
   - **必须引入/升级**：
     - 根 `package.json`：`pnpm.overrides["@electron/rebuild>node-abi"] = "4.37.0"`、`electron-to-chromium = "1.5.452"`、`pnpm.patchedDependencies["@radix-ui/react-menu@2.1.16"] = "patches/@radix-ui__react-menu@2.1.16.patch"`。
     - `packages/desktop`：`electron-updater` `^6.8.3` → `6.8.10`、新增 `pkijs` `3.4.3`、新增 `@napi-rs/keyring` `2.1.2`、新增 `@modelcontextprotocol/server` `2.0.0`、devDeps `esbuild` `^0.25.0`。
     - 新建工作区包：`packages/session-control`（`zod: 4.6.5`）、`packages/design-runtime`（`parse5: 7.3.0`）、`packages/plugin-api`（`zod: 4.6.5`）。
     - 现有工作区包：`packages/shared` / `packages/server` / `apps/tcode-cli/packages/cli` 新增 `@napi-rs/keyring: 2.1.2`；`packages/services` & `apps/tcode-cli/packages/adapters` 新增 `yauzl: ^3.3.0` + `@types/yauzl: ^2.10.3`；`apps/tcode-cli/packages/core` 新增 `@tcode/session-control` + `zod: 4.6.5`；`packages/ui` 新增 `@floating-ui/dom: 1.7.6`、`@radix-ui/react-popper: 1.2.8`；`packages/web` 新增 `core-js: ^3.51.0`；CLI 测试按需更新 `vitest: ^4.1.5`、`node-forge: ^1.4.0`。
   - **明确不装或按排除策略剔除**：`@larksuiteoapi/node-sdk`（仅飞书机器人）、`@rive-app/react-webgl2`（`persona.tsx` 零调用）、`lottie-web`（仅云内容弹窗）、`@agentclientprotocol/sdk`（上游未使用）、`qrcode`（当前 TCode 无 `packages/ui/src/web-remote-control`，仅机器人用）。

---

## 3. 分 Worker 详细实施包与独占边界

### Worker A：`foundation-contracts`（194 个差异条目）

- **独占修改范围**：`packages/session-control/*`、`packages/design-runtime/*`、`packages/plugin-api/*`、`packages/shared/*`、`architecture-policy.yaml`、`scripts/architecture/session-control-boundary.mjs`、`scripts/test/session-control-boundary.test.mjs`、`patches/@radix-ui__react-menu@2.1.16.patch`、根 `package.json`、`packages/desktop/package.json`（依赖区）、`pnpm-lock.yaml`。
- **核心任务**：
  1. 新建 `@tcode/session-control`、`@tcode/design-runtime`、`@tcode/plugin-api`（对齐 `@tcode` 命名空间，保持契约纯粹）。
  2. 同步 `packages/shared`：
     - `locale.ts`（5 种界面语言 + `toPersistedSettingsLocaleFields` 旧字段防重置降级）、`env.ts`（增加客户端语言传递变量，**严守 `TCODE_TELEMETRY_ENABLED` 恒为 `false`**）。
     - `conversation-share.ts`（`min_ttl_ms`/`max_ttl_ms`、`ttl_ms`/`source_session_id`、`/shares/mine` 类型；对齐 `hub-share` 契约，不输出 `null` 可选字段）。
     - `credential-security/*`（`enablePrivateFileKeyFallback`、`shareKeyWithCopiedCredentials`、`@napi-rs/keyring`）。
     - `tcode-protocol-v4/*`（`rows.ts` `UnreadableConversationRow`、`context-composition/`、`pluginInstall.ts`）、`agent-crash-diagnostic/*`、`extension-host/*`。
  3. **保留 TCode 定制交集（12 文件）**：逐 hunk 保留 `39797ed3` / `5624c937` 中在 `channels.ts`、`platform.ts`、`protocol.ts`、`validationAppSettings.ts`、`test-ids.ts`、`tcode-protocol*` 与 `tcodeEndpoint.ts` 里的扩展字段（如资源管理器右键菜单开关、WebTools 内网开关、会话/项目上下文透传）。
- **交接验证**：`pnpm typecheck` 覆盖新增子包（或先单包 `tsc -b`），确认 `scripts/architecture/session-control-boundary.mjs` 与 `telemetryGuard` 通过。

### Worker B：`cli-author`（1,227 个差异条目 + 17 内置插件）

- **独占修改范围**：`apps/tcode-cli/**`（含新建 `apps/tcode-cli/packages/design-plugin/`）。
- **核心任务**：
  1. **构建顺序铁律**：改完 `contracts` 或 `core` 源码后，必须先执行 `pnpm --dir apps/tcode-cli/packages/contracts build` 与 `pnpm --dir apps/tcode-cli/packages/core build`，再检查下游 `adapters` / `bootstrap` / `cli`。
  2. **核心增量**：
     - `dynamic-workflow-runtime/src/child-source.ts` 沙箱逃逸修复（闭包私有 `__emitLine` / `__finishExecution` 并删除全局回调）+ 安全测试。
     - `core/src/tool/session-control/`（对齐 `AGENTS.md` 边界：不越权访问/伪造 `workspaceIdentity`，后台子代理不继承发起者 yolo）。
     - `adapters/src/storage/session-store/repositories/usage.ts` 与 `sqlite-session-store.ts`：移除 30 天 `pruneUsage` 自动清理。
     - `adapters/src/model/provider-builtin-tool-compat/` & `reasoning-history-normalization.ts`、`core/src/runtime/`（上下文前缀稳定、Legacy fork 快照、subagent kill/timer 修复、memory-diagnostics）。
     - `bootstrap`：`model-config.ts` / `input-admission.ts` 模型切档原子化防覆盖、`fork-edit-retry.ts`、`permanent-deletion.ts`、`plugin-startup-budget/`、`plugin-discovery/`。
  3. **17 个内置官方插件适配**：
     - 新增 **`design-plugin` 0.7.2**：适配 `.tcode-plugin/plugin.json`、`TCODE_PLUGIN_ROOT` 环境变量、`author` 标识；**审查 `design-resources/design-skeletons/*/example.html` 中的 Google Fonts 外链**，在技能指引/校验里标注内网离线使用系统回退字体；检查 `hooks/design-rules` 在 Windows Git Bash / `run-hook.cmd` 下的兼容性。
     - `visualize-plugin` 0.1.2：默认关闭（`defaultEnabled: false`），**严禁恢复公网 CSP，完整保留 TCode 固定 `assets/vendor` 与 `runtime-manifest.json`**。
     - `node-repl-host` 0.7.0：接入 `dist/build-identity.json` 与 `official-plugin-definitions.ts` `buildIdentityPath`。
     - 办公四插件（`documents 0.2.2`、`pdf 0.2.3`、`presentations 0.2.2`、`spreadsheets 0.2.2`）：同步 `agents/visual-judge.md` 与版本，保留本地 `document-skills 0.1.9` 兼容与离线资源；`android-emulator 0.1.1`、`tcode-guide 0.3.0`（仅 `diagnosing-hooks/SKILL.md`）按需同步。
     - **排除项**：不引入 `zcode-site-plugin`、`image-search`、不激活 `superpowers-plugin`、`zcode-cua-plugin` 维持既有 Hub 分发占位。
  4. **保留 TCode 定制交集（22 文件）**：逐 hunk 保留 `8bb539b8`（`bash.ts` 输出防失控写入）、`39797ed3`（`create-app.ts` / `subagent.ts` / `server-operations.ts` 会话项目请求身份）、`5624c937`（`webfetch.ts` / `call-runner.ts` / `runtime-tools.ts` 内网守卫）。

### Worker C：`services-author`（225 个差异条目）

- **独占修改范围**：`packages/services/*`、`packages/client/*`、`packages/provider/*`、`packages/provider-node/*`、`packages/server/*`、`packages/tcode-server-cli/*`。
- **核心任务**：
  1. 同步 `managed-worktree-tasks/*`、`app-control/*`、`conversation-share/*`（与 `hub-share` 联调 `capabilities` TTL、`preparations` `ttl_ms`/`source_session_id`、`/api/v1/shares/mine` 分页/修改/撤销/恢复/删除及 410 `code: 3218`）、`settingService.ts`（`shareCredentialKeyWithDataRoot` 与 locale 兼容落盘）、`credential/`（`@napi-rs/keyring`）、`fileService.ts`（`withDesignSourceLock` 路径+inode 锁）、`extensions/*`、`tcode-server-cli`（Docker PID 1 僵尸锁与 release 目录自动回收）。
  2. **明确排除/保持惰性**：**不启也不连接** `bots/*`（飞书/微信/Telegram）、`voice-input/*`、`bigmodel/*`、`oauth/*`、`accountProviderConnectionResolver` / `accountProviderRequestAuthService`（CN/Start Plan 云鉴权）。
  3. **保留 TCode 定制交集（4 文件）**：`packages/client/src/globals.d.ts`、`packages/services/src/node.ts`、`project-storage/contract.ts`、`tcodeAgentService.ts` 保留 `39797ed3` 与 `5624c937` 增量。

### Worker D：`desktop-author`（156 个源码/脚本条目 + `scripts/windows-runtime-host/` + `desktop/test/` 协调）

- **独占修改范围**：`packages/desktop/src/{main,preload,host,extension-host,renderer}/*`、`packages/desktop/{build,scripts}/*`、`packages/desktop/electron-builder.config.js`、`packages/desktop/tsup.config.ts`、`scripts/windows-runtime-host/*`、`scripts/build-windows-runtime-host.mjs`、`scripts/stage-credential-keyring.mjs`。
- **核心任务**：
  1. **更新与网络证书链（必须保 TCode Hub 端点）**：
     - 同步 `autoUpdater.ts`（`autoInstallOnAppQuit = false`、移除 `before-quit` 安装、关闭窗口不中断下载）、`desktopNetworkPolicy.ts`（为 `autoUpdater.netSession` 配置代理与 `pkijs` 3.4.3 证书链校验）、`manifestUpdateProvider.ts`（无登录凭据不阻断检查；更新源默认延续 `update-feed.mjs` 与 `resolveRuntimeTCodeEndpointOrigin()`，**不连外网 ZCode 更新/JWT**）。
     - 同步 `powershell-command.mjs` 受限语言模式与单引号转义修复、`installer.nsh` 与 `patch-nsis-install-section.mjs`（修复安装残留、备份失败容错、集成 `installer-process-helper`）。
  2. **打包与原生资产门禁**：
     - 同步 `electron-builder.config.js`（`REQUIRED_ASAR_RUNTIME_MODULES` 增加 `pkijs`，`asarUnpack` 增加 `node_modules/@napi-rs/keyring-*/**/*.node`、`yauzl`->`pend` 闭包、macOS locale 校验）与 `desktop-native-package-policy.mjs`（裁剪非目标平台 `@napi-rs/keyring-*`）。
     - 适配 `scripts/windows-runtime-host/*`（品牌名 TCode）并完成本地/构建机编译验证；同步 `stage-credential-keyring.mjs`。
     - 确认 `desktopSpellcheckPolicy.ts` 与 `pnpm verify:source-assets` 门禁继续通过，无新增 Chromium/Electron 自带外联。
  3. **主进程/Host 行为修复**：
     - 同步 `browserCommandInput.ts` & `browserGuestManager.ts`（`sendInputEvent` 键盘输入 + `promoteDraftTabs`，**保留 `9f350d7b` 崩溃与 guest 销毁归因**）、`windowHostControllerService.ts`（`onDynamicTasksRemovedSignal`）、`unreadBadge.ts`、`exportLogs.ts`（JSONL 合法性与 token 计数键保留）、`desktopCaptureBrowserGuestPage.ts`、`embeddedBrowserDesignBridge.ts`、`desktopMainIpcHelpers.ts`/`desktopMainIpcRemote.ts`（核对 `openFileUrlInDefaultApp` 路径安全性）、`extensionHostSupervisor.ts` & `extension-host/*`（`viewServer.ts` 插件根目录 `realpath` 防逃逸，禁公网访问）。
  4. **明确排除**：不注册 `microphone-access/*` IPC、不启用 `mobilePushConnection` 外部推送。
  5. **保留 TCode 定制交集（6 文件）**：`browserGuestManager.ts`、`desktopMainIpcPlatform.ts`、`desktopWindowsOpenFolderContextMenu.ts`、`main/index.ts`、`preload/index.ts`、`renderer/src/desktopPlatform.ts`。

### Worker E：`ui-author`（675 个条目 + `packages/web-share/` 2 个条目）

- **独占修改范围**：`packages/ui/**`、`packages/web/**`、`packages/share-ui/**`、`packages/web-share/**`。
- **核心任务**：
  1. **新增功能与交互**：
     - 5 种语言包（`zh-CN`、`en-US`、`ja-JP`、`ko-KR`、`ru-RU`）+ `IntlProvider.tsx` + `messageTimeLabel.ts`；补齐 TCode 定制（8bb539b8/39797ed3/5624c937）词条，替换所有新词条里的 ZCode 品牌为 TCode。
     - 分享：导入 `ConversationShareExpiryPicker`、`SettingsShareManagement` 与 `packages/web/src/share-manage/*`（注意无云登录态时 401 处理不依赖云登录弹窗）。
     - 输入体验：`composer-edit-mode`（`useDraftConfigControl` 编辑态保留配置）、`selection-comment`、修复 `usePluginUiContextImages` & `useComposerAttachments` 图片预览丢失、`PermissionDialog` 模式菜单。
     - 阅读与侧栏：正文 `message.tsx` 逐词渐显 + **补齐正文文件链接右键 `revealFileInFileManager`（同时守住 `packages/web-share/vite.config.ts` 打包隔离）**、连续工具汇总 `conversationAssistantWorkItems.ts`、`QueuedSummaryContent`/`ToolLayout` 防闪烁、`InteractionRequestOriginBadge` 换行。
     - 内置浏览器 & 项目/归档：`browser-use` 设计工具/设备预设/PNG&PDF导出/LiveReload/`browserRecentVisitsStore`、删 `side-pane-full-view/enterRequest.ts`、工作区归档删 `taskLifecycleEvents.ts` 改为 `useAppPanels.ts` 订阅 `subscribeTasksRemoved`（**严密合入 `bf216eb0` 草稿首发标签交接逻辑**）、`ManagedWorktreesDialog`、`ProjectEditor`、`MemorySettingsSection` 每设备记忆、`WorkspaceShellLayout` 360px 下限、`ProjectComposerMenu` no-drag、`ProjectDirectoryProvider` 新增未读基线、`ImagePreviewActions`、`PluginAutoRecommendationSetting`（仅连 Hub/内置插件）、`macOS` 字体平滑设置（仅 macOS 渲染）。
  2. **绝对禁止渲染的控件清单（UI 红线检查表）**：
     - 禁止在 Composer 渲染 `VoiceInputControls` / `useComposerVoiceInput` / `useMicrophonePermissionGuide`。
     - 禁止在 `SettingsPage.tsx`、`settingsPageHelpers.tsx` 与 `settingsSearchIndex.ts` 渲染/索引 `mobilePushEnabled` 手机推送开关。
     - 禁止渲染 `WelcomeScreen` 云 OAuth/验证码登录、`StartPlanBalanceCard`、`CodingPlanQuotaResetDialog`、`BotsDialog`、`CloudContentDialog`/`MarketingBanner` 与 ZCode Sites 面板。
  3. **保留 TCode 定制交集（18 文件）**：`App.tsx`、`Root.tsx`、`SettingsPage.tsx`、`settingsPageHelpers.tsx`、`AnimatedSidePanePanel.tsx`、`UnifiedBrowserView.tsx`、`useAppPanels.ts`、`SessionPane.tsx`、`workspaceSidePane.ts`、`tcodeSessionStore*`、`zh-CN.ts`/`en-US.ts` 等。

---

## 4. 风险矩阵与缓解措施

| 风险等级  | 风险点                                                   | 触发条件 / 影响                                                                                                  | 缓解策略                                                                                                                                                   |
| --------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0 高** | Windows C++ 原生编译环境缺失                             | 侦察机无 CMake/VS 2022，缺少 `runtime-host` / `installer-process-helper` exe 会导致 CLI 启动 ENOENT 与 NSIS 失败 | 在有 MSVC/CMake 的 Windows 构建机先编译并落盘，补跑 `installer-process-helper.test.mjs` 与 `windowsInstallerCompile.test.ts`                               |
| **P0 高** | `@napi-rs/keyring` 原生包与 `pkijs` / `yauzl` 闭包漏打包 | ESM 生产包内缺 `.node` 或 `pend` 子依赖导致启动崩溃                                                              | 按 `desktop-native-package-policy.mjs`、`electron-builder.config.js` `REQUIRED_ASAR_RUNTIME_MODULES` 及 `stage-credential-keyring.mjs` 验收实际 `app.asar` |
| **P1 高** | TCode 63 个定制交集与守卫被误覆盖                        | `update-feed.mjs`、`bf216eb0` 草稿面板交接、`5624c937` 私网守卫或 `TCODE_TELEMETRY_ENABLED` 退化                 | 严禁整文件替换交集文件；合并后执行 `telemetryGuard`、`officialMcpInert`、`offPeakInert` 与定制单测                                                         |
| **P1 中** | `design-plugin` 0.7.2 内网字体与 Hook 兼容性             | `design-skeletons` 含 Google Fonts 外链，Windows Hook `sh` 执行差异                                              | 离线验收时验证外网阻断下设计稿不白屏卡死；实测 Windows 下 SessionStart `design-rules` + `run-hook.cmd`                                                     |
| **P1 中** | `Extension Host` 引入新攻击面/外联可能                   | 插件代码常驻或打开非插件目录文件                                                                                 | 保留 `viewServer.ts` `realpath` 限制，默认不预装任何外部扩展，确认零外联不触发扩展市场外网请求                                                             |
| **P2 中** | `openPathInDefaultApp`（第 41 条）归因缺口               | `3.17.2..3.18.2` 未见独立修改，本地 `desktopMainIpcRemote.ts` 漏接 `openFileUrlInDefaultApp`                     | 按真实 Windows 含空格/中文/`file://` 路径做实机打开验证并核对是否安全补接                                                                                  |

---

## 5. 集中验证与交付门禁（基于仓库真实命令）

在各 Worker 定向检查通过后，Wave 4 集成验收按顺序执行仓库根目录（`AGENTS.md` / `package.json`）与 CLI 真实命令，不造假通过：

1. **基线与固定资源门禁**：
   - `pnpm verify:source-assets`（含 `scripts/source-assets.mjs`）
   - 若修改 `packages/contracts` / `packages/core`，先执行 `pnpm --dir apps/tcode-cli/packages/contracts build` 与 `pnpm --dir apps/tcode-cli/packages/core build`
2. **静态类型、Lint 与架构门禁**：
   - `pnpm typecheck`
   - `pnpm exec tsc -b packages/desktop`（或相应 Desktop 完整 tsconfig 验证）
   - `pnpm --filter "./apps/tcode-cli/packages/**" --no-bail typecheck`
   - `pnpm --filter "./apps/tcode-cli/packages/**" --no-bail lint`
   - `pnpm lint`（涵盖 `oxlint` 与新增 `session-control-boundary.mjs`）
   - `pnpm fmt:check`（以及在 `apps/tcode-cli` 下用实际 Node 路径对改动文件运行 `oxfmt --check`）
   - `pnpm architecture:check --changed`
   - `pnpm verify:pre-push`
3. **关键守卫与定向回归测试**：
   - 守卫单测：定位并运行 `telemetryGuard.test.ts`、`officialMcpInert.test.ts`、`offPeakInert.test.ts`、`desktopSpellcheckPolicy.test.ts`、`update-feed.test.mjs`、`powershell-command.test.ts`、`nsis-install-section-patch.test.ts`、`agent-crash-diagnostic.node.test.ts`
   - CLI 核心单测：`dynamic-workflow-runtime` (`security.test.ts`)、`adapters` (`credential-security-linux-fallback.test.ts`、`provider-builtin-tool-compat`、`reasoning-history-normalization`)、`design-plugin` (`vitest run test`)、`usage.ts` 无过期单测
   - Hub & 分享联调：`pnpm --dir apps/tcode-hub test` 与分享管理 E2E
   - 12 个 Hub 离线插件（`video2code`、`excalidraw`、`zcode-mcp-app-dev`、九大 Craft）与 `node-repl-host 0.7.0` / `design-plugin 0.7.2` 生命周期与离线功能回归
4. **最终打包与零外联验证（必须按 `docs/egress-verification.md` 隔离运行）**：
   - `TCODE_ENV=production` 构建 Windows 安装包，验证 `app.asar` 与 `resources` 中实际含 `pkijs`、`@napi-rs/keyring` 单平台 `.node`、`pend`、`windows-runtime-host` 可执行文件及 `design-plugin`
   - 隔离 `TCODE_HOME` / `TCODE_SKIP_SYSTEM_INTEGRATION=1` / 本地 Hub `TCODE_BASE_URL` 下完成真实 PC 启动、关键交互、安装升级重启与零外联捕包/NetLog 验证，严实记录覆盖与未覆盖项
