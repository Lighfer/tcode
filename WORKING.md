# WORKING.md：任务交接（换机继续）

状态时间：2026-09-30。本文件供在另一台电脑上继续本任务时使用。事实以仓库当前提交与文件为准；开工前先读 `AGENTS.md`，再运行 `node scripts/check-workspace-freshness.mjs --no-fetch`。任务全部结束后，是否保留本文件由用户决定。

## 1. 项目背景（已交付，提交 `43529f5`）

- 上游是 ZCode，仓库已全部改名为 **TCode**。旧品牌名不得回流，只保留 ZCode 作为来源署名。
- 面向内网：运行时零外联（见 `AGENTS.md` 的外联红线与 `docs/egress-verification.md`），遥测固定关闭。
- **TCode Hub**（`apps/tcode-hub`）：Hono + `node:sqlite`，单进程，Docker 运行，默认地址 `http://192.168.9.164:51234`。提供客户端配置、场景模板、更新源、插件市场、会话分享、内置模型目录；不提供遥测、统计、审计接口。规格见 `apps/tcode-hub/hub.spec.md`。
- 已有文档：`docs/deployment.md`、`docs/user-guide.md`、`docs/development.md`、`docs/egress-verification.md`、`apps/tcode-hub/README.md`、`README.md` / `README.en.md`。
- 用户服务器上 Hub 容器曾因宿主 runc 过旧起不来，用户升级 runc 后已恢复。arm64 镜像只有用户的口头确认，没有在 arm64 环境由我运行过。

## 2. 本轮任务目标（用户已确认）

在 Windows Sandbox 全新安装后发现界面默认是英文，且欢迎页不能配置自定义接口。据此确认三项范围：

| 编号 | 目标                                                                                                                                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | Hub 可视化管理页：令牌为环境变量 `HUB_ADMIN_TOKEN`（至少 16 个字符），未设置时 `/admin` 与 `/admin/api/*` 返回 404；客户端接口、更新源、分享落地页仍无需登录。可查看并管理概览、场景、插件、配置覆盖、模型目录、分享、更新文件                                |
| B    | 客户端默认语言改为中文（全新安装、没有已保存偏好时）                                                                                                                                                                                                          |
| C    | 首次运行引导：欢迎页增加「自定义（OpenAI 兼容）」；Hub 增加「推荐模型配置」，由管理页维护。客户端仅在本机没有任何供应商、Hub 可达且已登记推荐配置时自动创建供应商并测通；3 秒超时或任何失败回到手动表单并给出原因。用户选择 `allow_key`（Hub 可明文下发 Key） |

用户偏好：回答用中文、要简短、进度要定期简报（改了哪些文件、哪些没验证、剩余工作量）；每次收尾都要用 AskQuestion 征求审核意见，直到用户明确通过；用户明确要求「你要自己操作浏览器和 TCode 进行全面测试」。

## 3. 当前进度

| 里程碑 | 内容                                                                                                                                                                                                   | 状态                                    |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| M1     | 默认中文（`packages/ui/src/i18n/initialLocalePreference.ts`、`locale-default.spec.md`）；欢迎页「自定义（OpenAI 兼容）」（`packages/ui/src/login/loginCustomProvider.ts` 等）                          | 已实现，仅单元验证，**未在打包版验证**  |
| M2     | Hub 管理页：后端 `apps/tcode-hub/src/admin/*`，前端 `apps/tcode-hub/admin-web`（Vite + React）                                                                                                         | 已实现并验证；审核时用户的后续意见见 §9 |
| M3a    | Hub 推荐模型配置：迁移 #4、存储、`GET /api/v1/client/provider-presets`、管理接口、管理页「推荐模型」                                                                                                   | 已实现并验证                            |
| M3b    | 客户端自动获取：`packages/services/src/model-provider/hubProviderPresets.ts`、`packages/ui/src/login/{loginHubPresets,useLoginHubPresets}.ts`、`LoginHubPresetsStatus.tsx`，拆分 `LoginApiKeyForm.tsx` | 已实现并单元验证；用户已审核通过（M3）  |
| M4     | 文档、全量回归、重新打包、我亲自做 E2E、最终报告                                                                                                                                                       | **未开始**                              |

### 已验证的证据（2026-09-30，提交前）

- `pnpm typecheck`：exit 0。
- `pnpm lint`：0 错误、62 警告（均为仓库既有，没有一条来自本轮改动）。
- `pnpm architecture:check --changed`：0 违规。
- 全量回归（`docs/development.md` 4.3 的脚本）：706 通过 / 0 失败（mjs 34；分块 284 + 261 + 18；UI 109）。Hub 单独 337/337。
- 新增测试：services 取数 24、UI 自动配置流程 11、Hub 与客户端契约 3、自定义接口 13。
- `oxfmt --check`：本轮新增文件与 Hub 源码子目录通过。`zh-CN.ts`、`providerFacadeServices.ts`、`test-ids.ts` 自带上游遗留的格式偏差，只保证新增行合规，没有整体格式化。
- knip：新增部分只剩测试文件（测试不是 knip 入口，与其他测试一致）和测试专用导出 `fetchHubProviderPresets`；全仓 knip 仍非零，是既有基线。

