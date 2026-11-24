# TCode 桌面 0.0.22 与 Hub 0.3.2 发版及 ZCode v3.18.2 上游同步验收报告

- **验收日期**：2026-11-24（含 Stage 1 初版验收 `2026-11-22`、Stage 2 全域深度补漏与二次交叉审计、`2026-11-24` Stage 3 重打包、E2E 与零外联复验，以及同日「保留代码、屏蔽日文 `ja-JP` 切换」收口后的全量重打包与 E2E 复验）
- **目标版本**：桌面端 `0.0.22`（`win-x64`）、Hub `0.3.2`（`linux/amd64`、`linux/arm64`）
- **上游同步基线**：`ZCode v3.17.2`（`a9fe401eede6e6e5e01be9048679c206fe6f02d9`）→ `v3.18.0`（`b95ebaff`）→ `v3.18.1`（`c5904686`）→ `v3.18.2`（`fec975905a2abd4c07e35c40d51fa097a2258ec9`）；本地基准 `main` @ `8bb539b8820c1ff1c5b9ba46ad904ad75e7ccdb9`（`0.0.21`）
- **基线与规划文档**：[upstream-sync-3.18.2.analysis.md](./upstream-sync-3.18.2.analysis.md)、[upstream-sync-3.18.2.plan.md](./upstream-sync-3.18.2.plan.md)、[upstream-sync-3.18.2.sources.json](./upstream-sync-3.18.2.sources.json)
- **客户端发行说明与规格**：[clientReleaseNotes.json](../packages/desktop/src/main/clientReleaseNotes.json)、[desktop-release.spec.md](../packages/desktop/desktop-release.spec.md)

## 1. 结论摘要

1. **Stage 2 深度补漏与二次交叉审计收口（0 P0 / 0 P1 / 0 P2）**：各模块作者完成 Stage 2 深度修复（涵盖全平台 `@napi-rs/keyring` 随包打包校验、通用 `<webview>` 分区锁与防跳出策略、启动网络策略先于灰度刷新、设置页网络/代理项实时同步、自定义 CA `NameConstraints` 通配符 SAN 防绕过、CLI `TransactionalMap` 事务一致性与冷恢复/子会话 `fileRewindPreview` 修正、Worktree 文件树 `cwd` 指向、`Web /share` `@source` 样式补全与已撤销上传 `410/3218` 校验、归档永久删除预检与降级、多语种 ICU 对齐及 `THIRD-PARTY-NOTICES.md` 重建），并由四路只读审计员二次交叉复核全部 0 新增问题通过。
2. **日文（`ja-JP`）切换屏蔽与最终生产重打包、`afterPack` 核验通过**：在不删除任何 `ja-JP` 词典、枚举、格式判断或覆盖率测试代码的前提下，已在配置 schema、持久化迁移、桌面启动/IPC、`0.0.22` 更新说明、用户手册、设置页及工作区底栏屏蔽日文切换并统一安全收敛至 `en-US`（同时修正底栏此前硬编码仅允许中英切换导致俄语/韩语无法从底栏切换的问题）。Desktop `0.0.22`（`win-x64`）与 Hub `0.3.2` 已于变更后完成最终重打包；`afterPack` 全项核验（`ok: true, failures: []`）、`node-repl-host/dist-types` 清理及 Hub `0.3.2`（单测 `473/473`、镜像打包、容器冒烟 `15/15`）全部通过。
3. **隔离环境真实客户端 E2E `35/35` + 历史 `ja-JP` 冷启动迁移实测通过**：使用 Playwright `_electron.launch` 驱动最终重打产物 `win-unpacked/TCode.exe`，对接本机重打 `apps/tcode-hub/dist/hub.mjs` 与回环模拟模型服务，全部 **`35/35`** 用例一次通过（含新增的设置页/底栏无 `日本語` 入口确认、底栏直切俄语/韩语/中文、IPC `setApplicationLocale("ja-JP")` 拦截及 `0.0.22` 更新说明检查），并另经独立脚本 `verify-ja-legacy-boot.mjs` 验证预置 `uiLocale: "ja-JP"` 历史配置文件启动后自动收敛为 `en-US` 且完整保留 `recentProjects`。
4. **Stage 3 四路零外联复验 `allPassed: true`（`15/15` 通过，继续有效）**：在 `stub`（8/8）、`dead`（4/4）与 `controls`（3/3，两项正向对照 `192.0.2.1:80` 连接采样与 `latest.yml` NetLog `~NOTFOUND` 均命中）全部运行中，所有 TCode 进程（主进程/渲染/工具/GPU/`crashpad-handler`）、`tcode-runtime-host.exe`、`git.exe` 与内置 `pwsh.exe` 均保持 `0` 违规非回环 TCP 外联、`0` 预期外代理请求与 `0` 预期外 DNS 解析，内置终端确认 `UC=Off|TELE=1`（`pwshEnvDisabled: true`），`HKCU\Software\Classes` 注册表快照前后一致。日文切换屏蔽改动仅涉及本地多语言 UI/配置/IPC 逻辑，未触及任何网络策略与外部连接路径，因而上述四路零外联复验结论持续有效。（另附 Stage 1 实证注记：Windows 系统在 `CryptnetUrlCache` 冷态首次拉起 `pwsh.exe` 时，OS `cryptnet.dll` 仍可能自行请求 `ctldl.windowsupdate.com:80` CTL 证书链缓存，属操作系统证书检查机制而非 TCode/Agent 自身网络行为。）

