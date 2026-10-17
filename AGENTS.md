## 核心原则

- 新增或修改行为前，先更新对应 spec；目录不存在时按需创建。先明确产品规则、状态所有者、接口和验收场景，再实现代码。
- 以当前检出的源码、`package.json` 和架构策略为准。说明中只保留当前仓库提供的功能、命令和文件；删除功能时同步清理指令和技能中的引用。
- 定位问题时，未明确要求修改代码就先调查原因。结合源码、日志和运行时证据，区分已确认原因与待验证假设。
- 保留与任务无关的本地改动，不自行恢复已移除的模块或内部依赖。

## 命令与仓库结构

开工前运行 `node scripts/check-workspace-freshness.mjs` 检查基线；它默认先 `git fetch origin`，`origin` 不可达时加 `--no-fetch`。Node 版本以 `mise.toml` 为准。

以下命令从仓库根目录执行：

| 用途             | 命令                                      |
| ---------------- | ----------------------------------------- |
| 类型检查         | `pnpm typecheck`                          |
| Lint             | `pnpm lint` / `pnpm lint:fix`             |
| 格式检查         | `pnpm fmt:check`                          |
| 桌面开发         | `pnpm dev:desktop`                        |
| Web 开发         | `pnpm dev:web`                            |
| 提交前检查       | `pnpm verify:pre-push`（Lint 与架构检查） |
| 架构检查         | `pnpm architecture:check --changed`       |
| 模块阅读包       | `pnpm architecture:context <module-id>`   |
| 未使用依赖与导出 | `pnpm knip`                               |
| 导出引用查询     | `pnpm dep:refs --list-exports <file>`     |
| Hub 测试         | `pnpm --dir apps/tcode-hub test`          |
| Hub 镜像包       | `pnpm --dir apps/tcode-hub package:image` |
| Hub 运行时冒烟   | `pnpm --dir apps/tcode-hub smoke:image`   |

测试入口以目标包当前的 `package.json` 和实际测试文件为准，不假定存在统一的单测或 E2E 命令；全量回归的枚举方式见 `docs/development.md`。

- `packages/desktop`：Electron main、host、renderer。
- `packages/web`、`packages/server`：Web 客户端与服务端。
- `packages/ui`：共享 React 组件、hooks 与 Zustand store。
- `packages/services`：业务服务；`packages/rpc`：RPC 框架。
- `packages/shared`：共享协议与类型；`packages/client`：Agent 客户端 SDK。
- `apps/tcode-cli`：Agent CLI 与运行时。
- `apps/tcode-hub`：内网 Hub（Hono + `node:sqlite`），规格见 `apps/tcode-hub/hub.spec.md`。
- `docs/`：使用、部署、开发手册与零外联验证方法；命令、流程或部署结构变化时同步更新。
- `CONTEXT.md`：插件商店领域词汇；修改相关 UI 前阅读。
- `DESIGN.md`：UI 设计规范；修改 UI 前阅读。

## 外联红线

TCode 面向内网，运行时不得主动访问互联网。

- 运行时只允许访问：回环地址、内网 Hub（`resolveRuntimeTCodeEndpointOrigin`，默认 `http://192.168.9.164:51234`，环境变量 `TCODE_BASE_URL` 优先），以及用户在设置里自行配置或开启的模型供应商、MCP、插件市场、联网工具（WebFetch / WebSearch，默认关闭）和 HTTP 代理。
- `packages/shared/src/env.ts` 的 `TCODE_TELEMETRY_ENABLED` 固定为 `false`，环境变量无法打开。不得向互联网新增审计、统计、崩溃或使用数据上报通道；内网 Hub 自动接收最小模型用量（模型、次数、Token、耗时和结果），不收集对话、文件路径或密钥，见 `apps/tcode-hub/hub.spec.md`。`telemetryGuard.test.ts` 必须保持通过。
- 新增互联网联网能力默认关闭，并在设置里提供显式开关（参照 WebFetch / WebSearch），开关关闭时不得发出请求。内网 Hub 最小用量上报自动启用，不增加显式配置。
- Chromium / Electron 自带的联网（拼写词典下载、组件更新等）同样算外联，参照 `desktopSpellcheckPolicy.ts`；升级 Electron 后重新验证。
- 智谱 / Z.ai 账号、OAuth、套餐、官方 MCP 保留惰性守卫；闲时任务已移除，仅保留历史读取兼容与防接线守卫（`officialMcpInert`、`offPeakInert` 等测试），不要恢复。

