# TCode 开发、测试与打包手册

面向开发者与打包维护者，目标是换一台机器也能照着做完「装依赖 → 开发 → 测试 → 打包 → 发布」。
使用者手册见 [user-guide.md](./user-guide.md)，服务器部署与发布见 [deployment.md](./deployment.md)，
零外联验证方法见 [egress-verification.md](./egress-verification.md)。

规则的权威来源是仓库根的 `AGENTS.md` 与各 `*.spec.md`；本手册只汇总操作步骤，与它们冲突时以它们为准。

## 1. 环境

### 1.1 工具链

| 工具               | 版本                                                                                           | 来源                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node               | 24.14.0（`engines` 要求 ≥ 24；本机 24.21.0 实测可用）                                          | `mise.toml`、`.nvmrc`                                                                                                                                    |
| pnpm               | 10.33.2；全局 pnpm 版本不同时按 `packageManager` 自动切换                                      | 根 `package.json`（本机全局 12.3.4，进入仓库后实测自动切到 10.33.2）                                                                                     |
| Git                | 任意较新版本                                                                                   | -                                                                                                                                                        |
| Docker             | 只有打 Hub 镜像包时需要：Docker Engine / Docker Desktop，或 Windows 上 WSL2 里的 Docker Engine | 见第 6 节                                                                                                                                                |
| Windows C++ 工具链 | 打包或准备 Windows 桌面 `runtime-host` 与安装辅助进程时需要（`0.0.22` 起）                     | CMake 3.31.6 + Ninja 1.12.1 + llvm-mingw `20241217`（clang 19.1.6，登记于 `.agent-runtime/toolchain/manifest.json`），或 VS 2022 C++ Build Tools + CMake |

`mise` 可选：`mise install` 一次装好固定版本的 Node 与 pnpm，并设置 `ELECTRON_MIRROR`。

非 Windows 桌面机还需 Python 3 与原生 C/C++ 工具链，macOS 使用 Xcode Command Line Tools：桌面 `postinstall` 的 `node-pty-rebuild.mjs` 会调用 `electron-rebuild`。Windows 命中随依赖提供的 `node-pty` 预编译文件时跳过本机编译，`0.0.22` 起执行 `pnpm --filter @tcode/desktop run prepare:windows-runtime-host` 与 Windows 生产打包会从 `scripts/windows-runtime-host/` 编译 `tcode-runtime-host.exe` 与 `tcode-installer-process-helper.exe`（需要 CMake + Ninja + llvm-mingw 或 VS 2022 MSVC）；`ssh2` 的可选 crypto 加速编译失败会使用库自带回退，不能把它与安装命令的最终退出状态混淆。仅重建 Computer Use Windows 插件时还需系统 .NET Framework 4.x / UI Automation，见对应发布手册。系统工具和下载缓存不属于必须加入 Git 的产品资源。

