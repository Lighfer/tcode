# 第三方材料维护

发行物使用根目录的 [`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md)。它保留 npm 包内的 LICENSE、COPYING、NOTICE、README 许可段，以及复制源码和原生组件的许可文本；不从 npm `author` 字段生成版权行。

各分发产物的声明位置与接入入口：

- **Desktop**：安装目录的 `resources/THIRD-PARTY-NOTICES.md`；macOS 为 `TCode.app/Contents/Resources/THIRD-PARTY-NOTICES.md`（见 `packages/desktop/electron-builder.config.js` 的 `extraResources`）。`resources/licenses/electron/`（macOS 为 `Contents/Resources/licenses/electron/`）通过 `afterExtract` 保存目标平台 Electron 原文（`LICENSE`、`LICENSES.chromium.html`）及校验清单 `SOURCES.json`。
- **Web**：部署根目录的 `THIRD-PARTY-NOTICES.md`；构建后的 HTML 通过 `thirdPartyNoticesVitePlugin`（`packages/web/vite.config.ts`）注入 `rel="license"` 链接。
- **Server HTTP 与远端单文件包**：`packages/server/dist/THIRD-PARTY-NOTICES.md`（`packages/server/tsup.config.ts`）与 `packages/server/dist/remote/THIRD-PARTY-NOTICES.md`（`packages/server/build-remote.ts`）。
- **发行 CLI 与统一分发包**：`apps/tcode-cli/packages/cli/dist/THIRD-PARTY-NOTICES.md` 随 `apps/tcode-cli/packages/cli/scripts/build.mjs` 构建产出；`pnpm build:tcode`（`scripts/build-tcode.mjs`）将其复制到统一分发包的 `agent/THIRD-PARTY-NOTICES.md`。CLI 构建入口已接入 `tcode --licenses`（开发态 `tsx src/main.ts` 不经过发行 bundle）；SEA 构建（`apps/tcode-cli/packages/cli/scripts/build-sea.mjs`）会通过 `stageNodeNotices` 将匹配当前 `process.versions.node` 的 `LICENSE.node.txt` 内嵌为 `tcode-node-license` 供 `--licenses` 输出，并在输出目录伴随写入 `LICENSE.node.txt` 与 `NODE-SOURCES.json`（当前 `runtime/sources.json` 只登记 `22.16.0` 与 `24.14.0`，若构建机 Node 版本不在其中则 SEA 构建会因缺少对应原文而失败）。
- **独立 Server 发行包**：`packages/tcode-server-cli` 组装的 `runtime/THIRD-PARTY-NOTICES.md`、`runtime/LICENSE.node.txt`、`runtime/NODE-SOURCES.json`、`runtime/licenses/{agent,official-plugins}/THIRD-PARTY-NOTICES.md`，以及工具目录声明（`stageCli.ts`、`stage.ts`）。
- **远端预构建组件**：`scripts/prepare-prebuilds.mjs` 为 `server/THIRD-PARTY-NOTICES.md`、`node-pty/<platform>/THIRD-PARTY-NOTICES.md`、`glm/<platform>/THIRD-PARTY-NOTICES.md` 复制声明，并在 `node/<platform>/` 写入 `LICENSE.node.txt` 与 `NODE-SOURCES.json`，在计算组件哈希前完成复制。
- **搜索工具**：准备后的每个工具目录包含 `THIRD-PARTY-NOTICES.txt` 和 `SOURCES.json`（`stageNativeSearchNotices` 在缓存命中时也刷新写入）；SEA 同时嵌入这些材料（`sea-runtime-tool-assets.mjs`）。仓库已固定的原始归档保持不变，维持与已固定 SHA-256 的逐字节一致。
- **Hub（`apps/tcode-hub`）**：`apps/tcode-hub` 作为工作区项目纳入根 `pnpm-lock.yaml` 生产依赖图、`THIRD-PARTY-NOTICES.md` 与 `third-party/inventory.json`；当前镜像打包（`apps/tcode-hub/Dockerfile` 与 `apps/tcode-hub/scripts/build-image-package.mjs`）仅复制 `dist/hub.mjs`、`dist/web`、`dist/admin` 与 `dist/skills`，未单独向镜像目录复制 `THIRD-PARTY-NOTICES.md`。

## 当前依赖树的生成状态

`THIRD-PARTY-NOTICES.md` 与 `third-party/inventory.json` 按当前冻结锁文件与工作区项目集合生成，记录声明哈希、输入文件哈希及每项覆盖边界。`OFL-1.1` 作为标准开放字体许可参与分类，完整原文仍须随对应字体包进入声明。

基础检查（`node scripts/licenses.mjs check`）通过不代表材料缺口已关闭：`third-party/inventory.json` 的 `reviewRequired` 仍保留待补齐或待核验的原文与来源证据。当前覆盖的精确包版本、复制组件与待核验条目以实际生成的 `third-party/inventory.json` 为准，避免将历史记录当作当前状态。

## 更新依赖后

```sh
pnpm install --frozen-lockfile
node scripts/licenses.mjs notices
node scripts/licenses.mjs check
# 发布前的材料完整性检查：inventory.reviewRequired 非空或哈希不一致时失败，不得靠改写哈希放行。
node scripts/licenses.mjs check --strict
```

严格检查（`--strict`）目前只作为显式门禁命令运行，调用 `readVerifiedNotices(ROOT, { requireComplete: true })`：只要 `inventory.json` 中存在任何 `reviewRequired` 项就会立即报错失败，不得把基础 `check` 通过视为合规完成，也不得通过删除登记项或编造缺失材料绕过检查。开发与构建阶段只读取已有声明，不隐式触发清单重生成或阻断本地开发。

生成器以根 `pnpm-lock.yaml` 的生产依赖图为覆盖集合，并先把两侧换行统一为 LF 再严格比对 `pnpm-lock.yaml` 与 `node_modules/.pnpm/lock.yaml`（兼容 Windows autocrlf 工作区；旧安装快照需先 `pnpm install --frozen-lockfile`）。生成器按唯一 workspace 名称逐项读取 lockfile-only 生产图，并按锁文件 `packages` 段的 `os`/`cpu`/`libc` 约束与 `pnpm-workspace.yaml` 的 `supportedArchitectures` 过滤不可安装的平台包；`scanInstalledPackages` 按真实目录递归扫描实装包并防环。相同原文按 SHA-256 去重；同名不同版本分别记录。

重新生成后需审核 `THIRD-PARTY-NOTICES.md` 与 `third-party/inventory.json`：清单同时记录锁文件、workspace `package.json`、补丁、复制文件、嵌入式组件、运行时来源与原生搜索配置输入的哈希；输入变化或声明被篡改会使 `check` 失败。工作区文本输入在计算新鲜度哈希时统一将 CRLF 转为 LF；`upstream/`、`native-search/licenses/`、`runtime/` 原文快照及最终 `THIRD-PARTY-NOTICES.md` 仍按原始字节校验，不要运行格式化工具改写。

`npm-overrides.json` 保存生产包缺少完整 `LICENSE` 文件时采用的固定上游来源与原文 SHA-256。升级这些包时必须重新核对对应版本，不得套用旧版本材料，也不得编造版权人。

## 原生搜索

`native-search/sources.json` 当前登记 18 个归档：桌面 / SEA / 远端的 `bfs` 4.1.1、`ugrep` 7.8.4、`ripgrep` 14.1.1，以及远端 macOS 的 `ripgrep` 13.0.0。`licenseSelections` 明确记录：`ripgrep` 保留 `MIT` 与 `Unlicense` 两份文本，`zstd` 采用 `BSD-3-Clause` 选项，`gcc-runtime` 保留 `GPL-3.0` 与 GCC Runtime Library Exception 3.1（该例外不使应用整体受 GPL 传染）。

升级原生工具时，须先核对构建配置与源码包，更新版本号、来源 URL、源码校验值与实际许可文件，再更新 `native-search/sources.json`（及配置输入的哈希）、重新生成根 `THIRD-PARTY-NOTICES.md`，并核对各平台准备产物。仓库内已登记的 18 个归档保持原始校验值，不得脱离声明单独转发归档；`SOURCES.json` 同时记录打包后实际二进制的 SHA-256。

## 已明确的资料边界

- **缺完整 `LICENSE` 原文的 npm 生产包（`npm-overrides.json` `evidenceKind`）**：当前清单中登记了 14 个仅能从 npm 归档取得许可标识、元数据或 README 许可段的包（含 `@arms/rum-browser@0.1.8`、`@arms/rum-core@0.1.4`、`@arms/rum-electron@0.0.3`、`quickjs-wasi@2.2.0`、`unsafe-pointer@0.2.0`、`react-remove-scroll-bar@2.3.8`、`@hono/node-ws@1.3.0`、`strict-event-emitter@0.5.1`、`lazy-val@1.0.5`、`semaphore@1.1.0`、`boolbase@1.0.0`、`@open-draft/deferred-promise@2.2.0`、`is-node-process@1.2.0`、`ansi-to-react@6.2.6`）。`evidenceKind` 为 `"publisher-license-identifier-and-standard-terms"`，`reviewEvidence` 保存对应 npm 归档哈希与检查记录；它们不冒充上游原始完整 `LICENSE`，全部保留在 `reviewRequired` 中，严格检查失败。`@dukelib/sheets-wasm@0.1.21` 已取得精确上游发布标签的 `LICENSE`。
- **内嵌原生与 WASM 组件（`embedded-components.json`）**：登记了 `@napi-rs/canvas@0.1.100` 内嵌的 `Skia` 与 `quickjs-wasi@2.2.0` 内嵌的 `QuickJS-NG` 子模块固定 revision、构建依据（`buildEvidence`）及字体/图片/压缩/WASI libc/LLVM runtime/Mbed TLS/Project Everest/Ada URL parser 等原文。由于各平台最终二进制链接产物与 WASI libc / 扩展来源尚待完整审计，两项继续保留在 `reviewRequired`。
- **原生搜索 Rust 标准库**：`native-search/sources.json` 中的 `rust-standard-library@6a6eaca656978778f7c1c750ee0c3db87f8bffb2` 从 Windows ripgrep PE 产物中提取到该 revision，但公开 `rust-lang/rust` 仓库无对应 commit；不使用其他版本材料替代，保留在 `reviewRequired` 中。
- **Node 与 Electron 运行时**：`runtime/sources.json` 固定 Node `22.16.0` 与 `24.14.0` 的官方 `LICENSE` 原文与 SHA-256；`runtime/remote-node-distributions.json` 固定远端 `v24.14.0` 四平台（`linux-arm64`、`linux-x64`、`darwin-arm64`、`darwin-x64`）分发归档与二进制校验信息。Electron 许可由 `electron-builder` 的 `afterExtract` 从实际目标平台解包目录收集，不用宿主 `node_modules/electron/dist` 替代。
- **代码内人工复核守卫（`scripts/licenses.mjs` 与 `scripts/license-identifiers.mjs`）**：`WEAK_ALLOW` 放行仅用于开发态构建/诊断而不随产品分发的 `lightningcss` 与 `react-doctor`；`PROD_REVIEWED` 登记了 `@img/sharp-(libvips-|win32-)` 的独立共享库复核规则（当前工作区生产依赖图未包含 `sharp`）；`license-identifiers.mjs` 对历史特定版本 `buffers@0.1.1` 与 `chainsaw@0.1.0` 保留 `MIT/X11` 精确版本识别（当前生产依赖图亦未包含它们，若后续进入生产图仍须收集完整许可原文）。

## 复制源码、技能与资源的补充归属

`third-party/copied-components.json` 是仓库内复制源码、技能与静态资源的唯一登记入口，`third-party/inventory.json` 保存对应文件哈希、`referenceRevision` 与核验结果，`importRevision` 在未记录原始引入提交时保持 `null`，不将参考快照冒充为原始引入提交。

对 `modifiedFiles` 登记的本地改编文件（当前共 165 个，涵盖 `ai-elements`、`agent-browser`/`dogfood`/`electron` 技能与 `design-plugin` `design-resources`），生成声明时会自动校验文件内仍保留 `Modified by TCode:` 声明（`generate-third-party-notices.mjs`），且保持 Markdown frontmatter、shebang 与 JS 指令有效；自有文件不归属上游。

| 内容                                    | 本地范围                                                                                        | 上游许可与说明                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shadcn/ui                               | `packages/ui/src/components/ui/`、`packages/ui/src/styles.css` 的上游衍生部分                   | MIT；仅覆盖上游衍生部分，TCode 自有组件不归属上游。                                                                                                                                                                                                                                                                                                                                                         |
| AI Elements                             | `packages/ui/src/components/ai-elements/`、`.agents/skills/ai-elements/`                        | Apache-2.0（Vercel, Inc.）；含样式、导入路径、组件与技能本地适配，已标注 `Modified by TCode:`。                                                                                                                                                                                                                                                                                                             |
| agent-browser / dogfood / electron 技能 | `.agents/skills/{agent-browser,dogfood,electron}/`                                              | Apache-2.0（Vercel Labs, v0.20.0 参考）；部分文档与模板已标注 `Modified by TCode:`。                                                                                                                                                                                                                                                                                                                        |
| Fig autocomplete registry               | `apps/tcode-cli/packages/core/src/tool/handlers/generated/bash-command-registry.ts`             | MIT（withfig/autocomplete）。                                                                                                                                                                                                                                                                                                                                                                               |
| Material Icon Theme                     | `packages/desktop/src/renderer/public/material-icons/`、`packages/web/public/material-icons/`   | MIT（vscode-material-icon-theme）。                                                                                                                                                                                                                                                                                                                                                                         |
| Visual Studio Code IPC 与基础工具       | `packages/rpc/{src,examples}/`、`packages/shared/src/tcode-protocol-v4/wire-codec.ts`           | MIT（Microsoft）；仅覆盖衍生 IPC/序列化/事件部分，本地扩展不归属微软。                                                                                                                                                                                                                                                                                                                                      |
| Superpowers 技能描述                    | `packages/ui/src/lib/builtinSkillI18n.ts`、`apps/tcode-cli/packages/superpowers-plugin/LICENSE` | MIT（Jesse Vincent）；仅涵盖对应描述与保留的 LICENSE，不声明仍分发已移除插件实现。                                                                                                                                                                                                                                                                                                                          |
| `design-plugin` 设计资源                | `apps/tcode-cli/packages/design-plugin/skills/design/design-resources/`                         | 主体源自 `nexu-io/open-design`（Apache-2.0，改编文件带 `Modified by TCode:`），子目录各自保留 `html-ppt`（MIT）、Zara Zhang `html-ppt` / `frontend-slides`（MIT）、`gstack`（MIT / Apache-2.0）、Anthropic `brand-guidelines` / `frontend-design`（Apache-2.0）与 `taste-skill`（MIT）；完整清单见同目录 [`NOTICE.md`](../apps/tcode-cli/packages/design-plugin/skills/design/design-resources/NOTICE.md)。 |

### 尚不能仅靠补声明关闭的复制条目

- **React Best Practices 技能**（`.agents/skills/react-best-practices/`）：固定上游参考 `vercel-labs/agent-skills` 提交 `063bee94c3f4df8453406c830b0a7df0f2860278` 的 README 与技能声明为 MIT，但上游树中缺少独立完整 `LICENSE` 文件。本地保留 Shu Ding / Vercel 署名，未编造上游版权年份或完整许可原文，已登记在 `copied-components.json` 的 `reviewRequired` 中，严格检查（`--strict`）会如实拦截。

待核验条目始终以当前 `third-party/inventory.json` 的 `reviewRequired` 列表为准。基础声明新鲜度检查通过不代表这些待核验事项已经关闭，也不替代最终安装包实际生成与产物检查。
