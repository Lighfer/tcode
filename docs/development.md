# TCode 开发、测试与打包手册

面向开发者与打包维护者，目标是换一台机器也能照着做完「装依赖 → 开发 → 测试 → 打包 → 发布」。
使用者手册见 [user-guide.md](./user-guide.md)，服务器部署与发布见 [deployment.md](./deployment.md)，
零外联验证方法见 [egress-verification.md](./egress-verification.md)。

规则的权威来源是仓库根的 `AGENTS.md` 与各 `*.spec.md`；本手册只汇总操作步骤，与它们冲突时以它们为准。

## 1. 环境

### 1.1 工具链

| 工具   | 版本                                                                                           | 来源                                                                 |
| ------ | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Node   | 24.14.0（`engines` 要求 ≥ 24；本机 24.21.0 实测可用）                                          | `mise.toml`、`.nvmrc`                                                |
| pnpm   | 10.33.2；全局 pnpm 版本不同时按 `packageManager` 自动切换                                      | 根 `package.json`（本机全局 12.3.4，进入仓库后实测自动切到 10.33.2） |
| Git    | 任意较新版本                                                                                   | -                                                                    |
| Docker | 只有打 Hub 镜像包时需要：Docker Engine / Docker Desktop，或 Windows 上 WSL2 里的 Docker Engine | 见第 6 节                                                            |

`mise` 可选：`mise install` 一次装好固定版本的 Node 与 pnpm，并设置 `ELECTRON_MIRROR`。

### 1.2 网络要求

开发机与打包机需要联网；TCode 与 Hub 运行时不需要。

| 阶段                     | 需要访问                                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`           | npm 仓库 `https://registry.npmjs.org`（`.npmrc`）；Electron 二进制镜像 `https://npmmirror.com/mirrors/electron/`（`mise.toml` 的 `ELECTRON_MIRROR`） |
| `pnpm bundle:desktop`    | electron-builder 辅助二进制镜像（默认 `registry.npmmirror.com`，见 `packages/desktop/scripts/bundle.mjs`）                                           |
| `prepare:remote-assets`  | `cdn.npmmirror.com` 与本机 `xz`；用 `TCODE_SKIP_REMOTE_ASSETS=1` 跳过，安装包内容不受影响                                                            |
| `pnpm ... package:image` | Docker Hub（拉取基础镜像 `node:24-alpine`）                                                                                                          |