### 尚未验证

- 打包版上的界面行为：默认中文、自定义接口、自动获取、进度与提示的排版、`LoginApiKeyForm` 拆分后的等价性（没有渲染测试，只做了类型检查）。
- 干净配置下 `providerSettingsService.getView().providers` 是否为空。若内置配置带有可见供应商，自动流程永远不会触发，必须实测。
- Docker 镜像内的管理页与推荐模型冒烟（`smokeChecks` 尚未覆盖）；管理页在真实浏览器里的全路径。
- M3 的测试先于实现编写，但没有逐个观察到先红后绿，不能算严格的测试先行。
- 第三方声明清单的新鲜度：`node scripts/licenses.mjs check` 与 `check --strict` 本轮都没有运行，已知清单过期（见 M4b）。

## 4. 剩余工作（M4，按顺序）

### M4a 文档（先改文档与规格，再核对实现一致）

- `docs/deployment.md`：先决条件加 `docker version` 中 runc 不低于 1.1，并写「OCI runtime create failed … permission denied」的排查；管理页启用方式（`HUB_ADMIN_TOKEN`、`HUB_ADMIN_WEB_DIR`、`HUB_ADMIN_MAX_UPLOAD_MB`，默认 2048）；安全提示（令牌在环境变量中、会话在内存中重启即失效、写请求需要 `x-hub-admin: 1`、走 http 时令牌明文传输、不支持反向代理子路径）；推荐模型配置与明文 Key 风险；`bundle` 现在包含 `build:admin`。
- `docs/user-guide.md`：首次运行流程、默认中文、「自定义（OpenAI 兼容）」、Hub 推荐配置自动配置与各种回退原因。
- `docs/development.md`：oxfmt 不要对整个 `apps/tcode-hub` 做 `--check`（会扫到被忽略的 `dist/`），改查源码子目录；含中文的 Markdown 表格要跑两遍 `oxfmt` 才收敛；管理页构建守卫规则（见 §5）；把 §9 的验证状态、回归用例总数（706）和新增测试文件同步更新。`docs/development.md:346` 已去掉内网模型地址。
- `docs/egress-verification.md`：首次运行新增的请求 `GET {Hub}/api/v1/client/provider-presets`，仅发往 Hub 端点的 GET 请求；复验时核对请求头与请求体是否不含用户数据。
- `apps/tcode-hub/README.md`：管理页、推荐模型、环境变量。`hub.spec.md`：补 `dist/admin` 目录布局说明；视需要扩展 `apps/tcode-hub/scripts/image-package/smokeChecks.mjs` 覆盖管理页与推荐模型。
- `README.md` / `README.en.md`：若功能列表受影响则同步。
- `AGENTS.md`：Hub 描述里「无登录鉴权」改为「客户端接口与更新源无需登录，管理页由 `HUB_ADMIN_TOKEN` 保护」；「不提供遥测、统计、审计接口」保持不变。

### M4b 回归（报告真实结果，不把既有失败写成通过）

- `pnpm typecheck`、`pnpm lint`、`pnpm architecture:check --changed`、`pnpm knip`（按 Hub 与本轮文件过滤）、全量回归、Hub 测试。
- **第三方声明清单已过期**（2026-09-30 只读检查）：`third-party/inventory.json` 记录的输入哈希有 3 个与当前文件不一致，分别是 `package.json`、`pnpm-lock.yaml`（提交 `43529f5` 时一致，由 M2 / M3 的改动造成）和 `apps/tcode-hub/package.json`（`43529f5` 时就已不一致）。预计 `node scripts/licenses.mjs check` 会失败（按 `readVerifiedNotices` 的代码推断，没有实际运行）；`readVerifiedNotices` 只被 `scripts/licenses.mjs` 与 `apps/tcode-cli/packages/cli/scripts/upload-sea-smb.mjs` 调用，桌面打包与 Hub 镜像不经过它，所以不会拦住打包。处理：先运行 `check` 确认，再用 `node scripts/licenses.mjs notices` 重新生成 `THIRD-PARTY-NOTICES.md` 与 `third-party/inventory.json`，并核对差异。该声明文件已含 `yaml@2.9.0`、`react@19.2.7`、`lucide-react@1.17.0`，内容预计基本不变（推断）。2026-09-29 本机上这条命令以退出码 1 失败过多次（当时借助临时 pnpm 包装器，约 1 分钟），日志已清理，原因未知；重跑时先把输出写入日志再看。`licenses.mjs` 的提示要求发布前再运行 `check --strict`，结果未知。
- 既有基线：`pnpm fmt:check` 46 个文件不通过（上游遗留）；`apps/tcode-cli` lint 86 个错误 / 51 个警告；桌面端 `tsconfig.main.json` 83 个类型错误；`packages/desktop/src/main/index.ts` 有未使用导入警告。
- 复核 `pnpm add` 在 hoisted linker 下曾出现的「-227」副作用：在干净的 `pnpm install --frozen-lockfile` 之后重跑全量回归即可确认。