## Hub 优先

- 原本依赖云端的服务端能力（客户端配置、场景模板、更新源、插件市场、会话分享、技能市场）统一由 `apps/tcode-hub` 提供，不在客户端里另起服务端。
- Hub 是单进程内网服务，客户端接口与更新源无需登录，管理页由 `HUB_ADMIN_TOKEN` 保护；提供内网模型使用统计，不提供外部遥测和访问审计接口。行为与接口先改 `hub.spec.md` 再实现，客户端与 Hub 的契约用客户端契约测试固定；任务要求的新增测试放在 `.codex-runtime`。
- 客户端优先只改端点指向，保留上游原有调用路径，便于同步上游。

## 离线发版

- 仓库没有 CI。桌面安装包在各目标系统的机器上离线构建，必须设置 `TCODE_ENV=production`，否则得到不会自动更新的 `TCode Preview`。
- 自动更新源固定为 Hub（`packages/desktop/scripts/update-feed.mjs`）。上传顺序：安装包与 `.blockmap` 在前，`latest*.yml` / `preview*.yml` 在后；Hub 不实现 Range。
- 服务端镜像包用 `package:image` 生成，支持 `linux/arm64` 与 `linux/amd64`；Windows 没有原生 docker 时走 WSL。arm64 包没有在 arm64 环境运行过，汇报时如实说明。
- 版本号同步修改仓库根与 `packages/desktop` 的 `package.json`。操作细节见 `docs/development.md` 与 `docs/deployment.md`。

## 零外联验证

- 改动网络相关代码、合并上游或发版前，按 `docs/egress-verification.md` 对打包产物验证；解析拦截、捕获代理、连接采样、NetLog 互相补位。
- 报告写明覆盖的场景、允许清单里出现的地址和没有覆盖的部分（例如没有网卡级抓包）。不能把「没发现」写成「不存在」。

## 上游同步

- 上游是 ZCode，只保留 ZCode 作为来源署名，旧品牌名不得回流。
- 品牌改名已改动数千个路径，不整仓合并，按提交移植；流程与扫描命令见 `docs/development.md` 第 7 节。
- 每次同步后复查：守卫测试、`TCODE_TELEMETRY_ENABLED`、新增外联域名、界面中英文文案、零外联验证。

## 协作规则

- 不执行 `rm` / `rm -rf` 一类递归删除命令；确需清理自己生成的产物，先向用户说明范围并获得同意。
- 未经用户明确要求，不改变 Git 状态（`add`、`commit`、`push`、`reset`、`checkout`、`config` 等）。
- 阶段性里程碑要简报：变更文件清单、未验证项与风险、剩余工作量。
- 没有新鲜的验证证据，不声称「完成」「已修复」「通过」。
- 结束前向用户征求审核意见，逐条评估合理性后再执行，直到用户明确通过。
- 注释、日志、提示用中文并保持客观，不写评审编号或需求编号；提交署名只用 `Huang <h@xnozo.com>`，不加 `Co-authored-by: Cursor`。

## 实现与验证