不用 `mise` 时，`pnpm install` 之前自行设置环境变量，否则 Electron 二进制会去默认源下载：

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
```

完全断网的打包机需要预先准备上述缓存，这一点没有实测。

已有匹配目标平台的 Electron 分发目录时，可给 `pnpm bundle:desktop -- --os win --arch x64` 追加 `--electron-dist <目录>`，直接复用本机分发目录，不再下载 Electron。该选项不跳过安装器、原生资源、依赖闭包或更新清单校验；其余打包工具仍需要预先准备缓存。

### 1.3 首次安装

```bash
pnpm install
pnpm bootstrap          # 构建各包并准备桌面运行时（默认不准备 remote 资源）
```

有 `mise` 时可用 `mise run bootstrap`（先装依赖再 bootstrap）。

- `pnpm install` 会执行根 `prepare`（`husky`），把 `core.hooksPath` 设为 `.husky/_`；提交时 `.husky/commit-msg`
  会删除 Cursor 写入的署名行。
- 用 `--ignore-scripts` 安装时不会下载 Electron 二进制（`electron` 的 `postinstall` 被跳过），需要手动执行
  `node node_modules/electron/install.js`。
- `apps/tcode-cli` 是嵌套的 turbo workspace，随根 `pnpm install` 一起安装。

### 1.4 已知环境问题

- **`apps/tcode-cli` 内运行 Node 报版本错误**：该目录有 `.node-version`（24.14.0），本机若装的是其它 24.x，
  Windows 上的版本管理 shim 在此目录下可能拒绝运行 node。这是本机观察到的现象，原因是推断：shim 按该文件选版本。
  处理：从仓库根执行，用 `--dir` / `--cwd` 指定目录，或安装 24.14.0。
- **`pnpm --dir apps/tcode-cli typecheck` 报 `'turbo' 不是内部或外部命令`**：`turbo` 只装在仓库根的
  `node_modules/.bin`，`apps/tcode-cli/node_modules/.bin` 里没有它，而本机 pnpm 10.33.2 在子目录执行脚本时不会把根
  `.bin` 加进 PATH（现象已复现，成因是推断）。处理：始终从仓库根执行 `pnpm exec turbo run <任务> --cwd apps/tcode-cli`，
  `typecheck` 加 `--force` 可绕过缓存。`lint` 遇到第一个失败的包就中止，看全部包的结果要加 `--continue`；本机曾出现
  `--continue` 跑完后 turbo 进程不退出，此时可在各包目录里直接执行 `apps/tcode-cli/node_modules/.bin/oxlint <脚本里的参数>`
  （CLI 自带 oxlint 1.67，根目录是 1.60；本机观察到在包目录里用根目录的 1.60 得到 0 个 error，和脚本结果不一致，
  原因推断是两个版本查找 `.oxlintrc.json` 的方式不同，不要用根目录的 oxlint 代替）。
- **仓库内任何 `pnpm` 命令都不返回（连 `pnpm --version` 也挂起）**：本机观察到全局 pnpm 12 的启动器要按 `packageManager`
  切到 10.33.2，此时会检查 `%LOCALAPPDATA%\pnpm\package-manager-store\v11\tmp\engine-locks\package-manager-env.lock`；
  该目录残留（里面 `owner` 文件记录的 PID 已不存在）时启动器一直等待。在仓库外执行 `pnpm --version` 正常，
  直接运行 `%LOCALAPPDATA%\pnpm\package-manager-store\v11\links\@pnpm\exe\10.33.2\<哈希>\node_modules\@pnpm\exe\pnpm.exe`
  也正常。处理：确认 `owner` 里的 PID 不在运行后，把这个 `.lock` 目录改名或删除。残留的成因没有查明，
  时间上对应一次 `pnpm exec turbo run lint --force` 因 lint 报错退出的时刻，只发生过一次。
- **`check-workspace-freshness.mjs` 默认先 `git fetch origin --prune`**：`origin` 不可达（例如内网仓库还没创建）
  时直接失败，并且会改动 `.git/FETCH_HEAD`。离线时加 `--no-fetch`：`node scripts/check-workspace-freshness.mjs --no-fetch`。
- **PowerShell 管道给 WSL 的脚本带 CRLF**：`... | wsl.exe -e sh` 会因为 `\r` 报语法错误。把脚本写成 LF 文件，
  再 `wsl.exe -e sh <WSL 路径>`；路径用 `wsl.exe -e wslpath -a <Windows 路径>` 转换。
- **`oxfmt` 检查 `apps/tcode-hub` 目录会扫进 `dist/`**：整目录检查得到上千条无关差异。检查具体文件或
  `admin-web src test scripts` 子目录，以及 `package.json hub.spec.md` 等具体文件。含中文的 Markdown 表格格式化后再跑一遍，直至检查收敛。

## 2. 仓库结构

| 路径                              | 内容                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------ |
| `packages/desktop`                | Electron main / host / renderer、打包脚本、发布与自动更新规格                  |
| `packages/ui`                     | 共享 React 组件、hooks、Zustand store、多语言文案（`src/i18n/locales`）        |
| `packages/services`               | 业务服务；`packages/rpc` 是 RPC 框架；`packages/shared` 是协议、类型和端点解析 |
| `packages/server`、`packages/web` | Web 服务端与客户端                                                             |
| `apps/tcode-cli`                  | Agent CLI 与运行时（嵌套 turbo workspace）                                     |
| `apps/tcode-hub`                  | 内网 Hub（Hono + `node:sqlite`），规格见 `hub.spec.md`                         |
| `scripts/`                        | 仓库脚本：bootstrap、开发环境、架构检查、基线新鲜度                            |
| `docs/`                           | 本组手册                                                                       |

领域与设计文档：`CONTEXT.md`（插件商店词汇）、`DESIGN.md`（UI 规范）、`packages/desktop/desktop-release.spec.md`、
`packages/desktop/src/main/desktop-auto-update.spec.md`、`apps/tcode-hub/hub.spec.md`。

## 3. 日常开发

| 用途                     | 命令                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| 桌面开发（生产身份）     | `pnpm dev:desktop`                                                                                 |
| 桌面开发（Preview 身份） | `pnpm dev:desktop:test`                                                                            |
| 桌面开发并隔离数据目录   | `mise run dev`，或自行设置 `TCODE_DATA_BASE_DIR` 后再运行上面的命令                                |
| Web 开发                 | `pnpm dev:web`                                                                                     |
| Hub 本地运行             | `pnpm --dir apps/tcode-hub bundle`，再 `HUB_DATA_DIR=<仓库外目录> pnpm --dir apps/tcode-hub start` |

- `pnpm dev:desktop` 使用真实数据目录（`~/.tcode`）。调试会改动数据的功能时先设置 `TCODE_DATA_BASE_DIR`。
- 让客户端连本地 Hub：启动前设置 `TCODE_BASE_URL=http://127.0.0.1:51234`。运行时环境变量优先于内置默认值
  （打包后的应用已实测；开发态同一解析函数，未单独实测）。