### M4c 重新打包

- Windows x64 安装包（客户端代码已变，必须重打）：`TCODE_ENV=production`、`TCODE_SKIP_REMOTE_ASSETS=1`、`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`，再执行 `pnpm bundle:desktop -- --os win --arch x64`，约 10 分钟。必须设置 `TCODE_ENV=production`，否则得到不会自动更新的 `TCode Preview`。
- Hub 镜像包（管理页与推荐模型已变，必须重打）：`pnpm --dir apps/tcode-hub package:image`，生成 `linux/arm64` 与 `linux/amd64`；Windows 没有原生 docker 时走 WSL。amd64 用 `smoke:image` 做冷启动冒烟；arm64 只做静态自检，汇报时如实说明没有在 arm64 上运行过。
- 版本号若要变，同步修改仓库根与 `packages/desktop` 的 `package.json`。

### M4d 亲自操作（用户明确要求，不能只靠单元测试）

打包版桌面应用，使用隔离的数据目录（变量见 `docs/egress-verification.md` 的环境变量表）和英文环境的干净配置：

1. 全新配置且 Hub 不可达：先短暂显示读取进度，再进入手动表单，顶部有警告和原因；界面默认中文；切到英文后文案齐全。
2. 「自定义（OpenAI 兼容）」：填接口地址与模型，获取模型列表，继续，进入工作区并发一条消息得到回复。
3. 起一个本地临时 Hub（`dist/hub.mjs`，设置 `HUB_ADMIN_TOKEN`），在浏览器管理页登记一条指向内网测试模型的推荐配置；用 `TCODE_BASE_URL=http://127.0.0.1:<端口>` 启动全新配置的客户端，确认自动创建、测通并进入工作区，默认模型正确，能对话。
4. 推荐配置里模型 ID 写错：确认回滚，设置里没有残留供应商，手动表单带原因。
5. Hub 返回空列表或 404：无提示，直接显示手动表单。
6. 本机已有供应商时重启：不向 Hub 请求推荐配置。
7. 记录干净配置下 `providers` 是否为空（决定自动流程能否触发）。
8. 浏览器操作管理页全路径：登录、概览、推荐模型增删改（Key 保留 / 清除 / 新设，页面与接口响应里都不出现明文 Key）、场景、插件上传、配置覆盖、模型目录、分享、更新文件上传、移动端视口、中英切换、未登录与 CSRF 的拒绝行为。
9. 按 `docs/egress-verification.md` 复验零外联，新增的推荐配置请求只允许发往 Hub。

### M4e 收尾

最终报告：变更概述、需求对照表（A / B / C 逐项）、未验证项与风险；然后用 AskQuestion 征求审核，逐条评估用户意见后再执行，直到用户明确通过。没有新鲜验证证据不得写「完成」「已修复」「通过」。

## 5. 关键设计决策（不要推翻，除非与用户对齐）

- **管理页安全**：令牌用 SHA-256 加 `timingSafeEqual` 比较；会话在内存中；写请求要求请求头 `x-hub-admin: 1`；cookie 为 `hub_admin_session`；CSP 为 `default-src 'self'`。
- **管理页构建守卫**（`apps/tcode-hub/scripts/build-admin.mjs`）：产物 JS 中出现除 `http://www.w3.org/`、`https://react.dev/errors/` 之外的地址，或有内联脚本样式，构建即失败。
- **推荐配置语义**：协议只有 `openai-chat-completions`、`openai-responses`、`anthropic-messages`；名称不区分 ASCII 大小写且唯一；更新时 `apiKey` 缺省表示保留、`null` 表示清除、字符串表示设置；管理接口只返回 `hasApiKey` 与脱敏提示，客户端接口返回明文 Key 且 `Cache-Control: no-store`；按创建顺序排列，第一项是首选（被探测、其默认模型是默认偏好）。
- **客户端流程**（规格：`packages/ui/src/login/loginHubPresets.spec.md`）：仅当本机没有供应商（排除遗留的官方账号供应商）才请求 Hub；3 秒超时（含读取响应体）、不跟随重定向、响应严格校验且任一项不合法就整体作废；默认模型先添加；只探测第一项；任何一步失败就删除本轮创建的全部供应商（尽力而为，删除失败只记日志）并回到手动表单；每次挂载只运行一次；日志不含 Key。
- **改动纪律**：先改 spec 再实现，先写测试；文件不超过 400 行；注释、日志、提示用中文，不写评审编号；前端中英文案同步；UI 通过 `packages/ui/src/hooks/` 访问服务。