## 2. 构建环境、C++ 工具链与门禁测试结果

### 2.1 Windows `runtime-host` 原生编译工具链

`v3.18.2` 新增依赖编译 `scripts/windows-runtime-host/`（`tcode-runtime-host.exe` 与 `tcode-installer-process-helper.exe`），本轮离线工具链登记于 `.agent-runtime/toolchain/manifest.json`：

| 组件         | 版本 / 标识                                                     |            归档大小 | SHA-256                                                            |
| ------------ | --------------------------------------------------------------- | ------------------: | ------------------------------------------------------------------ |
| `cmake`      | `3.31.6`（`cmake-3.31.6-windows-x86_64.zip`）                   |  `46,473,549` bytes | `d163cd3ab4959b0a53fa8988f2ddbd2e6c501658201e6a154386bad9dbe4f836` |
| `ninja`      | `1.12.1`（`ninja-win.zip`）                                     |     `275,425` bytes | `f550fec705b6d6ff58f2db3c374c2277a37691678d6aba463adcbb129108467a` |
| `llvm-mingw` | `20241217`（`clang version 19.1.6` / `x86_64-w64-windows-gnu`） | `149,273,202` bytes | `f4f3ad8616c4183ce7b0d72df634400945b41ea9816145fc2430df6003455db7` |