- Hub 的数据目录建议放在仓库外。`.gitignore` 只忽略默认位置 `apps/tcode-hub/data/`，
  放进仓库其它位置会被 Git 当成未跟踪文件。
- 改行为前先改对应 spec，再写失败的测试，最后实现；交互改动需要 E2E 场景。
- 开发与测试生成的脚本、日志、截图、临时文件、隔离数据均放在 `.codex-runtime/`；将 `TEMP`、`TMP` 指向其 `tmp/`。
  桌面打包可设置 `TCODE_DESKTOP_DIST_DIR`，Hub 镜像包可用 `--out` 指向该目录的 `artifacts/`，只保留最新版构建产物。

图片数量的契约与验收场景见 `packages/provider/model-image-limits.spec.md`，旧版升级见 `apps/tcode-hub/legacy-upgrade.spec.md`。图片能力协商需要同时覆盖旧客户端结构、旧缓存迁移、界面发送前检查、Agent admission、编辑重试和三种模型协议。升级测试必须使用实际旧安装包下载并重启安装，源码测试不能替代升级与数据保留证据。

## 4. 测试与静态检查

### 4.1 提交前必做

以下命令在仓库根执行，结果如实记录，不把既有失败写成通过：

| 用途            | 命令                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------- |
| 类型检查        | `pnpm typecheck`（`tsc -b`，含 `apps/tcode-hub`）；要强制重编译见下                               |
| Lint            | `pnpm lint`（oxlint）：不得新增 error 与 warning，对比改动前后的输出                              |
| 格式            | `pnpm fmt:check`；只检查自己改的文件用 `pnpm exec oxfmt --check <文件...>`，修复去掉 `--check`    |
| 架构            | `pnpm architecture:check --changed`；读模块上下文 `pnpm architecture:context <module-id>`         |
| CLI 类型与 lint | `pnpm exec turbo run typecheck --cwd apps/tcode-cli` / `lint`（见 1.4，`typecheck` 加 `--force`） |
| 未使用依赖导出  | `pnpm knip`                                                                                       |

强制重编译（避开 `tsc -b` 的增量缓存）：把根 `package.json` 里 `typecheck` 脚本的项目列表接在
`pnpm exec tsc -b --force` 后面。

### 4.2 单元测试

各包没有统一的 `test` 脚本（Hub 除外），按测试文件运行：

```bash
pnpm --dir apps/tcode-hub test                                   # Hub 全部测试
pnpm exec tsx --test packages/shared/src/tcodeEndpoint.test.ts   # 单个 TypeScript 测试
node --test packages/desktop/scripts/update-feed.test.mjs        # 单个 .mjs 测试
pnpm exec tsx --tsconfig packages/ui/tsconfig.json --test packages/ui/test/turnMetrics.test.ts   # UI 测试要指定 UI 的 tsconfig
```

- 部分 CLI 测试依赖构建产物，先执行 `pnpm --filter "@tcode/adapters..." build`（包含 contracts、dynamic-workflow 等依赖）；
  仅构建 contracts 与 dynamic-workflow 不足以加载 `hub-marketplace.test.ts` 所需的 adapters 公共入口。
- Computer Use 完整包契约测试从 `.codex-runtime/artifacts/computer-use` 中读取最新 Windows x64 包，或使用仅测试用途的 `TCODE_CUA_TEST_ARCHIVE` 指定完整 ZIP。测试自动在 `.codex-runtime/tests` 解包，并仅修订版本元数据生成更新夹具；原生文件与完整性验证仍使用真实完整包。清空运行目录后应重新准备此测试输入。
- CLI 历史大文件的逐文件有限额度例外由项目所有者批准，规则与退出条件见 `docs/code-quality.spec.md`。新增文件继续使用默认 400 行上限。
- 涉及随机值、时间、并发的测试要重复运行多次再判定稳定。Hub 曾有一个测试改动签名末位字符，
  因 base64url 末位只有 4 位有效，约 1/16 的概率解码结果不变而偶发失败；已改为修改首位字符。

### 4.3 全量回归