## 6. 风险与披露

- 明文 Key（用户选择 `allow_key`）：Hub 无鉴权，局域网内能抢答 Hub 地址的人可以让新装客户端把提示词发往他指定的模型接口。更新源本来就同样信任 Hub，但这里多了一条数据流出路径，管理页已有警告。
- `redirect: "error"`：Hub 前面挂了会重定向的反向代理时会回退到手动表单，提示语是「无法连接 Hub」，比实际原因笼统。
- 回滚尽力而为：删不掉的供应商会残留。
- 每次打开欢迎页都会短暂显示一次「读取中」；本机已有供应商时只做本地检查，不请求 Hub。
- 服务端错误详情在英文管理页里仍是中文（用户选择不处理）；Hub 重启后管理会话失效。
- 历史遗留：曾在一条 WSL 命令里误带 `rm -rf`（目标目录不存在，未造成删除）；曾因新鲜度脚本触发过一次 `git fetch`（之后一律加 `--no-fetch`）；本仓库历史里更早的提交（如 `f05b00c`、`7025e26`）作者仍是旧品牌名，没有改写历史；本机 git 配置的 `user.name` 是 `HJK`，提交必须用 `-c` 覆盖为 `Huang <h@xnozo.com>`，不得修改 git 配置。
- 仍存的旧文案（未处理）：`conversationShare.import.notFound`、`settings.mcp.failure.not_authenticated`、`settings.usage.entitlementLoginRequired`。

## 7. 环境与命令速查

- 工具链：Node 以 `mise.toml` 为准（24.14.0；上一台机器是 v24.21.0，本轮验证都在其上完成），pnpm 10.33.2，使用 hoisted linker。
- 检查：`pnpm typecheck`；`pnpm lint`；`pnpm architecture:check --changed`；`pnpm knip`；Hub 类型检查在仓库根执行 `pnpm exec tsc -b apps/tcode-hub apps/tcode-hub/admin-web`。
- Hub 测试：`pnpm --dir apps/tcode-hub test`（当前 337 个）。单个文件：在仓库根执行 `pnpm --dir apps/tcode-hub exec node --import tsx --test test/<文件>.test.ts`。其他包：`pnpm exec tsx --test <文件>`；UI 测试要加 `--tsconfig packages/ui/tsconfig.json`。
- Hub 构建：`pnpm --dir apps/tcode-hub build` 与 `build:admin`；`bundle` 两者都包含。
- 格式：`pnpm exec oxfmt <文件>`；检查 Hub 时只查 `admin-web scripts src test package.json hub.spec.md`。
- PowerShell 注意：日志用 `| Out-File -Encoding utf8`；控制台里的中文乱码只是显示问题，统计结果用正则匹配 `tests \d+|pass \d+|fail \d+`。
- 测试运行会在 `%TEMP%` 留下 `tcode-*` 目录，刚跑完时可能被进程短暂占用；清理前先取得用户授权，并确认没有残留的 TCode 进程。

## 8. 协作规则摘要

- 不执行 `rm` / `rm -rf`；确需清理自己生成的产物，先说明范围并获得用户同意。
- 未经用户明确要求，不改变 Git 状态。提交署名只用 `Huang <h@xnozo.com>`，不加 `Co-authored-by: Cursor` 或 `Made-with: Cursor`。
- 不使用 Task / 子代理工具。不主动生成 `.md`（本文件是用户明确要求的）。
- 用户指出的不合理之处要直接反驳并给出理由，不要附和；区分事实、推断和猜测。
- 涉及外联的改动按 `docs/egress-verification.md` 验证，报告写明覆盖场景、允许清单里出现的地址和没有覆盖的部分。

## 9. 需要向用户确认或索取

- 内网多模态测试模型的接口地址与模型名（M4d 用；不要写入仓库，测试夹具已改用文档保留网段的占位地址）。
- M2 审核时用户勾选了 `mobile_footer`（移动端页脚相关后续项）。当时的具体要求和处理结果没有留下记录；管理页目前有 720px 以下侧栏底部（主题、语言、退出）单独成行的样式（`admin-web/src/styles/layout.css`）。先向用户确认意图，并在 M4d 的移动端视口检查中核对。
- 本次提交只在本机，没有推送；换机前需要用户自行推送或复制整个目录（含 `.git`）。