- 代码改动使用 `.agents/skills/architecture-governance/SKILL.md`，先运行架构检查，再读取目标模块的受控上下文。
- 避免重复状态和多条写入路径。明确唯一所有者、接口、依赖方向、事件顺序与幂等边界，不能用超时掩盖同步问题。
- 有行为改动时先补充对应测试；交互改动需要 E2E 场景。检查测试与实现是否一致，并实际执行可用的验证。未执行或环境受限时如实说明。
- 修复 bug 时用中文注释说明原因和修复依据。发现设计缺陷时先与用户对齐，不不断增加兜底分支。
- 涉及状态、时序、远端或异步同步的方案，用图展示所有者及事件顺序。
- 必须执行 `pnpm typecheck` 和 `pnpm lint`，报告真实结果，不将已有失败写成通过。
- 使用异步文件和网络 IO；跨包导入使用公开入口，遵守现有路径别名。
- 禁止 UI 直接调用 Repo、Service 引用 Runtime 具体实现、跨域导入实现细节及循环依赖。

## UI 与平台边界

- 遵守 `DESIGN.md`，复用已有组件，兼顾桌面与手机 Web 的布局、交互、主题和国际化。
- 组件通过 `packages/ui/src/hooks/` 访问服务；平台操作通过 `IPlatformService`（`packages/shared/src/platform.ts`），不直接调用 `window.tcode`。
- 通过依赖注入处理 Desktop、Web、本地和远程环境的差异，并兼顾 Windows、macOS 和 Linux。
- Zustand 状态位于 `packages/ui/src/store/`。广播同步的主题、语言等字段需要防止回环；UI 局部状态不应被误当作服务端事实。
- hooks 中含 JSX 的文件使用 `.tsx`。

## 进程、协议与远程控制

- Desktop app 通过 stdio 与 Agent 通信。协议改动同步更新 `packages/shared/src/tcode-protocol/index.ts`，提供严格类型与运行时校验。
- Main 负责窗口、原生操作、进程调度和消息转发，不承载 task/session 业务状态。
- 每个窗口使用一个 window-scoped Local Host；本地 workspace 共享该 Host。远程 workspace 由窗口内的连接注册表管理，不另建 Desktop Remote Host。
- 手机远控连接桌面已有 Host attachment，复用会话运行时；不为手机另起 Agent、Local Host 或远程会话。
- Desktop 的 `desktop-continuous` 实时链路与手机的 `web-remote-replayable` 恢复链路必须明确区分。修改 stream、snapshot、queue 或重连时，同时验证两种语义。
- 外部 relay 与 Main 只做鉴权、配对、心跳、转发及 attachment 调度，不保存任务队列、快照等业务状态。
- 已接受的 busy/running 输入由 CLI/runtime `CommandInbox` 串行 admission；Renderer 只保留未提交草稿与 pending optimistic overlay，Host owner/lease 负责路由。
- 保留 owner/lease、跨 Host 路由和 stale run 防护，不能仅根据单一路径删除边界判断。

## Workspace Identity

- `workspaceIdentity` 用于身份隔离，`workspacePath` 用于文件操作、命令 cwd、Git 和路径展示。
- 身份 key 统一为 `workspaceIdentity?.trim() || workspacePath`，适用于去重、绑定、缓存、队列、持久化和请求关联。
- 远程链路贯穿传递 `workspaceIdentity` 与 `remoteSessionId`，不得仅按路径匹配。
- 新接口保留本地路径 fallback；远程 identity 复用现有构造和解析工具，不在业务代码中手写格式。

## 日志

- UI 使用 `packages/ui/src/logger.ts`，不直接使用 `console.log` 或 `window.tcode?.log`。
- Agent/session/runtime 相关服务日志使用 `createServiceLogger(scope)`（`packages/services/src/logger/serviceLogger.ts`）。
- `debug` 用于协议原始数据、流式 chunk 和逐条工具更新等高频诊断，生产环境不落盘。
- `info` 用于进程和会话生命周期、权限结果、一次性初始化等生产可用事件。
- `warn` 用于可恢复异常；`error` 用于崩溃、握手失败、鉴权丢失等不可恢复错误。
- 不在日志、示例或提交中写入凭据、真实用户数据和内部服务地址；项目所有者指定的 Hub 默认地址除外。