按 Git 已跟踪加未跟踪（排除忽略）的文件枚举测试，非 UI 的 `.test.ts(x)` 每 40 个一批执行，避免命令行过长。

`packages/ui` 的源码使用 `@/` 路径别名，而别名只定义在 `packages/ui/tsconfig.json` 里。从仓库根直接运行，
含别名的测试会在加载阶段报 `Cannot find package '@/lib'`（这是测试文件没能加载，不是断言失败），
所以 UI 测试要加 `--tsconfig packages/ui/tsconfig.json` 单独运行。

下面是实际使用过的 PowerShell 写法：

```powershell
$mjs = @(git ls-files --cached --others --exclude-standard -- "*.test.mjs" | Where-Object { Test-Path -LiteralPath $_ } | Sort-Object -Unique)
node --test @mjs

$ts = @(git ls-files --cached --others --exclude-standard -- "*.test.ts" "*.test.tsx" | Where-Object { Test-Path -LiteralPath $_ } | Sort-Object -Unique)
$ui = @($ts | Where-Object { $_ -like "packages/ui/*" })
$other = @($ts | Where-Object { $_ -notlike "packages/ui/*" })
for ($i = 0; $i -lt $other.Count; $i += 40) {
  $chunk = $other[$i..([Math]::Min($i + 40, $other.Count) - 1)]
  pnpm exec tsx --test @chunk
}
pnpm exec tsx --tsconfig packages/ui/tsconfig.json --test @ui
```

bash 等价写法（未实测）：

```bash
git ls-files -z --cached --others --exclude-standard -- '*.test.mjs' | xargs -0 node --test
git ls-files -z --cached --others --exclude-standard -- '*.test.ts' '*.test.tsx' ':!packages/ui' | xargs -0 -n 40 pnpm exec tsx --test
git ls-files -z --cached --others --exclude-standard -- 'packages/ui/*.test.ts' 'packages/ui/*.test.tsx' | xargs -0 pnpm exec tsx --tsconfig packages/ui/tsconfig.json --test
```

汇总时看每批输出里的 `ℹ tests`、`ℹ pass`、`ℹ fail` 行；过滤输出：
`Where-Object { $_ -match '^(ℹ (tests|pass|fail|cancelled|skipped)|✖)' }`。

### 4.4 外联相关的守卫测试

下列测试固定「不主动外联」的边界，改动网络相关代码或合并上游后必须保持通过：

- `packages/shared/src/telemetryGuard.test.ts`：遥测开关硬编码关闭；
- `packages/shared/src/tcodeEndpoint.test.ts`：默认端点与环境变量覆盖规则；
- `packages/shared/src/officialMcpInert.test.ts`、`apps/tcode-cli/packages/adapters/src/mcp/official-inert.test.ts`：官方 MCP 对任何目标都不放行；
- `packages/services/src/session/offPeakInert.test.ts`：闲时任务惰性；
- 桌面端拼写检查：`packages/desktop/src/main/desktopSpellcheckPolicy.ts`（Chromium 会从公网下载拼写词典，必须在会话创建时关闭）。

## 5. 桌面安装包

规则以 `packages/desktop/desktop-release.spec.md` 为准，这里是操作摘要。

1. 同步修改仓库根与 `packages/desktop` 的 `package.json` 版本号。
2. 在**每个目标系统自己的机器上**打包（一台机器只打本机系统的包），必须设置 `TCODE_ENV=production`：

   ```powershell
   $env:TCODE_ENV = "production"
   $env:TCODE_SKIP_REMOTE_ASSETS = "1"      # 无外网或没有 xz 时必须，安装包内容不受影响
   pnpm bundle:desktop -- --os win --arch x64
   ```

   bash 写 `TCODE_ENV=production TCODE_SKIP_REMOTE_ASSETS=1 pnpm bundle:desktop -- --os <mac|win|linux> --arch <x64|arm64>`。
   Windows x64 在开发机上约需 8～10 分钟。

3. 产物在 `packages/desktop/dist`：安装包（`TCode-<版本>-<mac|win|linux>-<arch>.<扩展名>`）、`.blockmap` 与 `latest*.yml`。
   Linux 还会多出 `.pkg.tar.zst`，打包机必须装 `libarchive-tools`（`bsdtar`），否则 deb / rpm / AppImage 也一起失败。
4. 把各机器的 `dist` 放进同一目录的不同子目录，汇总成发布目录：

   ```bash
   node packages/desktop/scripts/collect-release-assets.mjs <产物目录> <发布目录> [--notes-file <说明.md>]
   ```

   更新说明用 Markdown（按 `## 新功能` / `## 问题修复` 分组），不传则这一版没有更新说明。