构建与检查前均对会话 `PATH` 进行清洗：剔除 `.dotnet\tools`、`tcode-environment-checks`、`.work\`、`tcode-runtime-` 等无关或历史残留目录，并将上述 `cmake\bin`、`ninja`、`llvm-mingw\bin` 置于 `PATH` 最前。

### 2.2 根仓门禁与 Stage 2 / Stage 3 分包验证汇总

| 检查项 / 模块                       | 执行阶段与范围口径                                                                                                                 | 结果                                                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `node scripts/source-assets.mjs`    | 最终变更后全量校验                                                                                                                 | 通过（内置插件 109、沙箱源码 3、离线库与许可证 8、Computer Use 归档 4、Hub 离线插件输入 18、Hub 随包技能 2、随包 npm 1、远端 Node 声明 4） |
| `node scripts/licenses.mjs check`   | 最终变更后全量校验                                                                                                                 | 通过（`1960` 实装包、构建依赖复核 `9` 项、待补齐/核验 `18` 项，退码 `0`）                                                                  |
| `pnpm typecheck`                    | 最终变更后（根工作区 `tsc -b`，含 `@tcode/session-control` 与 7 份桌面 `tsconfig.*.json`）                                         | 通过（退出码 `0`）                                                                                                                         |
| `pnpm lint`                         | 最终变更后（`oxlint` + `session-control-boundary.mjs`）                                                                            | 通过（`0 errors`、`349 warnings` 均在既有非改动范围，隔离边界检查通过）                                                                    |
| `pnpm architecture:check --changed` | 最终变更后模块边界检查                                                                                                             | 通过（`violations: 0, baseline: 0, new: 0`）                                                                                               |
| `pnpm --dir apps/tcode-hub test`    | 日文屏蔽后重打包实测（Hub `0.3.2` 全量测试）                                                                                       | 通过（`tests 473`, `suites 93`, `pass 473`, `fail 0`, `skipped 0`, `33778.72ms`）                                                          |
| CLI 全量包测试（28 包 + 诊断工具）  | Stage 2 末次源码改动后实测（`fix-cli` 收口，CLI 未涉日文屏蔽改动）：`vitest` 37 文件 + `tsx --test` 84 文件 + `node --test` 2 文件 | 通过（**`123/123` 文件、`917/917` 用例**，0 失败 0 跳过）                                                                                  |
| Desktop 单元与脚本测试              | 日文屏蔽改动后重测 `packages/desktop/**/*.test.ts`（4 套件）；`.test.mjs` 与 NSIS 冒烟为 Stage 2 末次脚本改动后实测                | 通过（`.test.ts` **`163/163`**，含新增引导与 IPC 守卫 `2/2`；Stage 2 `.test.mjs` **`75/75`**，0 失败 0 跳过）                              |
| UI & Web 单元测试                   | 日文屏蔽改动后重测：`packages/ui`（`vitest` + `tsx` 测试）与 `packages/web`                                                        | 通过（UI **`440/440`**，Web **`4/4`**，`@tcode/web build` 通过）                                                                           |
| Services / Shared / Session-Control | 日文屏蔽改动后重测 `services` / `shared`；`session-control` 与 `scripts` 为 Stage 2 末次改动后实测                                 | 通过（`services` **`173/173`**、`shared` **`50/50`**；Stage 2 `session-control` **`103/103`**、`scripts` **`26/26`**）                     |

## 3. 最终生产交付产物与 `afterPack` 核验

### 3.1 Desktop `0.0.22`（`win-x64`）与更新源清单

使用 `TCODE_ENV=production`、`TCODE_SKIP_REMOTE_ASSETS=1` 执行 `pnpm bundle:desktop -- --os win --arch x64`，再经 `collect-release-assets.mjs` 收集至 `.agent-runtime/upstream-sync-3.18.2/release-collect/`：

| 产物文件                                                  | 大小（bytes） | SHA-256                                                            | 说明                                                                                                                    |
| --------------------------------------------------------- | ------------: | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `packages/desktop/dist/TCode-0.0.22-win-x64.exe`          | `201,678,194` | `658c4c6fdfdcf07448fe8dc98045ad2ed23153809d00bbfdad87c24a69783950` | 正式 NSIS 安装包；`SHA-512`: `eI/MIy/V/2+c03DL0fQEUT2n/R1tOYlqmWFDIDR1qgsktLtJ/k63zJvppBUG5KTNxVnCSatf4qtg1Lxrb6vwCg==` |
| `packages/desktop/dist/TCode-0.0.22-win-x64.exe.blockmap` |     `210,914` | `d04ac44ac65d3b250386dad5eab108e0b070d1003c7a1497abba2d1b23552c0b` | 增量更新块映射（`release-collect/` 同字节）                                                                             |
| `packages/desktop/dist/latest.yml`                        |       `5,439` | `aa06a9e08c371f76ceaf536a192dac7e21751e9f5b99b882f58bd0194a91c730` | `electron-builder` 原生输出清单                                                                                         |
| `release-collect/latest.yml` & `preview.yml`              |       `5,382` | `be2cfb658b62f35f2f0aed4bd669dfbf69b36b053016b4b7d20376d186ca57cb` | `collect-release-assets.mjs` 生成与校验后的发布清单                                                                     |

### 3.2 `win-unpacked` 目录 `afterPack` 核验

- **`resources/app.asar`**：`37,850` 项，`package.json` 版本 `"0.0.22"`，包含 `pkijs`（5 个文件）与 `pend`（4 个文件）；6 个 preload CJS 检查均通过。
- **`resources/app.asar.unpacked`**：`13` 个文件，仅包含 `win32-x64` `@napi-rs/keyring` `.node` 原生绑定及 `node-pty` / `pagent.exe`，无其他平台原生冗余。
- **`resources/tools/runtime-host/tcode-runtime-host.exe`**：`602,112` bytes，SHA-256 `225858104e80a8aeb3af1cb8188fb4cb7331f0059fd32591afd5ea4c63ee1b57`；直接运行 `--version` 退出码 `0`（输出 `tcode-runtime-host 1`）。
- **`resources/tools/runtime-host/tcode-installer-process-helper.exe`**：`599,040` bytes，SHA-256 `2d73857d6873adfb9794f63c3075758f7c16237474590c186a82f6b3661f62ac`；直接运行退出码 `0`。
- **`resources/glm/tcode.cjs`**：`18,992,121` bytes，SHA-256 `e32694c97811475e955122ab9f54997883de5d7fde0deec34786348c847b3725`（`matchesStaged: true`）；通过 `ELECTRON_RUN_AS_NODE=1` 由 `win-unpacked/TCode.exe` 独立启动 `--help` 退出码 `0`（输出 `tcode 0.16.9`）。
- **随包依赖与内置资源**：`resources/glm/node_modules/@napi-rs/keyring*`（`11` 文件，含 `keyring-win32-x64-msvc/keyring.win32-x64-msvc.node`）、`resources/glm/node_modules/koffi`（5 文件，含 `win32_x64/koffi.node`）、`resources/glm/node-runtime/npm`（`11.9.0`）、`design-plugin 0.7.2`（`384` 文件）、Gen UI 离线库（9 文件）、`resources/licenses`（3 文件）、`THIRD_PARTY_NOTICES`（`3,401,771` bytes）；`app-update.yml` 更新地址固定为 `http://192.168.9.164:51234/`；已清理构建重生的 `apps/tcode-cli/packages/node-repl-host/dist-types` 并核对 `.gitignore` 已忽略 `packages/desktop/build/generated`。