四办公查看器的MCP和UI由正式bundle自包含，生产技能调用的Python、docx/pptxgenjs等npm库、LibreOffice和字体不随四包安装。开发构建成功不等于用户端具备生产依赖；准确逐路径前置、内网离线准备及缺项检查见 [离线插件手册](./offline-plugins.md#内置办公插件的生产依赖)。正式源码还原和安装包验收不能从QA的Python、NODE_PATH、LibreOffice提取目录取得隐含依赖。

### 1.2 网络要求

开发机与打包机需要联网；TCode 与 Hub 运行时不需要。

| 阶段                     | 需要访问                                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`           | npm 仓库 `https://registry.npmjs.org`（`.npmrc`）；Electron 二进制镜像 `https://npmmirror.com/mirrors/electron/`（`mise.toml` 的 `ELECTRON_MIRROR`） |
| `pnpm bundle:desktop`    | electron-builder 辅助二进制镜像（默认 `registry.npmmirror.com`，见 `packages/desktop/scripts/bundle.mjs`）                                           |
| `prepare:remote-assets`  | 固定Node24.14官方声明与同摘要镜像、支持gzip的系统tar；不再需要xz。桌面本地构建可用 `TCODE_SKIP_REMOTE_ASSETS=1` 跳过，远端资源仍须单独交付           |
| `pnpm ... package:image` | Docker Hub（拉取基础镜像 `node:24-alpine`）                                                                                                          |

不用 `mise` 时，`pnpm install` 之前自行设置环境变量，否则 Electron 二进制会去默认源下载：

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
```

完全断网的打包机需要预先准备上述缓存，这一点没有实测。

已有匹配目标平台的 Electron 分发目录时，可给 `pnpm bundle:desktop -- --os win --arch x64` 追加 `--electron-dist <目录>`，直接复用本机分发目录，不再下载 Electron。该选项不跳过安装器、原生资源、依赖闭包或更新清单校验；其余打包工具仍需要预先准备缓存。

### 1.3 首次安装

```bash
node scripts/source-assets.mjs  # 只读检查 Git 固定资源，不依赖 node_modules
pnpm install --frozen-lockfile
pnpm bootstrap          # 构建各包并准备桌面运行时（默认不准备 remote 资源）
```

有 `mise` 时可用 `mise run bootstrap`（先装依赖再 bootstrap）。

#### 换机与纯 Git 还原

不需要复制旧机器的 `.agent-runtime`。`pnpm verify:source-assets` 校验内置内容插件、Visualize / Gen UI 四个离线库及许可证、Computer Use 原版输入和完整分发基线；bootstrap 和桌面运行时准备也会在构建前执行同一检查。资源缺失或哈希不符时先从 Git 还原，不能用旧缓存或跳过检查代替。

主锁不登记 `.agent-runtime` 中的临时 QA 项目，bootstrap 固定使用 `--frozen-lockfile`，不会在换机初始化时重新选择产品依赖。临时测试工程应独立管理依赖与锁文件；正常开发改依赖时先显式执行 `pnpm install`，审核并提交相应锁文件。

| 本地内容                                                                                                   | Git 中的处理                                                   | 换机后的来源                                                                              |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 原 `.codex-runtime/artifacts/computer-use/computer-use-0.6.5-win32-x64.zip`                                | 原字节副本作为固定依赖入库                                     | `apps/tcode-cli/dependencies/computer-use`，供真实包契约测试使用                          |
| 仓库外 `zcode-reverse/computer-use-extracted` 中打包器实际使用的资源                                       | 只归档最小原版输入与来源记录                                   | 同目录的 `*-inputs.zip`，插件打包默认自动解包；不纳入完整安装器                           |
| `visualize-plugin/skills/visualize/assets/vendor`                                                          | 保留四个离线库、四份许可及清单，修正被宽泛忽略的规则           | Git 原始文件；Windows 检出不转换换行                                                      |
| `packages/desktop/src/renderer/src/plugin-sandbox/genUiTweakRuntime.js`、`.d.ts` 与 `genUiTweakHelpers.js` | 精确例外入库；运行时持有状态，无状态辅助分离以满足文件规模门禁 | 没有对应的 `.ts` 生成入口，不能当作构建缓存排除                                           |
| `.agent-runtime/computer-use/recovered`                                                                    | 不重复入库                                                     | 客户端引用的 host / frames 已在 `packages/tcode-cua/vendor`；插件完整运行时由固定归档提供 |
| `.agent-runtime/generated`、`dist`、`out`、`bundled-*`、生成的 `libs.generated.ts` / `browser-client.mjs`  | 继续忽略                                                       | 既有构建步骤重新生成                                                                      |
| `.agent-runtime/toolchain`、npm / pnpm / Electron 缓存                                                     | 继续忽略                                                       | 安装本节固定工具链与锁文件依赖；完全断网时由打包机预备缓存                                |
| 凭据、个人配置、测试数据、截图、日志、旧安装包                                                             | 继续忽略                                                       | 不属于源码还原输入，不复制入库                                                            |

Computer Use 仍由 Hub 独立发布，桌面首装不新增自动安装。重建该 Windows 插件需要 Windows x64 自带的 .NET Framework 4.x / UI Automation；跨平台 Hub 测试直接使用真实分发基线，不要求宿主执行 Windows 二进制。详见 [computer-use-release.md](./computer-use-release.md)。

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
- **构建机解析不到 `npmmirror.com`**：0.0.19 的构建机（Windows 10）能访问 `registry.npmjs.org`、`nodejs.org` 与 `github.com`，
  访问不了 `npmmirror.com`（现象）。构建桌面安装包前把 `ELECTRON_MIRROR` 设为 `https://github.com/electron/electron/releases/download/`；
  本机 Electron 缓存里已有按这个地址存放的压缩包，因此只需下载校验用的 `SHASUMS256.txt`，缓存没有时会从 GitHub 下载压缩包。
  执行 `pnpm prepare:remote-assets` 前把 `TCODE_NODE_DIST_MIRROR` 设为 `https://nodejs.org/dist`，归档的长度与摘要仍由
  `third-party/runtime/remote-node-distributions.json` 校验，换镜像不会放宽校验。
- **随包 npm 的目录重命名偶发 `EPERM`**：`pnpm bundle:desktop` 在 `stageBundledNpm`
  （`packages/desktop/scripts/bundled-npm-assets.mjs`）把 `.npm-stage-*\complete` 改名为 `node-runtime\npm` 时，
  0.0.18 与 0.0.19 两次构建的第一次尝试都报 `EPERM: operation not permitted, rename`，原样重跑后通过
  （0.0.19：第一次尝试 150 秒失败，第二次 706 秒完成）。0.0.20 一次通过（663 秒）；0.0.21 前两次尝试分别在 293.9 秒与 151.2 秒时失败，
  第三次用 678.3 秒完成，失败后没有遗留 `.npm-stage-*` 目录。成因没有查明，怀疑是实时扫描占用了刚复制的文件，这只是推测。
  处理：确认报错确实是这一条后重跑，其他失败不要自动重试。
- **Windows `runtime-host` 编译与构建会话 `PATH` 清洗**：若打包或检查会话继承了过长或带残留工具目录的 `PATH`（例如 `.dotnet\tools`、`tcode-environment-checks`、`.work\`、`tcode-runtime-`），建议先剔除无关目录并将 `.agent-runtime/toolchain` 下的 `cmake\bin`、`ninja`、`llvm-mingw\bin` 置于 `PATH` 最前，再运行 `pnpm bundle:desktop -- --os win --arch x64` 或 `prepare:windows-runtime-host`。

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

- `pnpm dev:desktop` 使用真实数据目录（`~/.tcode`）。调试会改动数据的功能时先设置 `TCODE_DATA_BASE_DIR`，
  数据落在其下的 `.tcode/`。应用设置文件 `setting.json` 不跟随该变量，固定写在 `TCODE_DESKTOP_HOME_DIR`、`HOME`、
  `USERPROFILE` 依次取到的用户目录下的 `.tcode/v2/`（见 `packages/services/src/setting/settingService.ts`）。
  调试设置项（例如 Windows 资源管理器右键菜单开关）时同时设置 `TCODE_DESKTOP_HOME_DIR`，否则会改写真实设置。
- 让客户端连本地 Hub：启动前设置 `TCODE_BASE_URL=http://127.0.0.1:51234`。运行时环境变量优先于内置默认值
  （打包后的应用已实测；开发态同一解析函数，未单独实测）。
- Hub 的数据目录建议放在仓库外。`.gitignore` 只忽略默认位置 `apps/tcode-hub/data/`，
  放进仓库其它位置会被 Git 当成未跟踪文件。
- 改行为前先改对应 spec，再写失败的测试，最后实现；交互改动需要 E2E 场景。
- 开发与测试生成的脚本、日志、截图、临时文件、隔离数据均放在 `.agent-runtime/`；将 `TEMP`、`TMP` 指向其 `tmp/`。
  桌面打包可设置 `TCODE_DESKTOP_DIST_DIR`，Hub 镜像包可用 `--out` 指向该目录的 `artifacts/`，只保留最新版构建产物。
- 本地崩溃转储：主进程或 Chromium 子进程原生崩溃后，Crashpad 把转储写到 `~/.tcode/v2/crash/live`（Windows 在其下的
  `reports/`；设置了 `TCODE_DATA_BASE_DIR` 时位于其下的 `.tcode/v2/crash/`），下次启动归档到同级 `archive`，每份附
  `<名称>.dmp.json`，最多保留 5 份且总量不超过 100 MB。`TCODE_ARMS_RUM_ENDPOINT` 为空（默认）时由仅落盘的本地
  `crashReporter` 负责，`uploadToServer` 为 `false`，不外联；端点非空时由 ARMS 接管。启动日志含
  `remoteCrashReporterEnabled=false` 表示本地转储已开启。读取转储需要同版本 Electron 的官方符号，方法沿用
  `docs/upstream-sync-3.16.2.validation.md` 的转储分析记录；离线缺符号时只能依据异常代码（例如 `0xC0000005`）、
  转储是否存在和主日志最后一行判断（主日志同步写盘，正常退出会写 `[app-quit]`）。规格见
  `packages/desktop/src/main/desktop-crash-capture.spec.md`。

图片数量的契约与验收场景见 `packages/provider/model-image-limits.spec.md`，旧版升级见 `apps/tcode-hub/legacy-upgrade.spec.md`。图片能力协商需要同时覆盖旧客户端结构、旧缓存迁移、界面发送前检查、Agent admission、编辑重试和三种模型协议。升级测试必须使用实际旧安装包下载并重启安装，源码测试不能替代升级与数据保留证据。

## 4. 测试与静态检查

### 4.1 提交前必做

以下命令在仓库根执行，结果如实记录，不把既有失败写成通过：

| 用途            | 命令                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------- |
| 类型检查        | `pnpm typecheck`（`tsc -b`，含 `apps/tcode-hub`，Desktop仅覆盖Host）；要强制重编译见下            |
| Desktop完整类型 | `pnpm exec tsc -b packages/desktop`：Main、Host、Scheduler、Preload、Renderer                     |
| Lint            | `pnpm lint`（oxlint）：不得新增 error 与 warning，对比改动前后的输出                              |
| 格式            | `pnpm fmt:check`；只检查自己改的文件用 `pnpm exec oxfmt --check <文件...>`，修复去掉 `--check`    |
| 架构            | `pnpm architecture:check --changed`；读模块上下文 `pnpm architecture:context <module-id>`         |
| CLI 类型与 lint | `pnpm exec turbo run typecheck --cwd apps/tcode-cli` / `lint`（见 1.4，`typecheck` 加 `--force`） |
| 未使用依赖导出  | `pnpm knip`                                                                                       |

强制重编译（避开 `tsc -b` 的增量缓存）：把根 `package.json` 里 `typecheck` 脚本的项目列表接在
`pnpm exec tsc -b --force` 后面。

Electron/Main、Preload或Renderer有变更时，根类型检查之外还须执行Desktop完整图，不能用根命令通过代替。检查普通输出目录后，仍须重新生产构建再做产物验收，不与生产构建并行写同一目录。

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
- Computer Use 完整包契约测试默认读取 Git 固定的原字节 0.6.5 ZIP，以及 `manifest.json` 的真实 `distributionNext`（0.6.6）、`distributionRepair`（0.6.7）完整新包；也可用仅测试用途的 `TCODE_CUA_TEST_ARCHIVE` 显式指定完整旧包输入。测试在 `.agent-runtime/tests` 隔离解包（每份夹具约 47 MB），并在结束时自行删除这些目录：夹具由 `apps/tcode-hub/test/zipFixtures.ts` 的 `removeComputerUseFixtures` 统一清理，其余测试在各自的 `after` 或 `finally` 里清理；真实安装／升级按 0.6.5 → 0.6.6 → 0.6.7 逐级使用各自 SDK、原生文件与完整性清单一致的完整包，不再只改旧包版本元数据制造升级。下载篡改等失败用例只改隔离 Hub 副本以验证拒绝与保旧，不修改 Git 基线。历史元数据模拟记录不替代当前真实升级证据；无需准备旧机器运行目录。
- CLI 历史大文件的逐文件有限额度例外由项目所有者批准，规则与退出条件见 `docs/code-quality.spec.md`。新增文件继续使用默认 400 行上限。
- 涉及随机值、时间、并发的测试要重复运行多次再判定稳定。Hub 曾有一个测试改动签名末位字符，
  因 base64url 末位只有 4 位有效，约 1/16 的概率解码结果不变而偶发失败；已改为修改首位字符。

### 4.3 全量回归

按 Git 已跟踪加未跟踪（排除忽略）的文件枚举测试，非 UI 的 `.test.ts(x)` 每 40 个一批执行，避免命令行过长。

`packages/ui` 的源码使用 `@/` 路径别名，而别名只定义在 `packages/ui/tsconfig.json` 里。从仓库根直接运行，
含别名的测试会在加载阶段报 `Cannot find package '@/lib'`（这是测试文件没能加载，不是断言失败），
所以 UI 测试要加 `--tsconfig packages/ui/tsconfig.json` 单独运行。

JavaScript 测试同时枚举 `.test.mjs` 与 `.test.cjs`，其中包括 Computer Use 的永久 CommonJS 测试。
部分用例复用 TypeScript 夹具，也需要加载 `tsx`；仅用 `node --test` 不能把夹具中的 `.js` 引用解析到对应 `.ts` 源文件。

下面是实际使用过的 PowerShell 写法：

```powershell
$js = @(git ls-files --cached --others --exclude-standard -- "*.test.mjs" "*.test.cjs" | Where-Object { Test-Path -LiteralPath $_ } | Sort-Object -Unique)
node --import tsx --test @js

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
git ls-files -z --cached --others --exclude-standard -- '*.test.mjs' '*.test.cjs' | xargs -0 node --import tsx --test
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
   $env:TCODE_SKIP_REMOTE_ASSETS = "1"      # 本地桌面构建不重复准备远端资源；远端组件另行打包交付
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

   更新说明用 Markdown（按 `## 新功能` / `## 问题修复` 分组）。当前版本默认读取
   `packages/desktop/src/main/clientReleaseNotes.json`，与安装包内的客户端说明保持一致；不需要另传
   `--notes-file`。该参数只在明确需要覆盖时使用。纯 Hub 管理、用量统计、构建与测试记录不写进客户端说明。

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
- 已安装 Electron 应用默认只运行自身 `resources/glm/tcode.cjs`，不因工作目录处于源码仓库内而改用仓库 CLI；包内资源缺失会明确失败。开发态保留工作区入口，显式 `TCODE_AGENT_SERVER_COMMAND` 继续作为原覆盖入口。包验收需记录真实 Agent 子进程路径和 SHA-256，不能只确认安装包生成或界面能发消息。

## 6. Hub 服务端与镜像包

规格：`apps/tcode-hub/hub.spec.md`（环境变量、数据布局、HTTP 接口、镜像包）；部署与运维：`apps/tcode-hub/README.md`。

```bash
pnpm --dir apps/tcode-hub bundle          # 产出 dist/hub.mjs、dist/web 与 dist/admin
pnpm --dir apps/tcode-hub test            # 单元与契约测试（插件市场契约测试依赖 @tcode/contracts 的构建产物，见下）
pnpm exec tsc -b apps/tcode-hub apps/tcode-hub/admin-web # 类型检查（脚本 .mjs 由测试与真实运行覆盖）
pnpm --dir apps/tcode-hub package:image   # 默认 linux/arm64 镜像包
pnpm --dir apps/tcode-hub package:image --platform linux/amd64
pnpm --dir apps/tcode-hub smoke:image     # 构建机原生架构的运行时冒烟
```

- 插件市场契约测试（`test/pluginClientContract.test.ts`）经真实客户端代码运行，依赖 `@tcode/contracts` 的构建产物（被 Git 忽略）；首次运行或清理产物后，先执行 `pnpm --dir apps/tcode-cli/packages/contracts build`。Computer Use 完整包契约测试另需完整 Windows x64 包，见本手册对应测试输入的说明。
- 前置输入：`package:image` 默认由 `scripts/source-assets.mjs` 校验并复制 Git 固定的 `apps/tcode-cli/dependencies/hub-skills`，不依赖运行目录。显式 `TCODE_HUB_SKILLS_DIR` 仍支持已完成实测的其他输入，摘要与证明不符即拒绝；来源、验证范围和限制见 [offline-skills.md](./offline-skills.md)「镜像随包技能的验证记录」。`smoke:image` 使用已生成的 `dist/skills`，需先执行 `package:image`。
- 首次启动要先登记随包技能再开始监听（amd64 容器实测约 10 秒，tmpfs 与绑定挂载的耗时相当，与磁盘无关；宿主机分阶段测得两个包合计约 5.4 秒，其中 gzip 解压约 4.0 秒，其余是 JSON 解析与逐文件校验，容器内的耗时更长；重启约 1 秒），所以 `smokeChecks.mjs` 先等待 Hub 开始监听，最长 120 秒。此前的 15 秒窗口会让首个检查在较慢的机器上误判失败。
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

源码来自 ZCode（`zai-org/ZCode`），已按提交完成过 3.16.2 同步。本轮按 `upstream-sync-3.17.2.plan.md` 继续同步到固定目标提交；实现与验收状态以该计划及本轮实际记录为准，不把历史结果当作当前通过。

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

人工验收使用本任务隔离 Hub 和临时数据目录；地址、重开命令与当前状态保存在该任务记录中，不作为长期服务入口。管理令牌通过安全环境或既有受控配置提供，不写入手册、源码或报告。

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

### 9.5 管理端重做（2026-10-17）验证记录

使用 Node 24.21.0、pnpm 10.33.2 和 Windows 上的 Chrome 155.0.8059.80（Playwright）。管理端使用 React 19 与 Ant Design，固定中文、亮色，规格见 `apps/tcode-hub/admin-web/admin-ux.spec.md`。验收脚本、夹具、证据与截图都在被忽略的 `.codex-runtime`（`e2e/`、`unit/`、`evidence/hub-admin-v2/`），构建产物只保留最新版。

| 检查                              | 真实结果                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| pnpm typecheck                    | 退出码 0                                                                                                                              |
| pnpm lint                         | 0 警告、0 错误（4552 个文件）                                                                                                         |
| pnpm fmt:check                    | 退出码 0（3516 个文件）                                                                                                               |
| pnpm architecture:check --changed | 0 违规                                                                                                                                |
| pnpm knip                         | 非零，与基线一致，无新增发现                                                                                                          |
| 管理端构建门禁                    | 通过：48 个文件、1,958,436 字节；无外部主机资源、无内联脚本与样式                                                                     |
| Hub 测试                          | 227 项：219 通过、1 失败、7 取消；失败与取消的 10 条与基线逐条相同（`@tcode/contracts` 未构建、Computer Use 包输入未准备）            |
| telemetryGuard                    | 3 项通过                                                                                                                              |
| `.codex-runtime` 单元测试         | 63 项通过                                                                                                                             |
| 端到端（全新夹具，一次整体运行）  | 266 项通过、0 失败；覆盖登录、外壳、十一个页面的成功与失败路径（接口 4xx、5xx、网络中断）、抽屉与确认框、表单校验与焦点、无障碍与布局 |
| 布局体检                          | 320、390、720、960、1280、1440、1920px 共 245 个样本（每个宽度 14 个页面样本与 21 个浮层样本），0 问题                                |
| 无障碍                            | axe 规则扫描页面、状态与每一种抽屉和确认框；各类按钮悬停态对比度逐种取样；键盘遍历、焦点陷阱与还焦点；减少动态效果                    |
| 零外联                            | 每个场景结束时断言同源之外的请求、控制台错误与页面异常为 0；官方插件目录刷新与上游技能准备由路由拦截模拟，验收安全网保证没有真正发出  |

重做完成后的后续改动已逐项验证：

- 表单校验失败的字段带 `aria-invalid` 与 `aria-describedby`，提交失败后焦点移到第一个无效控件；目前用于消息撰写与模型配置的接口地址、访问密钥。
- 使用统计汇总表默认 10 列，1440px 及以上不再在表格内横向滚动；取消、缓存读 / 写、推理 Token、重试通过「列设置」增减，选择只保存在当前浏览器。
- 消息：有效期已过的失败尝试再次预览时按当前时间生成新的请求；取消、Esc 与发送成功都丢弃草稿；已清理的终端不计入「已选 N 台」；发送成功后先关闭确认框再关闭抽屉，焦点回到「新建消息」。
- 会话分享「清理过期」没有过期项时提示「没有需要清理的过期分享」。
- 悬停态：antd 默认把悬停色调浅，主按钮、链接与危险按钮悬停时文字对比度只有 2.09～3.78:1；主题改为更深的悬停色后，各页按钮、链接、开关与导航悬停取样最低 5.62:1。

未覆盖与限制：

- 没有网卡级抓包；零外联结论依据页面请求捕获与构建门禁，不能写成不存在外联。
- 只在 Windows 的 Chrome 上做浏览器验收，没有跑 Safari 与 Firefox；没有读屏软件的真人验证。
- Hub 镜像包（`package:image`）没有重新构建与冒烟，服务端只改了管理页响应的内容安全策略头；arm64 镜像包仍没有在 arm64 环境运行过。
- 官方插件目录刷新与上游技能准备没有真实执行。
- 使用统计汇总表默认列在 1280px 及以下仍在表格内横向滚动；表单字段级校验只接入上面两处，其余表单的失败原因显示在抽屉顶部提示里。
- 管理端体积增大：48 个文件、1,958,436 字节（旧版 6 个文件、476,312 字节），其中 ECharts 535,807 字节只在使用统计页按需加载。

### 9.6 管理端第二轮（概览、模型配置、批量上传、终端清理）验证记录

范围：概览改为运营看板；模型配置按系列与思考写法重构为可视化编辑；更新源支持一次选择多个文件批量上传；终端管理支持删除、清理长期离线终端与同 IP 标记。
规格见 `apps/tcode-hub/admin-web/admin-ux.spec.md`、`apps/tcode-hub/hub.spec.md` 与 `apps/tcode-hub/model-parameters.spec.md`。环境与 9.5 相同（Node 24.21.0、pnpm 10.33.2、Windows 上的 Chrome 155.0.8059.80）；客户端（`packages/*`、`apps/tcode-cli`）没有改动。

| 检查                              | 真实结果                                                                                                                                                                                                                                                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pnpm typecheck                    | 退出码 0；Hub 与管理端两个工程另用 `tsc -b --force` 完整重编，退出码 0                                                                                                                                                                                                                                                      |
| pnpm lint                         | 0 警告、0 错误（4592 个文件）                                                                                                                                                                                                                                                                                               |
| pnpm fmt:check                    | 退出码 0（3562 个文件）                                                                                                                                                                                                                                                                                                     |
| pnpm architecture:check --changed | 0 违规                                                                                                                                                                                                                                                                                                                      |
| pnpm knip                         | 非零（全仓历史发现 2343 项）。Hub 相关的 16 个文件中 12 个来自改动之前就存在的代码；另 4 项只被 `.codex-runtime` 测试引用（`resolveModelsUrl`、`SERIES_FAMILIES`、`identifyThinkingStyle`、`AttentionInput`），本轮新增的其余导出已收回                                                                                     |
| 管理端构建门禁                    | 通过：62 个文件、2,239,190 字节；无外部主机资源、无内联脚本与样式。ECharts 535,807 字节仍按需加载；客户端内置规则文件 `config/provider/tcode-builtin.json`（157,522 字节）作为带哈希的静态资源，首次进入模型配置时才加载                                                                                                    |
| Hub 测试                          | 当时 237 项：236 通过、1 失败。构建 `@tcode/contracts` 后插件市场契约的 7 个用例通过；Computer Use 完整包测试因该机没有历史 ZIP 输入而报 `ENOENT`。`@tcode/tcode-cua` 是加载已安装插件并校验资源的客户端适配，不是完整原生包。固定原版输入与真实分发基线现已纳入 Git，新设备还原步骤见第 1.3 节；旧记录不替代修复后的复验。 |
| 守卫测试                          | `telemetryGuard` 与 `tcodeEndpoint` 共 9 项通过                                                                                                                                                                                                                                                                             |
| `.codex-runtime` 单元测试         | 管理端与 `.codex-runtime/unit` 共 283 项通过；覆盖内置规则解析与识别、参数差异、系列与思考写法目录及预览、概览聚合与待处理规则、批量上传分类与顺序、终端筛选与删除、上游探测的地址与结果分类                                                                                                                                |
| 端到端（全新夹具，一次整体运行）  | 336 项通过、0 失败，用时 1569 秒：模型配置 49、消息 31、布局 28、概览 26、场景 25、终端 25、无障碍 24、更新源 24、技能 20、客户端配置 19、插件 19、使用统计 17、分享 13、登录 8、外壳 8                                                                                                                                     |
| 布局体检                          | 320、390、720、960、1280、1440、1920px 共 294 个样本（每个宽度 14 个页面样本与 28 个浮层样本；检查项含页面溢出、文字截断、单元格压列、短记号拆行、点击目标与浮层落点），0 问题                                                                                                                                              |
| 零外联                            | 每个场景结束时断言同源之外的请求、控制台错误与页面异常为 0；上游探测只指向本机回环的模拟上游，没有向任何真实模型服务发过请求                                                                                                                                                                                                |

本轮发现并修复的问题：

- 系统要求减少动态效果时，下拉面板被摆到视口之外、无法点选，第一次 Esc 也被吞掉。根因是全局把过渡时长压成 0.01ms：时长非零的过渡仍会启动，而弹层先把位置设为 0 再读取位置，读到的是过渡起点。改为在根部 `ConfigProvider` 用 `motion` 令牌整体关闭组件动画，自写样式的时长取 `0s`；新增场景在默认与减少动态效果两种模式下检查面板紧贴选择框、完整落在视口内、Esc 只关闭面板。
- 危险色文字落在选中行与悬停行上的对比度只有 4.3:1，改为 `#b91c1c`（悬停 `#991b1b`），各底色上不低于 4.5:1；概览指标单位与排行序号改用三级文字色。
- 批量上传进行中或已有文件上传成功后仍可更换目标目录，会让同一次发版的文件分散在不同目录；此时目录与新目录名称锁定。
- 终端表格「架构」列宽 62px，小于「arm64」的文字宽度加内边距（约 65px），在 320 至 1440px 下被拆成「arm6 / 4」两行。列宽改为 72px、版本列改为 76px，系统、最近连接与首次登记各让出 2、8、8px，表格最小宽度仍为 1156px；最近连接与首次登记在 1440px 及更窄时，日期与时间统一折成两行，不再因日期位数不同而有的行折行、有的行不折。布局体检新增「短记号被拆成多行」检查（不超过 15 个字符的西文记号不得在中间换行），修复前在 320、390、720、960、1280、1440px 六个宽度复现，修复后全部宽度 0 问题。
- 验收脚本同步修正两处误报：只给读屏软件的 `.sr-only` 文字不参与截断测量；无头 Chrome 里 Tab 到最后一个控件后焦点回到第一个控件，按回绕判定遍历完成。

未覆盖与限制：

- 没有网卡级抓包；零外联结论依据页面请求捕获与构建门禁，不能写成不存在外联。上游探测由 Hub 发出，浏览器侧只能看到同源接口；探测结果反映 Hub 所在网络，不代表终端网络。
- 只在 Windows 的 Chrome 上做浏览器验收；概览按内容区宽度排版使用容器查询，要求 Chrome 105、Safari 16、Firefox 110 及以上，没有在 Safari 与 Firefox 上验证。
- 自建推理服务（vLLM、SGLang）下 Qwen3.5、Qwen3.8、GLM-5、DeepSeek V4 的思考写法沿用上一代同类模型的约定，界面会注明尚未验证，没有在真实服务上核对。
- 镜像包：Hub 版本升至 0.2.0（`apps/tcode-hub/package.json`，与客户端、桌面版本独立管理）。`package:image` 已用 `.codex-runtime/skills-verified` 里的两个技能包重新生成 linux/amd64 与 linux/arm64 两个包，输出在 `.codex-runtime/artifacts/hub-image/`，该目录只保留这一版；静态自检均通过（应用文件 3,943 个与 `dist` 逐文件一致、9 层）。amd64 包 134.4 MB，SHA-256 `200c947131ad3585f9eb8e4dd82e7cbd4d1dc190ce91d0750c9de059ac4c45db`，node 的 ELF `e_machine` 为 62；arm64 包 134.2 MB，SHA-256 `781fbee6e8a6227147c470df58b10e8b6c69f0df9c918b1871142c365f4aa233`，`e_machine` 为 183。构建 arm64 包时 Docker 从 Docker Hub 取得了 `node:24-alpine` 的 arm64 变体（约 238 MB，现留在 WSL 的镜像库里）。
- amd64 运行时：升到 0.2.0 后重新执行 `smoke:image`，15 项检查（重启前 11 项、重启后 4 项）加容器 `healthy` 全部通过。另外在升版本号之前、源码相同的 0.1.0 包上，从产出的 `image.tar` 载入镜像，在容器内执行了 16 项功能检查，全部通过且容器日志没有警告与错误：随包两个技能的客户端列表、大小、下载摘要与随包文件一致，管理端显示已发布且待发布为空；同一安装标识多次上报只有一条记录且同机多个标识共用来源 IP；凭据不匹配被拒绝（403）；在线终端不能删除（409）；超过 45 秒无心跳转为离线；删除预览与实际数量一致并同时删除用量明细；清理长期离线终端的预览与实际一致、近期终端不在范围内；上游探测取回模型列表且只向上游发一次 GET、响应不回显 Key，404、重定向（不跟随）、端口未监听分别归类，非法地址返回 400；下架后重启不恢复，只作为待发布版本保留，可重新发布且下载内容仍一致，未确认验证的发布请求被拒绝。这些检查脚本放在 `.codex-runtime/tmp`，没有进入仓库。
- 升级与回滚演练（WSL amd64，隔离目录、随机管理令牌，演练前后没有残留的 `tcode-hub` 容器、镜像与网络）：用 0.1.0 包首次部署并写入一个配置项，再换成 0.2.0 包——停止服务、备份 `data/`、给旧镜像加 `previous` 标签、载入新包、`docker compose up -d`。容器被重新创建并换用新镜像，管理概览显示的 Hub 版本由 0.1.0 变为 0.2.0，写入的配置项保留，日志没有 error；随后停止服务、把 `data/` 还原为备份、用 `TCODE_HUB_IMAGE=tcode-hub:previous` 启动，版本回到 0.1.0，配置项仍在。限制：两个包出自同一份源码，只有版本号不同，演练验证的是升级与回滚的操作流程，不能证明跨代码版本的数据兼容；没有用生产数据演练；arm64 没有演练。演练脚本放在 `.codex-runtime/tmp`，没有进入仓库。
- 冒烟的一次失败与修复：第一次 `smoke:image` 有 5 项失败（`fetch failed`），之后两次全部通过。根因是首次启动要先登记随包技能（约 10 秒）再开始监听，而检查脚本只等 15 秒。把容器限制为 0.4 核可以复现同样的失败形态：修改前的脚本 11 项中失败 10 项，修改后的脚本全部通过（Hub 41 秒后才开始监听）。检查脚本的等待上限改为 120 秒。第一次失败时 Hub 为什么比平常慢（此后 4 次实测 9.7 至 11 秒），原因没有确认。
- arm64 没有在 arm64 环境运行过，其运行时行为由「amd64 冒烟 + 静态自检」推断。ARM 机器上的首次启动耗时没有实测，可能长于 10 秒。
- 随包技能的当前固定输入来自 Hub 真实已发布包：Archify 3.0.1（`7f483b61e8f68d0d5c3219d2c943c5381c8db0b1`）及 UI UX Pro Max 1.0.0-50d8a7de0900（`50d8a7de0900119855614541f15a1a616691eb33`）。包、许可证、来源及由实际输出生成的验证记录在 `apps/tcode-cli/dependencies/hub-skills`，新设备只从 Git 还原。独立来源比对、随包 Node/Python 的三十项 Archify 生成检查与十六项 UI UX 检索均已执行，原文件未改；标准网络入口拒绝且未观察到连接尝试。这不等同网卡断网、Archify browser-check 或客户端完整安装维护通过，详见 [offline-skills.md](./offline-skills.md)。旧记录中的其他准备版本和运行目录不能作为当前镜像输入。
- 模型配置抽屉保存中，原生按钮、折叠头与分段控件不受表单整体禁用约束，仍可操作；没有做整体锁定，因为统一加 `inert` 会带来焦点恢复风险。
- 终端「清理长期离线终端」「删除」只在 Hub 数据库内操作，已删除终端的客户端下一次心跳会重新登记；这是预期行为，不是失败。
- 概览「较昨日」涨幅在昨日请求极少时会出现很大的百分比（例如 123456600%），按实际数据显示，没有封顶。

### 9.7 桌面 0.0.19 与 Hub 0.3.0 发版验证记录（2026-11-11）

范围：桌面 0.0.19 的 Windows x64 安装包与四个远端平台的运行组件，以及 Hub 0.3.0 的 linux/amd64、linux/arm64 镜像包。桌面 0.0.19 只在本机构建和验证，没有上传更新服务器，已被 0.0.20 取代（见 9.8）；Hub 0.3.0 的两个镜像包已被 0.3.1 取代（见 9.9）。
基线提交 `39797ed3`，本节描述的版本号、规格与文档改动已在其后提交。环境：Windows 10、PowerShell 7、Node 24.21.0（仓库固定 24.14.0）、pnpm 10.33.2；
Hub 镜像在 WSL2（Docker 29.8.0、Compose 5.5.1）里构建与运行。验证脚本与少量证据摘要保留在被忽略的 `.agent-runtime/release-0.0.19`，没有入库；
夹具、运行目录、原始日志和 WSL 里的演练数据在验证结束后已逐个文件清理，WSL 的镜像、容器、数据卷、网络与构建缓存记录数与发版前的快照一致。

产物（桌面产物输出到独立目录，没有覆盖 `packages/desktop/dist` 里 0.0.18 的安装包，它是回退与差分更新的基线）：

- `.agent-runtime/artifacts/desktop-0.0.19/TCode-0.0.19-win-x64.exe`：197,282,612 字节，SHA-512（base64）
  `LUXjMieUMD+q0urrPToc/Wtlp1GPQmyAXDHD11wkNeGHr2GbHuVVtOppGnqtrz9ke4OvnPSmeCPazb1X1q8ycw==`，
  SHA-256 `8a37df7515bc0df164d5a85e17dd2e6744b20945dc13b4729752c09dca6d34f7`；同目录 `.blockmap` 206,601 字节，`latest.yml` 1,601 字节。
  以 `TCODE_ENV=production`、`TCODE_SKIP_REMOTE_ASSETS=1` 构建。
- `apps/tcode-hub/dist/release/tcode-hub-0.3.0-linux-amd64.tar.gz`：137,475,857 字节，SHA-256 `e779e0eff0ff8a5ec0f4a0d3326d2bb475ebaf5362da9759f519f22e798f8542`。
- `apps/tcode-hub/dist/release/tcode-hub-0.3.0-linux-arm64.tar.gz`：137,233,908 字节，SHA-256 `b2a0dcd6661f5e4bb19c3ce32d0023b070f820d064732f86ce9b06ab7efe9b5e`。
- `packages/desktop/mock-cdn/releases/0.0.19/manifest-<platform>.json`（四个平台）与 `mock-cdn/components/`：相对 0.0.18 新增 8 个组件文件
  （四个平台各一个 glm 与 server-bundle 归档），共 81.1 MB，其余组件沿用 0.0.18 的内容寻址归档。

| 检查                                           | 真实结果                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pnpm typecheck                                 | 退出码 0（增量构建，用时 2.6 秒，没有加 `--force`）                                                                                                                                                                                                               |
| pnpm lint                                      | 0 警告、0 错误（5,317 个文件）                                                                                                                                                                                                                                    |
| pnpm architecture:check --changed              | 0 违规                                                                                                                                                                                                                                                            |
| Hub 版本独立性测试                             | `test/hubIndependentVersion.test.ts` 1 项通过                                                                                                                                                                                                                     |
| 安装包与更新清单                               | 大小与 SHA-512 同 `latest.yml`；`resources/app-update.yml` 为 generic 源 `http://192.168.9.164:51234/`；安装包与 `TCode.exe` 的产品名是 TCode、版本 0.0.19（不是 `TCode Preview`）；Authenticode 状态为未签名                                                     |
| 安装包内容（只读检查 `app.asar` 与随包 Agent） | 版本 0.0.19；主进程含「在TCode中打开」「Open in TCode」与 `TCODE_SKIP_SYSTEM_INTEGRATION`，渲染进程含「在TCode中打开」与「显示更多」；随包 Agent `tcode.cjs`（17,209,788 字节）与 `bundled-agents` 源文件逐字节一致，含 `X-TCode-Session-Id` 与 `X-TCode-Project` |
| 远端运行组件                                   | 四个平台的 manifest 版本与平台正确，24 个组件按 manifest 逐个核对 SHA-256，0 个问题                                                                                                                                                                               |
| Hub 镜像包                                     | 两个包由 `package:image` 生成，`.sha256` 与实际一致；amd64 包经 `smoke:image` 的 15 项检查（重启前 11 项、重启后 4 项）加容器 `healthy` 全部通过                                                                                                                  |

Hub 升级与回滚演练（WSL2 amd64，部署目录与数据放在 ext4 的 `/var/tmp` 下，`/mnt/c` 上的 SQLite 慢约 17 倍，不能用来演练；随机管理令牌）：

1. 用旧镜像 `tcode-hub:0.2.2` 启动，9.1 秒内 `healthy`；通过旧版的用量上报接口写入 400,000 行用量明细（60 个终端、4,000 个批次，0 个失败，用时 152 秒，数据是合成的），数据库 `user_version` 为 12。
2. 升级：停止服务 1.6 秒，`load-image.sh` 载入新镜像，换用新 `compose.yaml`（相比旧版只新增日志轮转配置），`docker compose up -d`。从 `up` 到 `healthy` 共 9.9 秒，整个升级窗口 20.2 秒。
3. 升级后：Hub 版本 0.3.0，`user_version` 由 12 变为 13；用量明细 400,000 行与 60 个终端全部保留，新增的按日汇总表 35,921 行，请求数合计 400,000，与明细一致；配置项保留；用量接口的输出与升级前逐字节一致；`doctor` 退出码 0；日志没有 warn 与 error；日志轮转为单文件 20 MB、保留 5 个；数据目录 328,164 KiB。
4. 回滚：停止服务，把 `data/` 还原为升级前的备份，设置 `TCODE_HUB_IMAGE=tcode-hub:0.2.2` 启动，0.8 秒内 `healthy`；版本回到 0.2.2，`user_version` 回到 12，明细仍是 400,000 行，用量接口的输出与最初逐字节一致。

耗时预算与统计查询的实测见 `apps/tcode-hub/hub.spec.md` 的「性能与资源预算」，演练里的耗时只说明升级操作本身。

零外联验证按 [egress-verification.md](./egress-verification.md) 对 `win-unpacked` 目录（与安装包同一次构建的输出）运行。每次运行都使用独立的应用名、`userData`、用户目录与 `TCODE_HOME`，
设置 `TCODE_SKIP_SYSTEM_INTEGRATION=1`，`TCODE_BASE_URL` 指向本机 Hub 桩（或没有监听的回环端口），并在确认隔离目录里出现本次运行的数据后才开始操作；
同时使用 `--host-resolver-rules`、`--log-net-log`、指向只记录不转发的捕获代理的环境代理，以及 250 毫秒一轮的进程树连接采样。

| 运行                                    | 场景                                                                                                                                                    | 结果                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 完整清单（Hub 桩可达，188 秒）          | 启动并确认 0.0.19 更新说明、空闲 90 秒、常规页四个联网相关开关的默认状态、逐页打开 20 个设置页、插件页入口、帮助 → 检查更新、尝试打开内置终端、正常退出 | 30 步全部完成                                                                                                                                                     |
| Hub 不可达（101 秒）                    | `TCODE_BASE_URL` 指向本机没有监听的端口；启动、空闲 45 秒、插件与使用统计页、插件市场                                                                   | 11 步中 10 步完成；「检查更新」失败：驱动在插件市场视图里找不到标题栏的帮助按钮，是驱动的问题。该步骤在下一行的运行里补测通过，Hub 不可达时的手动检查更新没有补测 |
| 插件市场与检查更新（Hub 桩可达，41 秒） | 启动、浏览插件、帮助 → 检查更新                                                                                                                         | 9 步全部完成                                                                                                                                                      |
| 正向对照                                | 在被测主进程里用 Node 的 `net` 连接文档保留地址 `192.0.2.1:80` 并保持 4 秒                                                                              | 采样记录到 `TCode.exe → 192.0.2.1:80`（Established）；此前连接建立后立即关闭的一次对照没有被采样看到                                                              |

三次业务运行的判定依据相互补位：

- 连接采样：被测进程树（`TCode.exe` 主进程、GPU、渲染、网络服务子进程、`crashpad-handler`，以及后代进程 `git.exe`、`conhost.exe`、`powershell.exe`）没有任何非回环的 TCP 连接记录。
- 捕获代理：只有启动记录，没有收到任何请求。
- NetLog：URL 请求只指向 `127.0.0.1` 的 Hub 桩（或没有监听的端口），以及自动更新检查对 Hub 默认地址的 `GET http://192.168.9.164:51234/latest.yml`（被解析规则改写为 `~NOTFOUND:51234`，每次运行 1 至 2 次）；另有 6 至 7 条 `~NOTFOUND:80` 解析记录，属于 Chromium 的代理自动发现，见 [egress-verification.md](./egress-verification.md) 第 7 节，不算业务地址。
- Hub 桩：完整清单运行共收到 28 个请求（19 次控制同步、7 次客户端配置、1 次场景、1 次插件市场清单），都是设计内的路径，没有审计或外部遥测类路径。

未覆盖与限制：

- 没有执行 NSIS 安装、覆盖 0.0.18 的升级与卸载；运行验证用的是 `win-unpacked` 目录，不是安装后的目录。安装包未签名，放行方式见 [user-guide.md](./user-guide.md) 第 2 节。
- arm64 镜像包没有在 arm64 环境运行过。amd64 演练在 WSL2 上用合成的 40 万行用量数据完成，没有用生产数据，也没有在目标服务器上实测；演练的 20.2 秒升级窗口不能当作生产值，数据量、磁盘与 CPU 不同会改变迁移耗时。
- 零外联验证没有网卡级抓包。连接采样一轮 250 毫秒，毫秒级的短连接可能漏掉：正向对照里建立后立即关闭的连接就没有被看到。本机到 `192.0.2.1:80`（文档保留地址）的握手在 1 毫秒内完成，说明本机网络路径会本地应答握手，原因没有查明，所以「Established」只代表本机视角。
- 验证环境没有配置模型，因此模型对话、受管模型的会话与项目请求头、用量上报、会话分享、联网工具开启后的联网和 MCP 联网都没有覆盖。随包 Agent 含 `X-TCode-Session-Id` 与 `X-TCode-Project`，但没有经真实 Hub 受管模型发起对话核对请求头；网关侧需要对 `X-TCode-Project` 做 `decodeURIComponent`。
- 资源管理器右键菜单开关没有作为验收项在隔离环境里验证，点击它会写入真实用户的 `HKCU\Software\Classes`。上表三次业务运行在启动前、空闲期间和退出前后用只读 `reg query` 核对，两个菜单项始终不存在。早期一次运行的驱动误点了该开关，菜单项在约 4 秒内被写入又删除，事后两个键都不存在，说明打包产物里开关的写入与移除可用，但这不是有计划的验收，也没有验证资源管理器里的实际显示与启动行为。
- 没有触碰生产 Hub；Hub 默认地址 `192.168.9.164:51234` 只在 NetLog 里作为被拦截的更新检查目标出现。

### 9.8 桌面 0.0.20 发版验证记录（2026-11-11）

范围：桌面 0.0.20 的 Windows x64 安装包与四个远端平台的运行组件。0.0.19 只在本机构建和验证，没有上传更新服务器，已有客户端会从 0.0.18 直接升级到 0.0.20，
所以 0.0.20 的更新说明按 0.0.18 到 0.0.20 的实际差异编写：保留 0.0.19 列出的新功能、问题修复和「使用条件」，再加入草稿首发后右侧面板交接的修复（规则见 `packages/ui/src/app-shell/draftSidePaneHandover.spec.md`）。
Hub 沿用 9.7 的 0.3.0 镜像包：本次没有 Hub 源码改动，Hub 也不依赖 `@tcode/ui`，两个包的 SHA-256 与 `.sha256` 文件重新核对一致。

验证对象是草稿面板交接修复提交之后的源码，加上本次的版本号（仓库根与 `packages/desktop` 的 `package.json`）、`clientReleaseNotes.json` 与发版规格改动。
环境同 9.7：Windows 10、PowerShell 7、Node 24.21.0（仓库固定 24.14.0）、pnpm 10.33.2。验证脚本与少量证据摘要（各次运行的结果、连接采样、代理记录、NetLog 汇总与注册表只读快照）保留在被忽略的 `.agent-runtime/release-0.0.20`，没有入库；
复测用的运行目录、用户数据、截图、NetLog 原文和面板交接的修复验证包在验证结束后已逐个文件清理。

产物（输出到独立目录，没有覆盖 `packages/desktop/dist` 里 0.0.18 的安装包，也没有覆盖本机 0.0.19 的目录，二者都不上传）：

- `.agent-runtime/artifacts/desktop-0.0.20-release/TCode-0.0.20-win-x64.exe`：197,268,084 字节，SHA-512（base64）
  `tw2hJIPMSj+0x2o8Uv2mz/ie6IBSGAeMXJfFvioQsCSPA6gWyxSTUGp7itYf2ZjmGeqdtjp4Srq7tnfpXLe5eA==`，
  SHA-256 `f032c685fb22913ac99ea0e7c47ada23e3bfa91fbd9f31edad8e551b3e79505b`；同目录 `.blockmap` 206,986 字节（SHA-256 `df10c9f5f635f9162035bd7ce201ae53420143ad2e11d7f59e32dd879bc4647a`），
  `latest.yml` 与 `preview.yml` 各 1,817 字节、内容一致（SHA-256 `0b520ffc1c6dd66e963b935c2bb4920ea37ca2a33c62ff62d8dae3f4d0559c45`）。
  以 `TCODE_ENV=production`、`TCODE_SKIP_REMOTE_ASSETS=1` 构建（`pnpm bundle:desktop -- --os win --arch x64`），一次通过，用时 663 秒；验证用的 `win-unpacked` 在 `.agent-runtime/artifacts/desktop-0.0.20`。
- `apps/tcode-hub/dist/release/tcode-hub-0.3.0-linux-amd64.tar.gz`（137,475,857 字节）与 `tcode-hub-0.3.0-linux-arm64.tar.gz`（137,233,908 字节）：与 9.7 记录的 SHA-256 相同，即 `e779e0eff0ff8a5ec0f4a0d3326d2bb475ebaf5362da9759f519f22e798f8542` 与 `b2a0dcd6661f5e4bb19c3ce32d0023b070f820d064732f86ce9b06ab7efe9b5e`。
- `packages/desktop/mock-cdn/releases/0.0.20/manifest-<platform>.json`（四个平台）与 `mock-cdn/components/`：相对 0.0.18 新增 8 个组件文件
  （四个平台各一个 glm 与 server-bundle 归档），共 81.1 MB，其余组件沿用 0.0.18 的内容寻址归档。`mock-cdn/releases/0.0.19` 是本机 0.0.19 的清单，不上传。

| 检查                                           | 真实结果                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工作区基线                                     | `check-workspace-freshness.mjs --no-fetch`：与 `origin/main` 的差异为领先 2、落后 0；没有执行 `git fetch`，只代表上次同步后的本地视图                                                                                                                                                                                                                                                                                                 |
| pnpm typecheck                                 | 退出码 0（增量构建，没有加 `--force`，用时 1 秒）                                                                                                                                                                                                                                                                                                                                                                                     |
| 完整桌面类型检查                               | `pnpm exec tsc -b --force packages/desktop`：退出码 0，用时 101.4 秒；先于生产构建执行                                                                                                                                                                                                                                                                                                                                                |
| pnpm lint                                      | 0 警告、0 错误（5,319 个文件）                                                                                                                                                                                                                                                                                                                                                                                                        |
| pnpm architecture:check --changed              | 0 违规，基线 0，新增 0                                                                                                                                                                                                                                                                                                                                                                                                                |
| pnpm verify:source-assets                      | 通过                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 发版脚本测试                                   | `collect-release-assets`、`update-feed`、`serve-update-feed` 三个测试文件共 32 项通过                                                                                                                                                                                                                                                                                                                                                 |
| 安装包与更新清单                               | 大小与 SHA-512 同 `latest.yml`；`resources/app-update.yml` 为 generic 源 `http://192.168.9.164:51234/`；安装包与 `TCode.exe` 的产品名是 TCode、版本 0.0.20（不是 `TCode Preview`）；Authenticode 状态为未签名；`latest.yml` 的更新说明与 `clientReleaseNotes.json` 一致                                                                                                                                                               |
| 安装包内容（只读检查 `app.asar` 与随包 Agent） | 版本 0.0.20；主进程含「在TCode中打开」「Open in TCode」`TCODE_SKIP_SYSTEM_INTEGRATION` 与新的更新说明；渲染进程含「在TCode中打开」「显示更多」，以及面板交接的 `markDraftSidePaneHandover`、`clearDraftSidePaneHandover`、`draftSidePaneHandoverSessionId`、`mainScopeSessionId`；随包 Agent `tcode.cjs`（17,209,788 字节）与 `bundled-agents` 源文件、与 0.0.19 包里的文件均逐字节一致，含 `X-TCode-Session-Id` 与 `X-TCode-Project` |
| 与本机 0.0.19 包对比                           | `win-unpacked` 的 2,494 个文件中 2,492 个逐字节一致，只有 `resources/app.asar` 与 `TCode.exe` 不同；`app.asar` 的 33,553 个条目中 33,506 个内容一致，13 个内容不同，另有 34 个带内容哈希的文件名在两个包里各不相同                                                                                                                                                                                                                    |
| 安装包载荷（用 7-Zip 只读解包）                | NSIS 安装包里的 `app-64.7z` 含 2,494 个文件，路径、大小与 CRC32 同 `win-unpacked` 逐项一致（3 个空文件只比较大小）。这只说明安装包载荷与已验证的目录相同，不是安装验证                                                                                                                                                                                                                                                                |
| 远端运行组件                                   | 四个平台的 manifest 版本与平台正确，24 个组件按 manifest 逐个核对 SHA-256，0 个问题；相对 0.0.19 的清单只有四个 `server-bundle` 因版本串变化换成新归档                                                                                                                                                                                                                                                                                |
| Hub 镜像包                                     | 两个包的 SHA-256 与 `.sha256` 文件一致；本次没有重新构建，也没有重新做冒烟                                                                                                                                                                                                                                                                                                                                                            |
| 改动文件的格式检查                             | 版本号、更新说明、发版规格与本手册，`oxfmt --check` 全部符合格式                                                                                                                                                                                                                                                                                                                                                                      |

草稿首发后的面板交接，在 0.0.20 的 `win-unpacked` 上用真实客户端复测（Playwright 驱动打包后的 Electron；本机模型桩与本机页面桩，独立的应用名、`userData`、用户目录与 `TCODE_HOME`，`TCODE_SKIP_SYSTEM_INTEGRATION=1`；
浏览器标签加载本机页面桩，用来宾列表与页面心跳判断页面没有被重载或销毁）。五个场景共 105 项检查全部通过，没有失败：

| 场景                               | 内容                                                                                                           | 结果        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------- |
| 项目草稿里打开浏览器并加载页面     | 发送后面板保持展开、标签与来宾不变、页面未重载且仍有心跳；收起再展开；新建会话的面板为空；回到原会话；关闭标签 | 24 项，通过 |
| 先收起面板再发送                   | 发送后面板保持收起，再打开后标签、来宾与页面状态不变；其余同上                                                 | 24 项，通过 |
| 项目草稿里两个浏览器标签           | 两个标签在发送后都保留；逐个关闭标签，关闭一个时另一个保持存活；其余同第一行                                   | 27 项，通过 |
| 无项目的对话草稿里打开浏览器       | 在「任务」分区的无项目对话草稿里执行与第一行相同的流程                                                         | 24 项，通过 |
| 草稿里不开面板，会话里再打开浏览器 | 常规路径回归：发送后面板保持收起，会话里正常打开浏览器，新建会话为空，回到原会话标签仍在，关闭后来宾被销毁     | 6 项，通过  |

第一轮在中午运行，五个场景都在「进入新草稿」这一步等待超时，没有走到后面的检查：驱动只匹配上午的空草稿问候语，而问候语随时段变化（`chat.empty.greeting.*`），是驱动的缺陷，不是产品行为。
驱动改为匹配全部时段的问候语后整组重跑，得到上表结果；第一轮的汇总保留在 `.agent-runtime/release-0.0.20/final-verification.status.txt`。

零外联验证按 [egress-verification.md](./egress-verification.md) 对同一个 `win-unpacked` 运行，隔离方式与 9.7 相同：独立的应用名、`userData`、用户目录与 `TCODE_HOME`，`TCODE_SKIP_SYSTEM_INTEGRATION=1`，
`TCODE_BASE_URL` 指向本机 Hub 桩（或没有监听的回环端口），确认隔离目录里出现本次运行的数据后才开始操作；同时使用 `--host-resolver-rules`、`--log-net-log`、指向只记录不转发的捕获代理的环境代理，以及 250 毫秒一轮的进程树连接采样。

| 运行                                    | 场景                                                                                                                                                    | 结果                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 完整清单（Hub 桩可达，194 秒）          | 启动并确认 0.0.20 更新说明、空闲 90 秒、常规页四个联网相关开关的默认状态、逐页打开 20 个设置页、插件页入口、帮助 → 检查更新、尝试打开内置终端、正常退出 | 30 步全部完成                                                                      |
| Hub 不可达（82 秒）                     | `TCODE_BASE_URL` 指向本机没有监听的端口；启动、空闲 45 秒、插件与使用统计页、插件市场、帮助 → 检查更新                                                  | 11 步全部完成；「检查更新」只点击并等待 8 秒，没有断言界面上的提示内容             |
| 插件市场与检查更新（Hub 桩可达，41 秒） | 启动、浏览插件、帮助 → 检查更新                                                                                                                         | 9 步全部完成                                                                       |
| 正向对照                                | 在被测主进程里用 Node 的 `net` 连接文档保留地址 `192.0.2.1:80` 并保持 4 秒                                                                              | 采样记录到 `TCode.exe → 192.0.2.1:80`（Established），说明采样能看到被测进程的外连 |

三次业务运行加五个面板交接场景的判定依据相互补位：

- 连接采样：被测进程树（`TCode.exe` 主进程、GPU、渲染、网络服务子进程、`crashpad-handler`，以及后代进程 `powershell.exe`、`conhost.exe`，插件运行里还有 `git.exe`）没有任何非回环的 TCP 连接记录。
- 捕获代理：只有启动记录，没有收到任何请求。
- NetLog：URL 请求只指向 `127.0.0.1` 的 Hub 桩（或没有监听的端口、页面桩），以及自动更新检查对 Hub 默认地址的 `GET http://192.168.9.164:51234/latest.yml`（被解析规则改写为 `~NOTFOUND:51234`，每次业务运行 2 次）；另有 6 至 7 条 `~NOTFOUND:80` 解析记录，属于 Chromium 的代理自动发现，见 [egress-verification.md](./egress-verification.md) 第 7 节，不算业务地址。
- Hub 桩：完整清单运行共收到 30 个请求（20 次控制同步、8 次客户端配置、1 次场景、1 次插件市场清单），插件运行共 11 个，都是设计内的路径，没有审计或外部遥测类路径。
- 注册表：三次业务运行在启动前、空闲期间和退出前后用只读 `reg query` 核对，两个资源管理器菜单项（`Directory`、`Drive` 下的 `TCode.OpenInTCode`）始终不存在；面板交接复测与零外联验证两部分前后的只读快照（菜单键、`tcode` 协议键与 Uninstall 子键名）逐行一致。本次没有点击会写注册表的开关。

未覆盖与限制：

- 没有执行 NSIS 安装、覆盖 0.0.18 的升级与卸载；运行验证用的是 `win-unpacked` 目录，不是安装后的目录，安装包只做了载荷与该目录的文件级比对。安装脚本、快捷方式、卸载登记和旧版本覆盖都没有验证，也没有在真实的 0.0.18 客户端上走过「检查更新、下载、重启安装」。安装包未签名，放行方式见 [user-guide.md](./user-guide.md) 第 2 节。
- 远端运行组件只核对了 manifest 与 SHA-256，没有部署到真实的 WSL、Docker 或 SSH 目标上运行。
- arm64 镜像包没有在 arm64 环境运行过；Hub 0.3.0 的两个包本次没有重新构建，沿用 9.7 的包。
- 面板交接的复测使用本机模型桩与页面桩，没有接真实模型与真实网站。浏览器以外的标签类型（文件预览等）只有单元测试，没有真实客户端覆盖；交接后页面归属对 Agent 浏览器工具的影响来自代码推断，没有真实运行；
  从草稿标签里弹出的窗口按「未限定」处理，是此前就有的行为，本次没有改变；Web 与手机远控、远程工作区以及 macOS、Linux 没有验证，也没有逐帧检查面板切换时的闪烁。
- 草稿首发后面板被收起、标签丢失的问题，在 0.0.18 中已经存在，这是按源码对比得到的判断：侧栏所有者与草稿首发的相关代码自 0.0.18 起没有变化，没有实际运行过 0.0.18。
- 零外联验证没有网卡级抓包。连接采样一轮 250 毫秒，毫秒级的短连接可能漏掉；本机到 `192.0.2.1:80`（文档保留地址）的握手很快完成，说明本机网络路径会本地应答握手，原因没有查明，所以「Established」只代表本机视角。
- 验证环境没有配置真实模型，因此真实模型的对话、受管模型的会话与项目请求头、用量上报、会话分享、联网工具开启后的联网和 MCP 联网都没有覆盖。随包 Agent 含 `X-TCode-Session-Id` 与 `X-TCode-Project`，但没有经真实 Hub 受管模型发起对话核对请求头；网关侧需要对 `X-TCode-Project` 做 `decodeURIComponent`。
- 资源管理器右键菜单开关没有作为验收项在隔离环境里验证，点击它会写入真实用户的 `HKCU\Software\Classes`；本次只用只读 `reg query` 核对菜单项不存在，没有验证资源管理器里的实际显示与启动行为。
- 没有触碰生产 Hub；Hub 默认地址 `192.168.9.164:51234` 只在 NetLog 里作为被拦截的更新检查目标出现。

### 9.9 桌面 0.0.21 与 Hub 0.3.1 发版验证记录（2026-11-11）

范围：桌面 0.0.21 的 Windows x64 安装包与四个远端平台的运行组件，以及 Hub 0.3.1 的 linux/amd64、linux/arm64 镜像包。
0.0.19 与 0.0.20 只在本机构建和验证，没有上传更新服务器，已有客户端会从 0.0.18 直接升级到 0.0.21，
所以 0.0.21 的更新说明按 0.0.18 到 0.0.21 的实际差异编写（规则见 `packages/desktop/desktop-release.spec.md`）。
Hub 0.3.1 取代 9.7 的 0.3.0：Hub 源码有改动，两个镜像包重新构建；Hub 版本仍独立于客户端。

相对 0.0.20 的行为改动：

- Bash 命令的输出文件上限由 5 GiB 降为 1 GiB，命令结束后继续看守仍在写输出的残留进程（规则与实测见 `apps/tcode-cli/packages/adapters/src/exec/bash-output-limit.spec.md`）。
- 文件预览头部新增「刷新」按钮（规则见 `packages/ui/src/previewPaneRefresh.spec.md`）。
- Hub 在创建分享时记录发布设备的连接 IP（`shares.publisher_ip`，数据库 `user_version` 由 13 升到 14），管理页的分享列表在发布者旁显示人名标签（规则见 `apps/tcode-hub/hub.spec.md`）。

验证对象是基线提交 `cd71178f` 之上的工作区源码：上述三项改动、版本号（仓库根与 `packages/desktop` 为 0.0.21，`apps/tcode-hub` 为 0.3.1）、`clientReleaseNotes.json`、发版规格与文档，它们与本节在同一次提交里入库。
环境同 9.8：Windows 10、PowerShell 7、Node 24.21.0（仓库固定 24.14.0）、pnpm 10.33.2；Hub 镜像在 WSL2（Docker 29.8.0、Compose 5.5.1）里构建与运行。
验证脚本与少量证据摘要（各次运行的结果、连接采样、代理记录、NetLog 汇总、注册表只读快照与升级演练摘要）保留在被忽略的 `.agent-runtime/release-0.0.21`，没有入库。

产物（桌面产物输出到独立目录，没有覆盖 `packages/desktop/dist` 里 0.0.18 的安装包，也没有覆盖本机 0.0.19、0.0.20 的目录，它们都不上传）：

- `.agent-runtime/artifacts/desktop-0.0.21-release/TCode-0.0.21-win-x64.exe`：197,284,447 字节，SHA-512（base64）
  `p7M8Ea+9wPjp5C7XOssNvGh169/B+I6tDw2XPgFnW1o+zGKpkQwWd7sfQ3BUME3yKurYq48s9EFAuUOTusKYsA==`，
  SHA-256 `4310c85298d228f76e7ad47062eccc67cc11bfa5ca83014bcb5a9b309d47a9fa`；同目录 `.blockmap` 206,876 字节（SHA-256 `f866ee21fe60441eabc85e9bd8d13c851520906870fd9892ab25ea50cb12e6a2`），
  `latest.yml` 与 `preview.yml` 各 2,472 字节、内容一致（SHA-256 `4ff355be3a1939ecd7a43170bf9629b7706adddc9744b33088ba1c883b9e4344`）。
  以 `TCODE_ENV=production`、`TCODE_SKIP_REMOTE_ASSETS=1` 构建（`pnpm bundle:desktop -- --os win --arch x64`）。前两次尝试在随包 npm 目录的重命名处失败（`EPERM`，是已知的间歇性问题，没有改任何配置），按「只对这一种失败重试」的约定重试，第三次成功，用时 678 秒；验证用的 `win-unpacked` 在 `.agent-runtime/artifacts/desktop-0.0.21`。
- `apps/tcode-hub/dist/release/tcode-hub-0.3.1-linux-amd64.tar.gz`：137,484,933 字节，SHA-256 `00f6f4a5800b4bdf24077fd2cd82ead69c99680c8c194affb1b2aa5dc6aab768`。
- `apps/tcode-hub/dist/release/tcode-hub-0.3.1-linux-arm64.tar.gz`：137,243,976 字节，SHA-256 `4b8300957a336bc9589eba671b440e7e1408a6c62635a9a1abb00d3171716388`。
- `packages/desktop/mock-cdn/releases/0.0.21/manifest-<platform>.json`（四个平台）与 `mock-cdn/components/`：相对 0.0.18 新增 8 个组件文件
  （四个平台各一个 glm 与 server-bundle 归档），共 81.1 MB，其余组件沿用 0.0.18 的内容寻址归档。`mock-cdn/releases/0.0.19`、`0.0.20` 是本机清单，不上传。

| 检查                                           | 真实结果                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工作区基线                                     | `check-workspace-freshness.mjs --no-fetch`：与 `origin/main` 的差异为领先 3、落后 0；没有执行 `git fetch`，只代表上次同步后的本地视图                                                                                                                                                                                                                                                                                                                                                                                                                           |
| pnpm typecheck                                 | 退出码 0（增量构建，没有加 `--force`，用时 3.2 秒）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 完整桌面类型检查                               | `pnpm exec tsc -b --force packages/desktop`：退出码 0，用时 104.4 秒；先于生产构建执行                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| pnpm lint                                      | 0 警告、0 错误（5,331 个文件）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| pnpm architecture:check --changed              | 0 违规，基线 0，新增 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| pnpm verify:source-assets                      | 通过                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| pnpm fmt:check                                 | 退出码 1：仍是三个未改动的既有文件不符合格式（`.agents/skills/sync-with-zcode` 下的 `SKILL.md`、`references/sync-lessons.md`、`references/technical-boundaries.md`），与本次改动无关；本次改动的版本号、更新说明、发版规格、`AGENTS.md` 与本手册等 8 个文件单独执行 `oxfmt --check` 全部符合格式                                                                                                                                                                                                                                                                |
| CLI 类型检查与 Lint                            | 先重新构建 `contracts` 与 `core`，再对 `apps/tcode-cli/packages/**` 逐包检查：类型检查全部通过，Lint 0 警告、0 错误                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Hub 测试                                       | `pnpm --dir apps/tcode-hub test`：462 项（91 组）全部通过，用时 38 秒                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 发版脚本测试                                   | `collect-release-assets`、`update-feed`、`serve-update-feed` 三个测试文件共 32 项通过                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 界面单元测试                                   | `previewRefresh`、`previewScrollRestore`、`previewPaneOfficeXlsxTheme` 共 52 项通过                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Bash 输出上限单元测试                          | Windows 下 29 项通过，含真实 Git Bash：取消命令后 MSYS 启动的 `sleep.exe` 一并结束；WSL 下的 POSIX 路径 29 项中 26 项通过、0 项失败、3 项按平台跳过                                                                                                                                                                                                                                                                                                                                                                                                             |
| 安装包与更新清单                               | 大小与 SHA-512 同 `latest.yml` 与 `preview.yml`；两份清单内容一致，`releaseNotes` 与 `clientReleaseNotes.json` 逐字一致（835 个字符）；`resources/app-update.yml` 为 generic 源 `http://192.168.9.164:51234/`；发布目录里的安装包与构建目录里的逐字节一致；安装包与 `TCode.exe` 的产品名是 TCode、版本 0.0.21（不是 `TCode Preview`）；Authenticode 状态为未签名                                                                                                                                                                                                |
| 安装包内容（只读检查 `app.asar` 与随包 Agent） | 版本 0.0.21；主进程含 0.0.21 更新说明（预览刷新按钮与 1 GiB 上限两段）、「在TCode中打开」「Open in TCode」与 `TCODE_SKIP_SYSTEM_INTEGRATION`；渲染进程含 `data-preview-refresh`、`data-preview-refresh-mode`、刷新失败的中英文提示、「显示更多」，以及面板交接的 `markDraftSidePaneHandover` 等标识；随包 Agent `tcode.cjs`（17,215,229 字节，SHA-256 `79db4eed5d2f4e3b0430bd85e5f207deae0ab0ef6a6fe5fb657a8e112c07e044`）与 `bundled-agents` 源文件逐字节一致，含 `X-TCode-Session-Id`、`X-TCode-Project` 和 Bash 看守的四个日志事件，不含写死的 5 GB 上限提示 |
| 与本机 0.0.20 包对比                           | `win-unpacked` 的 2,494 个文件中 2,491 个逐字节一致，不同的是 `resources/app.asar`、`resources/glm/tcode.cjs`（随包 Agent，本版有改动）与 `TCode.exe`（大小相同，内嵌的 asar 完整性摘要不同）；`app.asar` 的 33,553 个条目中 33,506 个内容一致，13 个内容不同，另有 34 个带内容哈希的文件名在两个包里各不相同                                                                                                                                                                                                                                                   |
| 安装包载荷（用 7-Zip 只读解包）                | NSIS 安装包里的 `app-64.7z` 含 2,494 个文件，路径、大小与 CRC32 同 `win-unpacked` 逐项一致（3 个空文件只比较大小）。这只说明安装包载荷与已验证的目录相同，不是安装验证                                                                                                                                                                                                                                                                                                                                                                                          |
| 远端运行组件                                   | 四个平台的 manifest 版本与平台正确，24 个组件按 manifest 逐个核对 SHA-256，0 个问题；相对本机 0.0.20 的清单，四个平台的 `server-bundle`（版本串变化）与 `glm`（随包 Agent 变化）各换成新归档；linux-x64 的 `glm` 归档里的 `tcode.cjs` 与安装包随包 Agent 逐字节一致                                                                                                                                                                                                                                                                                             |
| Hub 镜像包                                     | 两个包由 `package:image` 生成，`.sha256` 与实际一致；静态自检通过：架构分别为 amd64、arm64（node 的 ELF `e_machine` 为 62、183），应用文件 3,946 个与 `dist` 逐文件一致；amd64 包经 `smoke:image` 的 15 项检查加容器 `healthy` 全部通过                                                                                                                                                                                                                                                                                                                         |

Hub 升级与回滚演练（WSL2 amd64，部署目录与数据放在 ext4 的 `/var/tmp` 下，随机管理令牌；旧版是 0.3.0 的镜像包与它自带的 `compose.yaml`）：

1. 用 0.3.0 启动，11.2 秒内 `healthy`；通过 0.3.0 的用量上报接口写入 400,000 行用量明细（60 个终端、4,000 个批次，0 个失败，用时 170 秒，数据是合成的），再通过 0.3.0 自己的接口发布 2 个分享、设置 1 个配置项。数据库 `user_version` 为 13，按日汇总表 35,898 行；此时管理页前端包里没有「发布者说明」文案（扫描 53 个文件）。
2. 升级：停止服务 1.4 秒，备份 `data/`，`load-image.sh` 载入新镜像，新旧 `compose.yaml` 完全相同，再执行 `docker compose up -d`，从开始到 `healthy` 共 3.3 秒；整个升级窗口（停止、备份、载入镜像、换 `compose.yaml`、启动到 `healthy`）13.3 秒。
3. 升级后：Hub 版本 0.3.1，`user_version` 由 13 变为 14，`shares` 表新增 `publisher_ip` 列；用量明细 400,000 行、60 个终端、2 个分享全部保留，按日汇总表仍是 35,898 行、请求数合计 400,000，与明细一致；配置项保留；六种分组（按日、终端、模型、供应商、平台、版本）的用量接口输出，在去掉终端清单、生成时间与查询耗时这些每次请求都会变的字段后，与升级前逐字节一致；管理接口的分享列表除新增的 `publisherIp` 外其余字段与升级前一致，两个旧分享的 `publisherIp` 为 `null`；管理页前端包含「发布者说明」文案；`doctor` 退出码 0；日志没有 warn 与 error；日志轮转为单文件 20 MB、保留 5 个；数据库 `quick_check` 为 ok；数据目录 314,596 KiB。
4. 升级后新发布一个分享：记录的连接 IP 是 `172.19.0.1`，即 Docker 网桥的网关地址。本机经 WSL 端口转发访问容器，容器看不到真实的客户端地址，这里只验证「记录的是连接地址、旧分享不被补录」，真实内网部署里记录的是客户端或反向代理的地址。
5. 旧镜像直接打开升级后的数据库（在数据副本上）：退出码 1，输出「数据库版本 14 高于当前程序支持的版本 13，请升级 Hub」，这是文档里「不能降级」的依据。
6. 回滚：停止服务，把 `data/` 还原为升级前的备份，用 `TCODE_HUB_IMAGE=tcode-hub:0.3.0` 启动，0.8 秒内 `healthy`；版本回到 0.3.0，`user_version` 回到 13，没有 `publisher_ip` 列，明细仍是 400,000 行，六种分组的用量接口输出（同样去掉每次请求都会变的字段）与最初逐字节一致，分享列表与最初一致。

演练的过程说明：第一次运行在播种开始约 10 秒后中断（`fetch failed`）。本机 `.wslconfig` 设置了 `vmIdleTimeout=0`，没有 `wsl.exe` 会话时 WSL 虚拟机很快被回收，容器随之停止；下一次进入 WSL 时容器显示刚启动 5 秒，Docker 重启策略是 `unless-stopped`。这是依据现象的推断，当时没有保存容器日志。演练脚本改为全程保持一个 WSL 会话后，同一步骤正常完成。第二次运行在发布分享时失败：脚本用中文名构造附件引用，被客户端的格式校验拒绝（`tcode-artifact://share/` 之后只允许 ASCII 字符），是脚本的问题；改用 ASCII 名称后，第三次完整通过。上面的数字来自第三次运行。

用最终产物 `win-unpacked` 对本版的行为改动与 0.0.20 的面板交接修复做真实客户端复测（Playwright 驱动打包后的 Electron；本机模型桩与本机页面桩，独立的应用名、`userData`、用户目录与 `TCODE_HOME`，`TCODE_SKIP_SYSTEM_INTEGRATION=1`）。
预览刷新三次运行与 Bash 输出上限一次运行共 77 项检查，面板交接 5 个场景共 105 项检查，全部通过，没有失败：

| 场景                                       | 内容                                                                                                                                                                                                                                                                                                                                                                                     | 结果        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 预览刷新：Markdown、代码、文件被移走与放回 | 刷新按钮存在且标注为静默刷新；磁盘已改但没点刷新时仍显示旧内容，点刷新后内容更新；刷新全程（含中间帧）滚动位置不变（±1 像素），滚动容器节点没有被重建；按钮转动一轮后恢复可点击；文件没有变化时同样转动，位置与内容不变；同一时刻连点 6 次只转动一轮；文件被移走后仍显示旧内容并提示「文件已不存在」，放回并修改后再刷新显示新内容；切到别的标签再切回，保持切走前的内容，点刷新后才更新 | 28 项，通过 |
| 预览刷新：PDF、Word、Excel、PowerPoint     | 按钮标注为重新加载；PDF、Word、Excel 文件已改但没点刷新时仍显示旧内容；四种文件刷新后都显示新版本，按钮转动一轮后恢复可点击，没有错误提示；Word 文件被移走后刷新显示「文件不存在，或当前环境无法访问该路径。」（重新加载不保留旧内容），按钮不卡在转动或禁用状态，放回并修改后再刷新恢复显示新内容                                                                                       | 26 项，通过 |
| 预览刷新：窄面板                           | 默认宽度下刷新按钮与「更多」并排、不重叠；面板拖到最窄（设定的最小宽度 240 像素，实测 244 像素）时两个按钮都在面板内、头部不换行；长文件名时同样                                                                                                                                                                                                                                         | 7 项，通过  |
| Bash 输出上限：前台命令的后代进程失控写入  | 根命令约 1 秒后退出，它启动的写入器继续往输出文件写：累计写到 1,068 MiB（上限 1 GiB，超出约 44 MiB）时被结束，没有走到写入器自己的 3 GiB 停止线；没有残留进程；工具调用在 3.2 秒内返回，界面没有卡住；日志出现 `execution.bash.output_residual.limit_exceeded`                                                                                                                           | 5 项，通过  |
| Bash 输出上限：后台命令失控写入            | 写入器累计写到 1,068 MiB（超出上限约 44 MiB）时被结束，没有走到 3 GiB 停止线；没有残留进程；工具调用在 1.7 秒内返回；输出文件保留并停在约 1,093 MiB，结束后不再增长；日志出现 `execution.bash.output_limit.exceeded`                                                                                                                                                                     | 6 项，通过  |
| Bash 输出上限：看守的副作用                | 普通短命令在看守动作之前与之后都正常返回；日志里没有 Job 挂入失败（随包 koffi 已加载并成功挂入）、没有「终止两次仍在增长」、没有读取文件大小失败                                                                                                                                                                                                                                         | 5 项，通过  |
| 项目草稿里打开浏览器并加载页面             | 发送后面板保持展开、标签与来宾不变、页面未重载且仍有心跳；收起再展开；新建会话的面板为空；回到原会话；关闭标签                                                                                                                                                                                                                                                                           | 24 项，通过 |
| 先收起面板再发送                           | 发送后面板保持收起，再打开后标签、来宾与页面状态不变；其余同上                                                                                                                                                                                                                                                                                                                           | 24 项，通过 |
| 项目草稿里两个浏览器标签                   | 两个标签在发送后都保留；逐个关闭标签，关闭一个时另一个保持存活；其余同第一行                                                                                                                                                                                                                                                                                                             | 27 项，通过 |
| 无项目的对话草稿里打开浏览器               | 在「任务」分区的无项目对话草稿里执行与第一行相同的流程                                                                                                                                                                                                                                                                                                                                   | 24 项，通过 |
| 草稿里不开面板，会话里再打开浏览器         | 常规路径回归：发送后面板保持收起，会话里正常打开浏览器，新建会话为空，回到原会话标签仍在，关闭后来宾被销毁                                                                                                                                                                                                                                                                               | 6 项，通过  |

Bash 场景的写入器各向输出文件写了约 1.1 GiB（两个文件分别为 1,092.7 MiB 与 1,092.8 MiB）。驱动记录完大小后，验证脚本逐个删除了这两个超大文件，没有递归删除，运行目录里的其余文件保留。
1 GiB 的上限是否生效，只能靠写出这么大的文件来验证，所以这是被测对象设计内的触发条件。

零外联验证按 [egress-verification.md](./egress-verification.md) 对同一个 `win-unpacked` 运行，隔离方式与 9.7 相同：独立的应用名、`userData`、用户目录与 `TCODE_HOME`，`TCODE_SKIP_SYSTEM_INTEGRATION=1`，
`TCODE_BASE_URL` 指向本机 Hub 桩（或没有监听的回环端口），确认隔离目录里出现本次运行的数据后才开始操作（四次运行的 `userData` 各有 86 个文件，`TCODE_HOME` 下有当天的日志）；
同时使用 `--host-resolver-rules`、`--log-net-log`、指向只记录不转发的捕获代理的环境代理，以及 250 毫秒一轮的进程树连接采样。

| 运行                                    | 场景                                                                                                                                                    | 结果                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 完整清单（Hub 桩可达，195 秒）          | 启动并确认 0.0.21 更新说明、空闲 90 秒、常规页四个联网相关开关的默认状态、逐页打开 20 个设置页、插件页入口、帮助 → 检查更新、尝试打开内置终端、正常退出 | 30 步全部完成                                                                      |
| Hub 不可达（82 秒）                     | `TCODE_BASE_URL` 指向本机没有监听的端口；启动、空闲 45 秒、插件与使用统计页、插件市场、帮助 → 检查更新                                                  | 11 步全部完成；「检查更新」只点击并等待 8 秒，没有断言界面上的提示内容             |
| 插件市场与检查更新（Hub 桩可达，41 秒） | 启动、浏览插件、帮助 → 检查更新                                                                                                                         | 9 步全部完成                                                                       |
| 正向对照                                | 在被测主进程里用 Node 的 `net` 连接文档保留地址 `192.0.2.1:80` 并保持 4 秒                                                                              | 采样记录到 `TCode.exe → 192.0.2.1:80`（Established），说明采样能看到被测进程的外连 |

三次业务运行的判定依据相互补位：

- 连接采样：被测进程树（`TCode.exe` 主进程、GPU、渲染、网络服务子进程、`crashpad-handler`，以及后代进程 `conhost.exe`、`powershell.exe`，完整清单与插件运行里还有 `git.exe`）没有任何非回环的 TCP 连接记录。
- 捕获代理：四次运行都只有启动记录，没有收到任何请求。
- NetLog：URL 请求只指向 `127.0.0.1` 的 Hub 桩（或没有监听的端口），以及自动更新检查对 Hub 默认地址的 `GET http://192.168.9.164:51234/latest.yml`（被解析规则改写为 `~NOTFOUND:51234`，每次业务运行 2 次）；另有 6 至 7 条 `~NOTFOUND:80` 解析记录，属于 Chromium 的代理自动发现，见 [egress-verification.md](./egress-verification.md) 第 7 节，不算业务地址。
- Hub 桩：完整清单运行共收到 30 个请求（20 次控制同步、8 次客户端配置、1 次场景、1 次插件市场清单），插件运行共 11 个，对照运行 7 个，都是设计内的路径，没有审计或外部遥测类路径。
- 产品日志：三次业务运行各有 6 行 error，全部是自动更新检查（启动时一次、手动「检查更新」一次）因解析被拦截而失败（`net::ERR_NAME_NOT_RESOLVED`）；没有其他 error。
- 注册表：三次业务运行在启动前、空闲期间和退出前后用只读 `reg query` 核对，两个资源管理器菜单项（`Directory`、`Drive` 下的 `TCode.OpenInTCode`）始终不存在；整个验证（复测与零外联，含下面说明的中止的那次运行）开始前与全部结束后，两份只读快照（菜单键、`tcode` 协议键与 Uninstall 子键名）逐行一致，共 61 行。本次没有点击会写注册表的开关。

验证过程的说明：

- 第一次零外联运行被中止：驱动的第一步写死核对 0.0.20 的更新说明，0.0.21 的说明里没有这个版本号，核对抛出异常后更新说明对话框没有被关闭，后面设置页的每次点击都等到 30 秒超时。这是驱动的缺陷，不是产品行为。
  停止后，驱动改为从仓库根 `package.json` 取版本号，并且无论核对结果如何都先关闭对话框；四次零外联运行换用新的运行目录重跑，上表来自重跑。第一次的运行目录与状态记录保留在 `.agent-runtime/release-0.0.21`，不作为验证依据。
- 面板交接、预览刷新与 Bash 输出上限的复测一次通过，没有重跑；Hub 升级演练的两次失败见上文。

未覆盖与限制：

- 没有执行 NSIS 安装、覆盖 0.0.18 的升级与卸载；运行验证用的是 `win-unpacked` 目录，不是安装后的目录，安装包只做了载荷与该目录的文件级比对。安装脚本、快捷方式、卸载登记和旧版本覆盖都没有验证，也没有在真实的 0.0.18 客户端上走过「检查更新、下载、重启安装」。安装包未签名，放行方式见 [user-guide.md](./user-guide.md) 第 2 节。
- 远端运行组件只核对了 manifest 与 SHA-256，没有部署到真实的 WSL、Docker 或 SSH 目标上运行。
- arm64 镜像包没有在 arm64 环境运行过，只做了静态自检。amd64 演练在 WSL2 上用合成的 40 万行用量数据完成，没有用生产数据，也没有在目标服务器上实测；演练的 13.3 秒升级窗口不能当作生产值，数据量、磁盘与 CPU 不同会改变升级耗时。
- 分享发布者的人名标签：演练里记录到的连接 IP 是 Docker 网桥网关 `172.19.0.1`（本机经 WSL 端口转发访问）；真实内网里记录的是客户端或反向代理的地址，Hub 前面有反向代理时记录的是代理的地址（Hub 只取连接地址，不读转发头）。
  管理页的人名标签只用进程内的假人员目录验证过（见 `apps/tcode-hub/hub.spec.md`），没有联调真实的内网人员接口。
- 预览刷新与 Bash 输出上限只在 Windows 的 `win-unpacked` 上做了真实客户端复测；macOS、Linux、Web 与手机远控、远程工作区没有验证。Bash 输出上限在 POSIX 路径上只有 WSL 里的单元测试（29 项中 26 项通过、3 项按平台跳过），没有真实客户端实测。
- 命令输出失控的问题在 0.0.18 中已经存在，这是按源码对比得到的判断：Bash 执行适配器的代码自 0.0.18 起没有变化；缺陷现象用 0.0.20 的安装包复现，没有运行过 0.0.18。
- 零外联验证没有网卡级抓包。连接采样一轮 250 毫秒，毫秒级的短连接可能漏掉；本机到 `192.0.2.1:80`（文档保留地址）的握手很快完成，说明本机网络路径会本地应答握手，原因没有查明，所以「Established」只代表本机视角。
- 验证环境没有配置真实模型，因此真实模型的对话、受管模型的会话与项目请求头、用量上报、会话分享、联网工具开启后的联网和 MCP 联网都没有覆盖。随包 Agent 含 `X-TCode-Session-Id` 与 `X-TCode-Project`，但没有经真实 Hub 受管模型发起对话核对请求头；网关侧需要对 `X-TCode-Project` 做 `decodeURIComponent`。
- 资源管理器右键菜单开关没有作为验收项在隔离环境里验证，点击它会写入真实用户的 `HKCU\Software\Classes`；本次只用只读 `reg query` 核对菜单项不存在，没有验证资源管理器里的实际显示与启动行为。
- 没有触碰生产 Hub；Hub 默认地址 `192.168.9.164:51234` 只在 NetLog 里作为被拦截的更新检查目标出现。
- 既有现象，本次没有修改：每次启动，产品日志里都有一条 warn「Windows bundled runtime missing providers: glm」。启动自检按原生二进制 `tcode-agent.exe` 查找 `resources/glm`，而随包 Agent 是 `resources/glm/tcode.cjs`（由 Electron 内置的 Node 运行），所以自检恒报缺失。
  同一个包里的 Agent 在上面的面板交接与 Bash 场景里能正常启动并执行命令，这条 warn 是误报；这段自检代码在 0.0.18 的源码里就已存在。

### 9.10 桌面 0.0.22 与 Hub 0.3.2 发版及 3.18.2 同步验证记录（2026-11-24）

本次同步 ZCode `v3.17.2..v3.18.2`（`fec97590`），并完成 Stage 2 全域深度补漏与四路只读交叉审计（0 P0 / 0 P1 / 0 P2）及 Stage 3 完整重打包、E2E 与零外联终验，完整证据与实机截图见 [upstream-sync-3.18.2.validation.md](./upstream-sync-3.18.2.validation.md)。本轮关键记录如下：

- **构建与 `afterPack`**：Desktop `0.0.22` 使用 `TCODE_ENV=production`、`TCODE_SKIP_REMOTE_ASSETS=1` 及 `.agent-runtime/toolchain`（CMake `3.31.6`、Ninja `1.12.1`、llvm-mingw `20241217` / Clang `19.1.6`）产出 `TCode-0.0.22-win-x64.exe`（`201,669,004` bytes）；`win-unpacked` 经核对包含 `tcode-runtime-host.exe`、`tcode-installer-process-helper.exe`、`resources/glm/tcode.cjs`（`tcode 0.16.9`）、`pkijs`、`pend`、单平台 `win32-x64` `@napi-rs/keyring` `.node`、`koffi`、`design-plugin 0.7.2` 与离线库。Hub `0.3.2` 单测 `473/473`（93 suites）通过，`linux/amd64` 镜像包运行时冒烟 `15/15` 通过（`arm64` 镜像包仅完成静态自检）。
- **隔离真实客户端 E2E**：Playwright `_electron.launch` 驱动 Stage 3 重打产物 `win-unpacked/TCode.exe` 对接本地 `hub.mjs` 与回环模拟模型服务，全部 **`33/33`** 场景通过（含 28 项全量核心场景 + Stage 2 设置页代理/证书同步、Worktree 任务文件树 `cwd`、`<webview>` 分区锁、`uploadArtifact` 已撤销 `410/3218` 与 Web `/share` 顶栏高度，以及随包 `tcode.cjs` 归档永久删除预检与执行）。
- **四路零外联**：`15/15` 步骤与两项正向对照（`192.0.2.1:80` 连接采样与 `latest.yml` NetLog `~NOTFOUND`）均命中，`egress-report.json` 录得 **`allPassed: true`**；所有 TCode 与随包 Agent 进程保持 `0` 违规外联且内置终端确认 `POWERSHELL_UPDATECHECK=Off` 与 `POWERSHELL_TELEMETRY_OPTOUT=1`（另记录 Windows 系统在冷 `CryptnetUrlCache` 下启动 `pwsh.exe` 时 `cryptnet.dll` 可能独立发起 CTL HTTP `:80` 证书检查的机制）。
- **未覆盖边界**：未执行 Windows NSIS 真实安装/升级/卸载与资源管理器右键开关（按隔离规范仅只读核对 `HKCU\Software\Classes`），未在 `arm64` 物理机运行 Hub `arm64` 镜像，未测 macOS/Linux 桌面包，未执行网卡抓包。

<!-- upstream-sync-aac475 -->

完整桌面类型检查必须先于生产构建执行。`pnpm exec tsc -b packages/desktop --pretty false` 会向 `out/host` 等目录输出普通模块，不能把检查后的目录直接当成运行或发版产物，也不能与生产构建、打包或运行验收并行。检查结束后执行 `TCODE_ENV=production` 的桌面生产构建，再打包并验证同一份稳定产物；在 Windows PowerShell 中按本手册的环境变量设置方式操作。

## 历史aac475上游同步的开发与验证入口

本节记录历史ZCode提交aac4755666d09fdcd70272fcf063c077a639015f的工具与验收条件，范围与本地适配见[历史同步记录](./upstream-sync-aac475.md)和[规格](./upstream-sync.spec.md)。当前3.16.3/3.17.2同步以[实施计划](./upstream-sync-3.17.2.plan.md)、[来源清单](./upstream-sync-3.17.2.sources.json)和[验收记录](./upstream-sync-3.17.2.validation.md)为准，不能复用历史产物作为当前通过证据。同步按能力移植，不整仓合并，不恢复官方账号、套餐、闲时任务、遥测、手机中继或Server直连。

测试入口仍以各包当前 package.json 和测试文件为准。本轮移植的测试、Vitest 4.1.1、WDIO 9 / electron-service 9.2.1、覆盖率工具、分片、fixture 准入和报告 viewer 放在 .agent-runtime/upstream-sync/qa，未成为新的根仓库 CI。报告服务只监听回环，测试使用隔离的数据根。不得通过模糊的 tests 参数选择全部上游测试；先枚举实际文件清单，再执行并保存清单和结果。

pnpm typecheck 的桌面范围包含 Host；检查全部桌面子工程时另执行 pnpm exec tsc -b packages/desktop --pretty false，覆盖 Main、Host、Scheduler、Preload、Renderer。必须同时执行 pnpm lint、格式及架构检查。文档内容、许可、固定 vendor 字节不应被格式化工具意外重写。

真实 Electron 夹具需要当前构建的 Agent 和 renderer，不能复用历史安装包作为新证据。Windows 上测试长目录会触发 Chromium IndexedDB 路径限制，可临时映射 .agent-runtime 到空闲盘符，文件实际仍位于该目录，结束撤销映射。用于布局断言的夹具可以关闭原生窗口遮挡优化，报告要说明测试条件；不得用超时或伪造动画帧掩盖产品同步问题。

网络相关验收包括设置完整读取/保存、默认关闭、允许列表与 CSP、内网 HTTP/WS、代理变化期间的旧请求拒绝、维护暂停、实例撤销、窗口清理及固定离线脚本。页面登记和网络更新共用 Main 串行入口，Renderer 只响应失效事件，经既有 prepare 创建新实例。

<!-- aac475-final-notes -->

本轮最终包先由原构建流程生成解包目录，再用同一版本 electron-builder 的 --prepackaged 参数生成 NSIS 安装器；该恢复方式用于构建环境无法启动 makensis 的场景，须保留成功的解包目录，随后执行原版更新清单、运行时依赖校验和安装升级验收。正式包验证同时采集 Renderer JavaScript 与 Main/Host/CLI 可用 V8 执行记录；这些记录只表示已执行范围，不表示全源码或所有硬件覆盖。