5. 发布：把发布目录的文件复制到 Hub 的 `static/`，**先复制安装包与 `.blockmap`，最后复制 `latest*.yml`
   与 `preview*.yml`**。历史安装包与 `.blockmap` 保留；Hub 不实现 `Range`，差分更新会自动退回整包下载。
   步骤见 [deployment.md](./deployment.md)。

要点：

- **`TCODE_ENV` 必须是 `production`**。未设置时打出 `TCode Preview` 测试包，文件名带 `_TEST`，且禁用自动更新，
  不能当正式包发布。
- **更新源在打包时固定**：`packages/desktop/scripts/update-feed.mjs` 的 `TCODE_RELEASES_URL` 与 `dev-app-update.yml`
  指向 `http://192.168.9.164:51234/`，已打包的应用忽略 `TCODE_UPDATE_FEED_URL`。服务器换地址需要同时修改它们和
  `packages/shared/src/tcodeEndpoint.ts` 的 `DEFAULT_TCODE_ENDPOINT_ORIGIN`，并重新打包。
- 接口地址的解析顺序：运行时环境变量 `TCODE_BASE_URL` 优先于 `TCODE_ENDPOINT_ORIGIN`，都没有则用内置默认地址。
  打包时设置 `TCODE_BASE_URL` 会把它编译进安装包（依据 `packages/desktop/tsup.config.ts` 与 `tcodeEndpoint.ts`
  的源码，没有专门做打包实测）。帮助菜单里的「TCode Endpoint」覆盖项只在 `TCODE_ENV=test` 的构建里出现，正式构建不显示。
- 安装包默认不签名，签名所需环境变量见 [CONTRIBUTING.md](../CONTRIBUTING.md)。
- 不要用 `pnpm dev:desktop` 之类的开发命令替代打包验证：开发态与打包态的更新源、数据目录、Preview 身份都不同。

## 6. Hub 服务端与镜像包

规格：`apps/tcode-hub/hub.spec.md`（环境变量、数据布局、HTTP 接口、镜像包）；部署与运维：`apps/tcode-hub/README.md`。

```bash
pnpm --dir apps/tcode-hub bundle          # 产出 dist/hub.mjs、dist/web 与 dist/admin
pnpm --dir apps/tcode-hub test            # 单元与契约测试
pnpm exec tsc -b apps/tcode-hub apps/tcode-hub/admin-web # 类型检查（脚本 .mjs 由测试与真实运行覆盖）
pnpm --dir apps/tcode-hub package:image   # 默认 linux/arm64 镜像包
pnpm --dir apps/tcode-hub package:image --platform linux/amd64
pnpm --dir apps/tcode-hub smoke:image     # 构建机原生架构的运行时冒烟
```

- 产物：`apps/tcode-hub/dist/release/tcode-hub-<版本>-linux-<arm64|amd64>.tar.gz` 与同名 `.sha256`。
  包内有 `image.tar`、`compose.yaml`、`load-image.sh`、`README.txt`、`SHA256SUMS`。
- Docker 选择顺序：原生 `docker` 优先；Windows 没有原生 docker 时自动使用 WSL 中的 docker（`wsl.exe -e docker`），
  路径经 `wslpath` 转换。两者都不可用会直接报错，不静默降级。
- 构建不需要 QEMU（`Dockerfile` 没有 `RUN` 指令）。打包后脚本会对镜像归档做静态自检：标签、镜像配置、
  二进制的 ELF 架构、应用文件与 `dist` 逐文件哈希一致；自检不通过不生成压缩包。
- `smoke:image` 只能验证构建机的原生架构。**arm64 包在 amd64 构建机上没有运行过**，
  其运行时行为由「amd64 冒烟 + 静态自检」推断，这是有意接受的边界。
- 镜像 `latest` 标签会被新构建覆盖；同一台构建机上先后构建 arm64 与 amd64 时，`tcode-hub:latest` 指向最后一次。
- 修改 `Dockerfile`、`compose.yaml` 或包内文案时，先改 `hub.spec.md`，再改 `test/imagePackageFiles.test.ts` 等测试。
- 管理页 `build:admin` 守卫拒绝内联脚本/样式及脚本中的外部地址，仅放行 SVG 命名空间 `http://www.w3.org/`
  和 React 错误说明 `https://react.dev/errors/`。新资源应随包分发并同源加载。

## 7. 同步上游