### 3.3 Hub `0.3.2` 服务端与容器镜像产物

通过 WSL2 Docker Engine（`--platform linux/amd64` 与默认 `linux/arm64`）在最终构建完成重打包及静态/运行时校验：

| 产物 / 检查                             | 大小 / 摘要                                                                              | 校验结论                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `apps/tcode-hub/dist/hub.mjs`           | `2,026,495` bytes (`b31cfae66cc73731928b467eef704b79f1e9a7343ebc3c60c7466849b9db4497`)   | `pnpm --dir apps/tcode-hub bundle` 产出（`web/assets/*.css` 已含 `.h-16` 与 `sm\:px-8`）          |
| `tcode-hub-0.3.2-linux-amd64.tar.gz`    | `139,136,625` bytes (`9f43acc61e7c312146a8f578438a406a0bba4aba37b103973b0c966f09d8e841`) | 静态自检通过（`amd64`, `e_machine 62` 与 `dist` 一致）                                            |
| `tcode-hub-0.3.2-linux-arm64.tar.gz`    | `138,894,373` bytes (`c3a1da28e8c61c6854f59e7e467b3307f94949ea5fad6d278aee3bca8b6c18db`) | 静态自检通过（`arm64`, `e_machine 183` 与 `dist` 一致）                                           |
| `pnpm --dir apps/tcode-hub smoke:image` | `linux/amd64` 临时容器运行时冒烟                                                         | 通过：15 项检查 + `healthy` + 重启持久化（skills=2、分享、用量/管理员校验）；临时镜像与容器已清理 |

