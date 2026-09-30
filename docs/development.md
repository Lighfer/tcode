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
  `src test scripts` 子目录。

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

- 部分 CLI 测试依赖构建产物，先执行 `pnpm --filter "@tcode/contracts" build` 和
  `pnpm --filter "@tcode/dynamic-workflow" build`。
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
pnpm --dir apps/tcode-hub bundle          # 产出 dist/hub.mjs 与 dist/web
pnpm --dir apps/tcode-hub test            # 单元与契约测试
pnpm exec tsc -b apps/tcode-hub           # 类型检查（脚本 .mjs 不在其中，由测试与真实运行覆盖）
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

下面只记录在本仓库工作区里实际执行过的检查（Windows 10，Node v24.21.0，pnpm 10.33.2，基线版本 0.0.6）
和没有覆盖的部分。换环境、升级依赖或合并上游之后，以重新执行的结果为准。

### 9.1 静态检查与测试

| 检查                                             | 结果                                                                                                                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`（强制重建）                     | 退出码 0                                                                                                                                                                                           |
| `pnpm lint`                                      | 62 个警告、0 个错误；上游基线是 63 个警告、0 个错误，差别是已移除的 Bots 相关警告                                                                                                                  |
| `pnpm architecture:check`                        | 通过                                                                                                                                                                                               |
| 全部 `.test.mjs`、`.test.ts(x)`（第 4.3 节脚本） | 463 个用例全部通过（4 批合计，失败、取消、跳过均为 0）                                                                                                                                             |
| Hub 测试                                         | 149/149 通过                                                                                                                                                                                       |
| CLI `typecheck`                                  | 27/27 个任务成功                                                                                                                                                                                   |
| CLI `lint`                                       | 86 个错误、51 个警告，与上游基线逐项一致（多数是 `max-lines`）                                                                                                                                     |
| `pnpm fmt:check`                                 | 46 个文件不通过，均为上游遗留（逐个与上游基线副本对照确认）；本次新增和修改的文件已通过                                                                                                            |
| 桌面端 `tsconfig.main.json`                      | 83 个类型错误，数量与此前记录的一致；没有与上游基线逐项对照                                                                                                                                        |
| `pnpm knip`                                      | 仍有 446 个未使用导出、176 个未使用导出类型，绝大多数是上游遗留；测试文件不是 knip 入口，`*.test.*` 会被列为未使用文件；新增代码里真正无人引用的 18 项导出已去掉，仅测试引用或被脚本引用的导出保留 |

### 9.2 重打包后的 Windows x64 桌面包（`TCODE_ENV=production`，隔离数据目录）

| 场景                        | 结果                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 同一分享码导入两次          | 第二次日志为 `conversation share import reused`，耗时 0.3 ms，Hub 没有新请求，任务列表仍只有一条，界面没有「导入进行中」的误报 |
| Hub 不可达时打开会话分享    | 提示「无法连接分享服务，请检查网络，或联系管理员确认 TCode Hub 服务已启动后重试。」，并有「重新检查」入口                      |
| 插件市场里的 Node Repl Host | 详情页「开发者」为 TCode，版本 0.6.0                                                                                           |
| 设置页遍历（15 个页面）     | 没有出现旧品牌名和智谱、Z.ai 字样；网页抓取与网络搜索开关默认关闭                                                              |

零外联复验按 [egress-verification.md](./egress-verification.md) 执行，辅助脚本直接取自该文档，共两轮，每轮启动后空闲约 75～90 秒。
第一轮只用环境变量代理，覆盖启动、设置各页、添加回环模拟模型并对话、插件市场、会话分享（Hub 桩返回 404 与 Hub 不可达各一次）、
帮助菜单的检查更新、正常退出；第二轮把设置里的「HTTP 代理」指向捕获代理并重启，覆盖启动、空闲、两个正向对照、检查更新和正常退出：

| 手段     | 结果                                                                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 连接采样 | 两轮整个进程树只有一条非回环 TCP 记录：`192.0.2.1:80`，来自 host 进程，是有意触发的正向对照                                                                                          |
| 捕获代理 | 两轮都只有 `READY`。「获取模型列表」直连、不经代理（第 2 节），所以这一项只说明尊重代理配置的请求为零                                                                                |
| NetLog   | URL 请求只有回环地址的 Hub 桩，以及对 `http://192.168.9.164:51234/latest.yml` 的更新检查（Hub 地址）；被解析的主机名只有 `127.0.0.1:9557`、`~NOTFOUND:51234`、`~NOTFOUND:80`（WPAD） |
| Hub 桩   | 只收到客户端配置、场景、模型目录、会话分享能力查询；没有审计、统计、遥测类路径                                                                                                       |

### 9.3 没有覆盖的部分

- **linux/arm64 镜像包没有运行过**：构建机是 amd64，只做了 amd64 冒烟与 arm64 的静态自检（第 6 节）。
- 只在 Windows x64 上打包和运行过桌面包；macOS、Linux 桌面包，以及文档里 macOS / Linux 的连接采样写法都没有实测。
- 复验时对话只用了本机回环的模拟模型（内网模型 `192.168.9.174:18112` 当时从本机 TCP 不通）；
  含工具调用的对话、MCP、开启网页抓取与网络搜索后的流量、插件安装，没有在这次重打包的产物上重放。
- 自动更新的下载、重启安装、断点续传（Hub 不实现 Range）和差分更新没有测试；只验证了检查更新请求。
- 没有网卡级抓包；连接采样有轮询间隔，可能漏掉极短的连接。
- `docs/egress-verification.md` 之外的位置没有再做外联扫描；上游同步后必须重新执行第 7 节的扫描和零外联验证。

### 9.4 已观察到、尚未处理的问题

- 上游遗留的「请先登录」措辞已按无账号体系改写，规则见 `conversation-share.spec.md` 第 3 节：
  无可用模型供应商的错误改为「…请先在设置中添加模型供应商。」（常量 `TCODE_AGENT_PROVIDER_NOT_READY_MESSAGE`）；
  `conversationShare.error.authenticationRequired` 改为设备令牌提示；`conversationShare.import.loginRequired`
  （键名沿用上游）改为「私有分享只能在发布它的设备上导入」。这三处只由单测固定文案，没有在打包产物的界面上触发过：
  前两条对应的服务端鉴权失败，按代码推断桌面端不会遇到（设备令牌总会随请求发送，非所有者设备得到的是「不存在」）。
- 仍含账号或登录措辞、没有处理的文案：`conversationShare.import.notFound`（「当前账号无权访问」）、
  `settings.mcp.failure.not_authenticated`、`settings.usage.entitlementLoginRequired`。
- 导入分享时没有模型供应商：错误 `message` 已改，但导入失败的提示只按分享错误类型选文案，不展示该 `message`
  （读代码所得，没有实测）。
- 「获取模型列表」由 host 进程发起：设置里填了「HTTP 代理」并重启后，实测它仍然直连；
  通过代理访问互联网模型的场景下，这一步不会经过代理。
- Node Repl Host 的描述是英文，且描述称它不出现在任何市场列表里，但它实际显示在插件市场的「其他」分类。
- Hub 桩对会话分享能力查询返回 404 时，提示为「分享在 — 阶段失败，服务端未返回可定位详情，请稍后重试。」，阶段名显示为破折号；
  真实 Hub 不会返回这种形态，仅出现在用桩验证时。