本仓库的基线版本号是 0.0.6，源码来自 ZCode（`zai-org/ZCode`）。下面是建议流程；
截至撰写时还没有执行过任何一次上游同步，所以流程本身没有实战验证。

1. 添加上游远端并抓取（会修改 Git 配置，先与用户确认）：`git remote add upstream <上游地址>`、`git fetch upstream`。
2. 查看待同步内容：`git log HEAD..upstream/main --oneline`，逐个评估是否需要。
3. **不建议整仓 `git merge`**：品牌改名与功能裁剪改动了数千个路径（撰写时工作区相对基线约有 1787 个修改、
   1937 个删除、1918 个新增，含 CLI 目录与包名的重命名），整仓合并会产生大量路径冲突。
   按提交 `git cherry-pick -x`，或把上游改动导出成补丁后手工移植到 `tcode` 路径。
4. 每次同步后必须复查：
   - 第 4.4 节的守卫测试全部通过，`TCODE_TELEMETRY_ENABLED` 仍是 `packages/shared/src/env.ts` 里的硬编码 `false`；
   - 没有新增外联：同步前后各执行一次下面的第一条扫描，对比输出，只看新增命中；
   - 旧品牌名不得回流，任何位置都不保留，ZCode 只作为来源署名保留：执行下面的第二条扫描，结果应为空；
   - 重新执行 [egress-verification.md](./egress-verification.md) 的零外联验证；
   - 新出现的界面文案有中英文两份。

```bash
rg -n -i "z\.ai|bigmodel|zhipu|sentry|aliyuncs|@arms/" packages apps -g '!node_modules' -g '!dist' -g '!out' -g '!*.test.*' -g '!*.md' -g '!*.json'
rg -n -i "\bk[c]ode\b|k[c]ode-|-k[c]ode|_k[c]ode|k[c]ode_" . -g '!node_modules' -g '!dist' -g '!out'
```

第二条的正则故意写成 `k[c]ode`，避免本文自身命中。第一条的存量命中不构成外联，主要有这几类：

- 旧模型供应商标识与迁移：`packages/shared/src/model-provider-types.ts`、`model-provider-family.ts`、
  `legacy-model-provider-identity.ts`，以及 `packages/services/src/model-provider/legacyTCodeConfigProviderReader.ts`；
  它们描述用户可自行选择的互联网供应商和旧配置，不会自动访问；
- 旧官方市场地址：`packages/shared/src/plugin-marketplaces.ts`，只用于识别并改写成内置市场，不请求；
- 遥测 SDK：`@arms/rum-electron` 仍被 `packages/desktop/src/main` 下多个遥测模块引用，初始化被
  `TCODE_TELEMETRY_ENABLED && TCODE_ARMS_RUM_ENDPOINT` 门控，前者是硬编码的 `false`。合并上游或升级该依赖后，
  确认新增调用仍处于同一门控之下；
- `apps/tcode-cli/pnpm-lock.yaml` 里的 `@sentry/*` 是传递依赖，源码没有引用；
- `packages/shared/src/mcp.ts` 中兼容旧配置的字段与注释。

## 8. 提交与协作约定

- 提交作者只用 `Huang <h@xnozo.com>`，不写 `Co-authored-by: Cursor` 或其它署名。
- 代码注释、日志、界面提示用中文并保持客观：不写评审编号、需求编号；逻辑变了同步改注释。
- 界面文案同时提供中文与英文（`packages/ui/src/i18n/locales/zh-CN.ts` 与 `en-US.ts`）。
- 单文件不超过 400 行；不要把 API Key、Cookie、真实用户数据或内部服务地址写进代码、日志、示例和提交。
- 未经用户同意不要执行 `git add/commit/push/reset/checkout` 等改变 Git 状态的操作，也不要递归删除文件。

## 9. 验证状态与已知边界

2026-10-02 最新验证使用 Node 24.14.0、pnpm 10.33.2、Electron 41.0.3；WSL Hub 使用 Node 24 Alpine。管理台已经固定中文、亮色和无页脚，历史双语/主题组合与旧推荐首次复制流程不计入这次验收。所有新增测试文件及证据都在被忽略的 .codex-runtime，发布包只保留最新版。

### 9.1 检查与枚举回归