## 4. 隔离环境真实客户端 E2E（`35/35` 通过）

- **结构化结果**：`.agent-runtime/upstream-sync-3.18.2/e2e/validation.json`（`2026-11-24T04:14:07.227Z`..`04:16:19.609Z`，`total=35`, `passed=35`, `failed=0`）；另附 `.agent-runtime/upstream-sync-3.18.2/e2e/verify-ja-legacy-boot.mjs` 独立验证历史 `uiLocale: "ja-JP"` 配置冷启动自动迁移至 `en-US` 并保留 `recentProjects`。
- **隔离条件**：独立 `TCODE_DESKTOP_APPLICATION_NAME=TCodeSync3182`、`TCODE_SKIP_SYSTEM_INTEGRATION=1`、全部用户/数据/配置/临时目录指向 `.agent-runtime/upstream-sync-3.18.2/isolated-env/<run>/`，`TCODE_BASE_URL` 经回环转发器指向本机临时启动的 `apps/tcode-hub/dist/hub.mjs`，并连接回环模拟模型服务与隔离 Git 测试仓库 `test-repo`。

| 验证域               | 实测内容与核心断言                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 状态 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 环境隔离             | `isolation_verified`：日志与数据均写入隔离目录，未触及真实用户配置                                                                                                                                                                                                                                                                                                                                                                                                                                 | PASS |
| 多语言屏蔽与切换     | `locale_default_zh_cn`（新装 `zh-CN`、`0.0.22` 更新说明含“韩语、俄语”且无“新增日语”）、`locale_switching_and_datetime`（设置页下拉无 `ja-JP`/`日本語`，仅 4 项开放语言 + `system`；`en-US`/`ru-RU`/`ko-KR`/`zh-CN` 切换与 `Intl.DateTimeFormat` 联动）、`locale_ipc_block_ja_jp`（IPC 请求 `ja-JP` 被拦截）、`sidebar_footer_locale_block_ja_and_switch`（底栏子菜单无 `日本語` 且可切 `ru-RU`/`ko-KR`/`zh-CN`）、`verify-ja-legacy-boot`（历史 `ja-JP` 配置收敛 `en-US` 并保留 `recentProjects`） | PASS |
| 设置、开关与红线     | `settings_narrow_no_overflow`（`720x720` 无横向溢出）、`settings_per_device_memory_switch`、`settings_plugin_auto_recommendation`（默认 `false`）、`enable_design_plugin`、`settings_html_click_opens_browser`、`stage2_settings_proxy_no_proxy_save_sync`（代理忽略项落盘同步与清空还原）、项目编辑、红线缺席确认                                                                                                                                                                                 | PASS |
| 对话与编辑器交互     | 逐词流式渐显、连续工具分组汇总（`consecutive_tool_grouping`）、排队消息编辑与已发消息编辑（`queue_message_edit` / `edit_sent_message`）、选中回复添加批注并引用发送、窄对话栏拖拽、图片附件预览（`image_attachment_preview`）、模型失效重选与关闭横幅不误弹、授权直接选择权限模式并记住完全访问（`permission_mode_switch_and_remember`）                                                                                                                                                           | PASS |
| Agent 运行与安全     | 子进程确认为随包 `win-unpacked/resources/glm/tcode.cjs`、Session 管理 Tool 实调（`session_control_tool_call`）、加载 `design` 技能（`design_skill_loaded`）、动态工作流沙箱逃逸拦截（`dynamic_workflow_sandbox_isolation`）、Bash 1 GiB 上限回归（核对 `tcode.cjs` 含 `1073741824` 且运行 `bash-output-limit.test.ts` `5 pass / 0 fail`）                                                                                                                                                          | PASS |
| Git Worktree         | `git_worktree_create_switch_manage` 与 `stage2_worktree_task_show_tree_cwd`：创建并绑定隔离 worktree、多任务切换、项目归属收敛、安全删除门禁，以及分组视图 Worktree 任务「显示文件树」精确打开 `task.cwd`                                                                                                                                                                                                                                                                                          | PASS |
| 内置浏览器与分区锁   | `stage2_webview_partition_lock`（`<webview>` 强制锁定 `persist:tcode-embedded-browser` 且拒绝 `persist:other` 逃逸）与 `builtin_browser_all_features_and_restart`（单击 HTML、键盘输入、热重载、点选写回且不切全屏、设备预设、PNG/PDF 导出、重启保留最近访问页）                                                                                                                                                                                                                                   | PASS |
| 文件/导航/归档与清理 | `files_images_nav_archive_delete`（中文/空格路径、图片菜单与刷新保留、前进后退导航、归档关页）与 `stage2_permanent_deletion_precheck_and_execute`（直连随包 `tcode.cjs app-server --stdio` 实测 `deletionPreview` -> `deletionExecute` -> `completed: true` / 幂等 `deleted` / 列表移除）                                                                                                                                                                                                          | PASS |
| 分享、Web 与 Hub     | `stage2_revoked_upload_410_and_web_share_header`（已撤销分享 `uploadArtifact` 返回 `410/3218`，恢复后 Web `/cn/share/:code` 顶栏 `65px/64px` & `32px` 内边距未塌陷）与 `share_ttl_pagination_revoke_restore_patch_jump_delete_admin`（TTL 4 档、22 条分页、PATCH、Web `/share/manage`、Hub `/admin` `publisherIp`、跳转与删除 `404`）                                                                                                                                                              | PASS |