| 检查                              | 真实结果                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| pnpm typecheck                    | 退出码 0                                                                            |
| pnpm lint                         | 0 错误、62 警告                                                                     |
| pnpm architecture:check --changed | 0 违规                                                                              |
| 第 4.3 节源码枚举                 | 691 唯一用例：MJS 34，其他 TS 280+261+18，UI 98；0 失败/跳过                        |
| Hub 独立回归                      | 333 通过，与源码枚举重叠                                                            |
| .codex-runtime 额外回归           | 190 通过，0 跳过；含目录覆盖12、创建器版本8                                         |
| 文档渲染                          | 5 通过；实际原文档运行另含24阶段                                                    |
| CLI 递归类型检查                  | 生产构建执行的17个包阶段通过                                                        |
| 全仓格式                          | 仍非零；最后文件数以 logs/fmt-review-final.log 为准，本轮目录布局与规格专项格式通过 |
| 桌面 Main 独立类型                | 83 错误，不能当作根类型检查通过的一部分                                             |
| Knip                              | 非零：131文件、52依赖、32开发依赖、7未列依赖、455导出、190导出类型                  |
| 许可声明                          | 普通常规通过，严格19项材料缺口；原文档商业授权已由用户确认                          |

许可检查在本机曾因 pnpm 并发读取出现 EMFILE。最终执行只在验收进程预载 .codex-runtime/tests/bounded-license-io.cjs 限制真实读取并发，没有改检查规则；声明重新生成后字节未变化，与已构建产物一致。

### 9.2 最终产物实际验证

| 范围                     | 结果与证据                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 管理台十页和全部业务入口 | 79功能/边界/确认/故障流程通过；150布局+6目录说明专项，320/390/720/960/1280/1920px；evidence/hub-redesign\*             |
| Hub模型持续下发          | 两实际生产客户端7类变更最长 1679ms，字段只读，个人文件保持；evidence/actual-client-rollout                             |
| 个人模型                 | 目录更新后的新增、连通、执行、启停、删除和旧数据保持；evidence/actual-personal-model-final                             |
| 消息与重启               | 定向/广播/幂等/纯文本/读取/回执、有效离线消息和过期排除、安装身份保持；evidence/actual-client-messages、actual-restart |
| Hub失联                  | 最终包停机 96438ms，缓存/对话/插件/个人正常，相关warn/error和闲时轮询0；evidence/actual-hub-outage                     |
| 插件与原文档             | 四用户内置插件启停、文档卸载重装；原文档24阶段+5渲染；内部宿主在UI隐藏且真MCP可执行                                    |
| 个人插件创建/使用/更新   | 8实际UI闭环；创建器自动从清单发布版本、更新后重新登记，无需手写市场JSON；evidence/actual-personal-plugin               |
| 原版技能创建器           | 真实DeepSeek执行Skill→Write→Read；安装缓存与随包原版逐字节一致；evidence/actual-original-skill                         |
| 真实浏览器插件           | 9类MCP操作、点击/恢复/刷新/390×844图像；evidence/actual-browser-plugin                                                 |
| 分享与导航               | 9流程，原生键码Ctrl+N、深链真实第二实例、重复导入与已保存会话历史；evidence/actual-share-navigation                    |
| 首页/普通定时任务        | 模板只预填、创建/启停/编辑/实际模型执行/历史/删除；evidence/actual-automation-scenes                                   |
| 独立Web/CLI              | Web6实际流程、重新连接与消息；新CLI配置真实DeepSeek回复；evidence/actual-standalone-\*                                 |
| 官方镜像                 | 真实12条公开目录、obsidian 0.1.2校验安装，上游断开后第二客户端缓存安装；evidence/hub-mirror/real-upstream.json         |
| 发布镜像/更新源          | 两种3884文件逐项静态匹配；amd64 WSL冷启动/重启持久化通过；安装包、blockmap、索引按顺序发布并完整SHA512下载核对         |

模型连接和参数通过安装级监督器在30秒内同步；个人密钥由终端独立保存并覆盖受管访问密钥。模型目录发布已移除，客户端使用随包协议基础规则。

最终外联报告位于 .codex-runtime/evidence/final-egress/result.json。八类场景包含启动、空闲75秒、15设置页、模型会话、真MCP工具、实际分享发布、插件/收件箱和更新；解析拦截、代理、进程树250ms采样和NetLog相互补位。Node正向对照192.0.2.1与Chromium更新请求均被观察到，覆盖内未发现未授权目标；这不能证明绝对不存在。

当前人工Hub入口为 http://127.0.0.1:9559/admin/，临时令牌 tcode-review-20261001；清单和重开命令见 .codex-runtime/manual-review/人工验收清单.html。凭据不写入源码和报告。

### 9.3 未覆盖的环境与限制

- 本轮按用户要求不使用Windows Sandbox，未验证最终包的全新Windows系统安装
- arm64镜像仅静态验证；没有ARM实机证据
- 未在macOS和Linux构建或运行桌面安装包
- 手机已有Host attachment及真实跨Host连接未做端到端验证；独立Web不等于手机远控
- 真实模型只验证DeepSeek Chat Completions；Responses保活不计通过，未验证真实多模态理解
- 同版本0.0.6，未验证跨版本自动下载、差分更新和重启安装
- 没有网卡级抓包；250ms采样可能漏过极短连接
- 全仓格式、Knip、桌面Main独立类型及严格许可材料检查仍非零
- 没有正式发布签名证书证明。
- 系统/杀毒软件流量、用户自行运行的外部命令、主动开启的互联网MCP和联网工具不在本轮捕获范围；DeepSeek有独立实际对话证据。
- WSL长期验收容器启动曾被自动审批拒绝，只返回blocked by policy；本机Windows Hub可运行，WSL短时amd64冒烟有证据。

### 9.4 保留的已知问题

- 部分客户端遗留账号措辞仍在 conversationShare.import.notFound、settings.mcp.failure.not_authenticated、settings.usage.entitlementLoginRequired；它们不是Hub重做界面的语言规则。
- Host“获取模型列表”不尊重环境/设置HTTP代理的既有现象，最终正向对照仍观察到直连，不能以捕获代理空日志单独判断外联。
- 本轮没有更改不相关本地代码，也没有整体格式化无关文件。用户明确人工通过之前目标保持进行中。

<!-- upstream-sync-aac475 -->

完整桌面类型检查必须先于生产构建执行。`pnpm exec tsc -b packages/desktop --pretty false` 会向 `out/host` 等目录输出普通模块，不能把检查后的目录直接当成运行或发版产物，也不能与生产构建、打包或运行验收并行。检查结束后执行 `TCODE_ENV=production` 的桌面生产构建，再打包并验证同一份稳定产物；在 Windows PowerShell 中按本手册的环境变量设置方式操作。

## 本轮上游同步的开发与验证入口

来源固定为 ZCode 提交 aac4755666d09fdcd70272fcf063c077a639015f，范围与本地适配见 [同步记录](./upstream-sync-aac475.md) 和 [规格](./upstream-sync.spec.md)。按能力移植，不整仓合并，不恢复官方账号、套餐、闲时任务、遥测、手机中继或 Server 直连。

测试入口仍以各包当前 package.json 和测试文件为准。本轮移植的测试、Vitest 4.1.1、WDIO 9 / electron-service 9.2.1、覆盖率工具、分片、fixture 准入和报告 viewer 放在 .codex-runtime/upstream-sync/qa，未成为新的根仓库 CI。报告服务只监听回环，测试使用隔离的数据根。不得通过模糊的 tests 参数选择全部上游测试；先枚举实际文件清单，再执行并保存清单和结果。

pnpm typecheck 的桌面范围包含 Host；检查全部桌面子工程时另执行 pnpm exec tsc -b packages/desktop --pretty false，覆盖 Main、Host、Scheduler、Preload、Renderer。必须同时执行 pnpm lint、格式及架构检查。文档内容、许可、固定 vendor 字节不应被格式化工具意外重写。

真实 Electron 夹具需要当前构建的 Agent 和 renderer，不能复用历史安装包作为新证据。Windows 上测试长目录会触发 Chromium IndexedDB 路径限制，可临时映射 .codex-runtime 到空闲盘符，文件实际仍位于该目录，结束撤销映射。用于布局断言的夹具可以关闭原生窗口遮挡优化，报告要说明测试条件；不得用超时或伪造动画帧掩盖产品同步问题。

网络相关验收包括设置完整读取/保存、默认关闭、允许列表与 CSP、内网 HTTP/WS、代理变化期间的旧请求拒绝、维护暂停、实例撤销、窗口清理及固定离线脚本。页面登记和网络更新共用 Main 串行入口，Renderer 只响应失效事件，经既有 prepare 创建新实例。

<!-- aac475-final-notes -->

本轮最终包先由原构建流程生成解包目录，再用同一版本 electron-builder 的 --prepackaged 参数生成 NSIS 安装器；该恢复方式用于构建环境无法启动 makensis 的场景，须保留成功的解包目录，随后执行原版更新清单、运行时依赖校验和安装升级验收。正式包验证同时采集 Renderer JavaScript 与 Main/Host/CLI 可用 V8 执行记录；这些记录只表示已执行范围，不表示全源码或所有硬件覆盖。