**E2E 过程修复的真实缺陷**：Stage 1 实测期间定位并修复了 `services` 与 `cli` 的受管 Worktree 新建任务会话 ID 校验与归属路径收敛问题；Stage 2 修复并通过跨审计员复核后，Stage 3 全量重打通过；随后屏蔽日文切换并补修侧栏底栏俄语/韩语切换限制后，最终重打与 35 项 E2E（含历史 `ja-JP` 配置迁移实测）一次收口通过。

**关键实机截图（保存在产物目录与隔离截图目录）**：

- `.agent-runtime/upstream-sync-3.18.2/e2e/screenshots/e2e-01-locale-no-ja.png`（设置 → 常规 → 界面语言下拉框仅含系统默认与 4 种开放语言、已屏蔽 `日本語`）
- `C:\Users\WorkStation\.gemini\antigravity\brain\d40c34df-04d1-4a51-b7f8-6ba22035e9f3\e2e-02-worktrees.png`（Git Worktree 并行任务与管理对话框）
- `C:\Users\WorkStation\.gemini\antigravity\brain\d40c34df-04d1-4a51-b7f8-6ba22035e9f3\e2e-03-browser-design.png`（内置浏览器分栏设计态改写）
- `C:\Users\WorkStation\.gemini\antigravity\brain\d40c34df-04d1-4a51-b7f8-6ba22035e9f3\e2e-04-hub-admin-shares.png`（Hub `0.3.2` 管理后台分享列表与 `publisherIp`）

## 5. Stage 3 四路零外联复验

依据 [egress-verification.md](./egress-verification.md) 对 Stage 3 重打产物 `win-unpacked/TCode.exe` 同步开启四路观测，结构化报告位于 `.agent-runtime/upstream-sync-3.18.2/egress/egress-report.json`（`2026-11-24T03:18:09.071Z`，**`allPassed: true`**）：

1. `--host-resolver-rules` 解析拦截（`controls` 组放行 `192.0.2.1` 保留其余 `~NOTFOUND`）；
2. `netcap-proxy.mjs` 捕获代理；
3. `conn-sampler.ps1` `200ms` 轮询采样（精确路径匹配被测 `TCode.exe`、`--type=crashpad-handler`、终端与 `tcode-runtime-host.exe` 进程树）；
4. `--log-net-log`（`netlog-summary.mjs` 汇总）+ 回环 `hub-stub.mjs` + 只读注册表快照。

| 运行组                 | 覆盖场景与结果                                                                                                                                            | 观测指标                                                                                                                                                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stub`（Hub 桩可达）   | 8/8 步全部完成（首次弹窗、空闲 `60s`、常规联网开关默认关闭校验、遍历设置页、插件市场入口、模型发送与开关复原、检查更新、内置终端 `UC=Off\|TELE=1`、退出） | `passed: true`、`unexpectedTcpEgress: 0`、`unexpectedProxyHits: 0`、`unexpectedHosts: 0`、`registryUnchanged: true`；Hub 桩共 `20` 次预期内请求（`/api/v1/client/{configs,control/sync,scenes,usage}`、`/marketplace/marketplace.json`、`/api/v1/shares/capabilities`） |
| `dead`（Hub 不可达）   | 4/4 步全部完成（未监听回环端口、空闲 `25s`、插件市场与切换、内置终端探测 `UC=Off\|TELE=1`、退出）                                                         | `passed: true`、`unexpectedTcpEgress: 0`、`unexpectedProxyHits: 0`、`unexpectedHosts: 0`、`registryUnchanged: true`；NetLog 仅含回环连接、自动更新拦截与 Chromium 探测 `~NOTFOUND`                                                                                      |
| `controls`（正向对照） | 3/3 步全部完成（`passed: true`）                                                                                                                          | **`posCtrlHit192021: true`**（`TCode.exe --type=utility --utility-sub-type=node.mojom.NodeService` PID `54108` 连接 `192.0.2.1:80` `Established`）；**`hasLatestYmlNotFoundControl: true`**（自动更新请求命中 NetLog `http://~notfound`）                               |

> **OS 行为注记**：Stage 3 在本机已有 CTL 缓存下全部 3 组录得 `unexpectedTcpEgress: []`；在 Stage 1（`2026-11-22`）`CryptnetUrlCache` 冷态时，打开内置终端首次拉起 Windows PowerShell `7.6.9`（`pwsh.exe`）曾观测到操作系统 `cryptnet.dll` 自行通过 `:80`（忽略 `HTTP_PROXY`）获取 `http://ctldl.windowsupdate.com/msdownload/update/v3/static/trustedr/en/{authrootstl,disallowedcertstl,pinrulesstl}.cab`，已在各自环境中核实属 Windows 证书链检查行为，非 TCode/Agent 自身网络请求。

## 6. 未覆盖范围与限制

1. **Hub `linux/arm64` 实机运行**：仅通过容器构建与静态 ELF 检查，未在真实 arm64 硬件或仿真容器内启动运行。
2. **macOS / Linux 桌面安装包**：本轮仅构建并验收 Windows x64 桌面安装包，未在 macOS 或 Linux 打包和运行。
3. **NSIS 真实安装、旧版升级与卸载**：运行与零外联验证全部基于 `win-unpacked/TCode.exe`；尚未在 Windows 上走完覆盖 `0.0.21` 的真实安装、重启更新与卸载流程（已通过 Stage 2 `test-installer-nsh-smoke.mjs` 与 `test-installer-preserve-files.mjs` 独立检验脚本逻辑），且安装包未数字签名。
4. **Windows 资源管理器右键菜单写注册表**：依据隔离规则未点击设置页该开关；仅通过只读 `reg query` 核对测试前后 `HKCU\Software\Classes` 菜单键未变更。
5. **观测方式边界**：零外联未接入网卡级抓包，且连接采样采用 `200ms` 轮询间隔，短于单轮间隔的瞬时连接依赖代理、NetLog 与域名解析阻断互证。
6. **生产网关真实联调**：E2E 对话、设计稿检查与分享均使用本机 Hub 与回环模拟模型服务，未直连生产内网 Hub 与真实模型网关。
