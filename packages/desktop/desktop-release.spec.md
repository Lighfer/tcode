# 桌面离线打包与内网发布

## 行为

构建输出允许映射到本地运行目录。Electron Builder 使用实际输出路径并明确映射到包内 out/，不能把目录链接直接打成链接或漏掉主进程入口；内置插件也须复制文件本体。最终 app.asar 必须含 out/main/index.js，原裁剪、依赖闭包与入口校验不变。

afterPack 补齐 hoisted 运行时依赖时同样复制文件本体，解引用依赖根及内部的目录链接，不在包中保留构建机路径；不要求 Windows 构建账户具有创建符号链接的权限。原依赖闭包和打包后入口校验保持不变。

独立配置并不能隔离操作系统入口。显式设置 `TCODE_SKIP_SYSTEM_INTEGRATION=1` 时，主进程跳过 tcode 协议、macOS Finder 服务及其 Linux 协议关联的注册，也不读写 Windows Explorer 菜单的注册表项；启动和语言切换均遵守同一策略。Windows Explorer 菜单默认不注册，只在设置页开启后写入，开启与关闭是用户的主动操作，不受该开关约束，规则见 `src/main/desktop-explorer-context-menu.spec.md`。不读取测试目录名称猜测运行模式，不删除已有注册，不改变入口接收、权限、网络或更新规则。未设置及其他值保留正常注册行为（Explorer 菜单按设置对账）；开关只影响当前进程，不写入用户设置。策略由主进程的纯函数集中解析，各自动注册入口在任何写入前检查。真实候选包测试必须使用此开关，并核对前后系统入口未变；验证设置页开关的测试会主动写入当前用户注册表，必须记录前后状态并在结束时恢复。

固定构建输入必须由 Git 提供，规则见 `scripts/source-assets.spec.md`。bootstrap 和桌面运行时准备先校验内置插件、Gen UI 离线库与许可证、Computer Use 固定归档；不得依赖 `.agent-runtime` 的历史产物或仓库外的提取目录。Computer Use 保持 Hub 独立分发，桌面打包不自动发布或安装它。

桌面安装包在各目标系统的机器上离线构建，仓库不提供 CI 发布流水线。更新通过内网更新服务器 `http://192.168.9.164:51234/` 分发，打包应用只请求这个地址；更新源与通道规则见 `packages/desktop/src/main/desktop-auto-update.spec.md`。

产品版本只写在仓库根 `package.json` 与 `packages/desktop/package.json`，两处必须一致。运行时版本来自编译期注入，不读 git。

### 0.0.23 的交付范围

Windows x64 安装包、随包更新说明、正式与预览通道索引、四个远端平台的运行组件清单均使用 0.0.23。随包和远端使用同一份 Agent 0.16.10。Hub 0.3.3 独立升级，先提供新的分享契约，再开放桌面更新。发布顺序为远端组件归档、远端清单、桌面安装包与 blockmap、桌面更新索引。已发布的旧归档保留。

Windows 普通卸载只有在清单校验和文件清理成功后才移除系统入口。NSIS 在文件清理失败时中止，保留重试入口。覆盖更新仍由原有的更新模式决定如何保留快捷方式，不清理运行时协议和菜单。

```text
electron-builder 卸载段 → customRemoveFiles 校验清单与受管路径
  ├─ 校验失败 → 中止，保留应用、用户文件、快捷方式、协议键、菜单和附件关联
  └─ 文件清理成功 → 模板处理快捷方式 → unregisterFileAssociations 清理本次卸载的注册项
```

验收时，分别用损坏与缺失的清单验证入口仍在，恢复清单后验证正常卸载。协议命令带或不带 `--` 均应识别，其他安装的命令和 Windows 默认打开方式保持不变。

本轮同步的候选客户端版本为 0.0.18，仅交付并实际验收 Windows x64。Electron 固定为 44.7.0，Electron Builder 固定为 26.17.0；原生模块、node-pty、Computer Use helper 与最终包必须按同一宿主版本验证。其他平台保留既有代码兼容，后续在对应机器构建与验收，不用 Windows 结果代替。

sandbox preload 必须把实际使用的第三方 JavaScript 一并内联，不能依赖沙箱的受限 require 从 app.asar/node_modules 加载。Desktop 为 Main 正确声明 zod 直接依赖后，tsup 会默认将其外置，因此整个现有 preload target 显式 noExternal zod；Main/Host 的依赖处理不变。保持 sandbox、contextIsolation 与 nodeIntegration 的原安全设置，不通过额外 require 路径或 QA 补包修启动。

发布终检读取 afterPack 后实际 app.asar 中六个 preload CJS 入口，缺件或含 Electron 模块以外的裸 require 都直接失败；这只是当前编译产物的静态前置门禁。交付前还必须用真实 Electron 44 sandbox 加载生产 preload，确认窗口桥接 API 建立且没有 preload-error，再验证实际 renderer 能显示。模拟 require 或开发态启动不能替代该真实门禁。

Electron Builder 的 electronVersion 直接读取桌面 package.json 的固定 devDependency，不能另留旧版本常量；开发运行、元信息和生产安装包使用同一版本事实。Builder 26 的 cleanupAfterUnpack 在 Windows/Linux 将 LICENSE 改名为归档根的 LICENSE.electron.txt，在 macOS 将它与 LICENSES.chromium.html 移入应用 Contents/Resources。afterExtract 必须保留这些真实原文，同时兼容旧归档根布局；只有明确 ENOENT 才尝试下一个已知位置，权限错误和全部缺失均失败，不能写替代许可证。跨平台文件合同不等于相应平台实机打包验收。

stdio MCP 的 Node/npm 回退复用现有宿主运行时与唯一 PATH 末尾 shim，不改普通项目环境。完整 npm 11.9.0 作为产品运行输入，固定官方 registry tarball、SHA-512/SHA-256、长度、许可证和 Node 引擎；它兼容项目固定 Node 24.14.0 与 Electron 44 内置 Node 24.21.0。上游 npm 12.2.0 要求 Node 至少 24.15.0，不能用于声称支持 24.14 的同一回退路径。固定归档放 `apps/tcode-cli/dependencies/node-runtime`，不向 hoisted npm 依赖图登记 npm 的 bin，避免覆盖开发者工具。构建校验并完整解包到 Agent 的 `node-runtime/npm`，缺失或篡改直接失败，不从任务缓存隐式取输入或运行时联网补齐。

开发 Agent 与生产 Agent 暂存均等待完整 npm 还原完成后才报告构建成功，不把旧 glm/npm 或 QA 目录当回退来源；开发暂存同样携带已构建办公和模拟器 MCP 的 dist 入口。共享 stageAgentBundle 仍持有 Agent 目录与内置内容，npm 阶段复用同一 stageBundledNpm，不建立第二份资源清单。

Windows 目标的 Agent 目录必须随包带 koffi：`glm/node_modules/koffi` 含 index.js、package.json、index.d.ts、许可证与目标平台的 `build/koffi/<os>_<arch>/koffi.node`，不带其他平台的原生文件。`tcode.cjs` 把 koffi 作为 external，MCP stdio 与 Bash 的 Job Object 进程树托管（见 `apps/tcode-cli/packages/adapters/src/windows-process-tree.spec.md`）依赖它；0.0.18 安装包缺这一目录，Job Object 从未生效，全部进程树都走逐条 taskkill，多插件并发关闭时超时失败。全平台目标的 Agent 目录均随包带 `@napi-rs/keyring` 与对应目标平台原生包到 `glm/node_modules`（`stageCredentialKeyringSync`），因为 `tcode.cjs` 同样将 `@napi-rs/keyring` 设为 external。暂存由共享 stageAgentBundle 按平台键执行，开发与生产同源；缺目标平台原生文件直接失败，不静默跳过。electron-builder 复制 extraResources 目录时无条件丢弃来源目录根下的 `node_modules`（`app-builder-lib` 过滤器的内置规则，`filter` 无法放行），所以复制整个 `glm` 的条目不会带上 `glm/node_modules`；因此当构建物存在 `glm/node_modules` 时，全平台统一另生成一条以 `bundled-agents/<平台键>/glm/node_modules` 本身为来源、`glm/node_modules` 为目标的 extraResources 条目，由 `agentBundleExtraResources`（`scripts/agent-bundle-resources.mjs`）生成。afterPack 对全平台检查实际 `resources/glm/node_modules/@napi-rs/keyring` 及目标原生包是否存在，Windows 目标同时检查 `resources/glm/node_modules/koffi` 的入口与原生文件，缺件即失败。验收：暂存与校验函数的隔离测试（含用暂存出的 koffi 真实加载 kernel32）；用 electron-builder 自带的 FileMatcher 与 copyFiles 按 `agentBundleExtraResources` 与 `glm` 条目复制暂存目录，macOS/Linux/Windows 三端均能带上对应 `glm/node_modules` 原生运行库；最终以 afterPack 后实际安装包目录核对，源码或暂存目录存在不代表安装包带上了它。

四办公运行时的唯一构建入口为 dist/server.mjs，开发及生产暂存必须保留整个 dist（面板脚本、CSS、数据与许可），必需路径必须确为文件，目录不能冒充入口。官方seed依据固定definition的mcpServerRelativePath重写PluginHost参数，marker已current也必须修复此前错误的dist/mcp/server.js清单；其他官方插件保原默认入口。验证从隔离暂存与默认seed得到清单，经真实PluginHost启动四服务并读取工具/资源；不得给当前用户缓存手工复制文件冒充产品修复。

构建期按依赖包的 os/cpu 声明排除不兼容目标平台的内容，保留实际依赖闭包、随包 Agent、全部适用内置插件与离线库、许可证。afterExtract 兼容 Builder 当前许可证布局；完整包在 afterPack 后检查真实资产和入口，不能只按源码清单判定。生产打包继续使用既有 bundle 入口、Hub 更新源和 `--publish never`，本地生成安装器、blockmap、latest.yml/preview.yml 与管理员更新说明，不自动上传。

Windows x64 在原 sourcemap 清理同一次 app.asar 解包阶段执行上游按 package.json os/cpu 裁剪，包含嵌套及 scoped node_modules；未声明限制的包保留，符合正向/否定条件的包保留，仅删除明确不兼容的实际包目录，不跟随链接。发生包裁剪也必须触发原候选 asar 重打包，不能只有 sourceMappingURL 变化才写回。其他目标本轮不启用此新增裁剪，不用 Windows 文件合同推及跨平台运行；app.asar 原目标 native/unpack 门禁继续执行。

测试使用宿主机上的本任务隔离目录。启动应用时隔离 HOME/APPDATA/LOCALAPPDATA 与业务数据，不注册系统入口；但 NSIS 安装仍可能更新同身份卸载登记和快捷方式，实际安装前必须核对当前用户及机器范围登记、运行实例和恢复边界，不能把改安装目录当作安装隔离。真实安装、旧版升级、重启、插件旧包升级与数据保留均须实际验证，解包运行不能代替安装验收。

0.0.17 在已验收的侧栏预览与运行中输入改动上递增补丁版本。客户端更新说明只列 HTML 可视化入口、图片缩放拖动及引导行为修复；办公角色与提示词调整随包静默交付，不写入随包 `clientReleaseNotes.json` 或 `latest.yml` / `preview.yml` 的 `releaseNotes`，内部规格和验收记录继续完整保留。两处产品版本、说明版本、构建元信息、Windows 可执行文件及更新清单统一为 0.0.17；以原打包和汇总入口生成本地更新文件，不安装、不上传、不提交或推送源码。旧版证据保持原版本身份，最终校验新版实际包和更新说明，而非改写旧报告冒充新版实测。

0.0.18 的客户端更新说明按 0.0.17 到 0.0.18 的实际差异编写，只列用户可见的新功能，以及 0.0.17 中已存在、本版修复的问题；仅在候选版本内部出现、发布前已修复的缺陷不写入。Hub 服务端变更、插件包的登记顺序与分发版本、管理员操作、用量统计、构建与测试记录不进入客户端说明，由发布手册和管理员更新说明承载。

0.0.19 在 0.0.18 之上交付 Windows 资源管理器右键菜单开关（默认关闭）、项目侧栏每个项目默认只显示 3 条会话、Excel 预览固定浅色底与项目选择菜单的高度约束，并包含 0.0.18 打包之后加入的本机崩溃转储。客户端更新说明只列这些用户可见的变化；Hub 的性能、限速、数据库迁移与管理页变更不进入客户端说明，由发布手册承载。「使用条件」披露两件会离开界面的事实：使用 Hub 受管模型时请求头带会话 ID 与项目名（个人配置的模型不带），崩溃转储只保存在本机。两处 `package.json`、`clientReleaseNotes.json`、构建元信息、Windows x64 安装包与更新清单统一为 0.0.19；远端运行组件的 manifest 目录名与桌面版本号一致，按同一版本另行准备和交付。本地打包不安装、不上传、不提交。

0.0.20 在 0.0.19 之上交付草稿首发后的右侧面板交接修复（规则见 `packages/ui/src/app-shell/draftSidePaneHandover.spec.md`）。0.0.19 的安装包与远端运行组件只在本机构建和验证，没有上传更新服务器，已有客户端会从 0.0.18 直接升级到 0.0.20，所以客户端更新说明按 0.0.18 到 0.0.20 的实际差异编写：保留 0.0.19 列出的新功能、问题修复与「使用条件」，再加入本版的面板修复。按源码对比，该问题在 0.0.18 中已存在，侧栏所有者与草稿首发的相关代码自 0.0.18 起没有变化，因此属于「上一已发布版本中存在、本版修复」的问题。Hub 版本不随客户端递增，沿用 Hub 0.3.0 镜像包。两处 `package.json`、`clientReleaseNotes.json`、构建元信息、Windows x64 安装包与更新清单统一为 0.0.20；远端运行组件的 manifest 目录为 `0.0.20`，按同一版本重新准备，本机的 `0.0.19` 安装包与 manifest 目录不上传。本地打包不安装、不上传、不提交。

0.0.21 在 0.0.20 之上交付两项客户端变更：文件预览头部的「刷新」按钮（规则见 `packages/ui/src/previewPaneRefresh.spec.md`），以及 Bash 输出文件上限降为 1 GiB、命令结束后继续看守残留写入进程（规则见 `apps/tcode-cli/packages/adapters/src/exec/bash-output-limit.spec.md`）。0.0.19 与 0.0.20 的安装包和远端运行组件只在本机构建和验证，截至本次发版没有上传更新服务器，已有客户端会从 0.0.18 直接升级到 0.0.21，所以客户端更新说明按 0.0.18 到 0.0.21 的实际差异编写：保留 0.0.20 列出的新功能、问题修复与「使用条件」，再加入预览刷新按钮、命令输出失控的修复，以及 1 GiB 上限这条使用条件。按源码对比，命令输出失控的问题在 0.0.18 中已存在：Bash 执行适配器的代码自 0.0.18 起没有变化，本机用 0.0.20 的安装包复现，没有运行过 0.0.18，因此属于「上一已发布版本中存在、本版修复」的问题。会话分享列表里发布者的人名标签只改变 Hub 管理页，不进入客户端说明。Hub 升到 0.3.1：新增 `shares.publisher_ip` 列的数据库迁移（`user_version` 由 13 升到 14）和管理页变更；Hub 版本仍独立于客户端，镜像包只读取 `apps/tcode-hub/package.json`。两处 `package.json`、`clientReleaseNotes.json`、构建元信息、Windows x64 安装包与更新清单统一为 0.0.21；远端运行组件的 manifest 目录为 `0.0.21`，按同一版本重新准备，本机的 `0.0.19`、`0.0.20` 安装包与 manifest 目录不上传。本地打包不安装、不上传。

0.0.22 在 0.0.21 之上完成对 ZCode v3.18.2 适用功能的同步与适配，同时完整保留 TCode 既有内网定制（Hub 更新源、零外联与遥测硬编码关闭、WebFetch 私网开关、Bash 1 GiB 上限、预览刷新按钮、草稿首发右侧面板交接、Explorer 右键菜单开关与项目默认显示 3 条会话、受管模型请求归属头与本机崩溃转储）。客户端更新说明按 0.0.21 到 0.0.22 面向客户端用户的实际差异编写：涵盖 Git Worktree 并行任务、内置 `design` 插件（0.7.2）与内置浏览器设计修改写回/设备预设/PNG 与 PDF 导出/本地网页自动刷新/单击 HTML 打开/会话最近访问记忆、输入框编辑已发与排队消息、选中文字批注引用、回复逐词渐显与连续工具分组汇总、分享有效期选择与设置页/网页端分享管理、日/韩/俄三种新界面语言与日期时间格式联动、macOS 字体平滑设置、Session 管理工具、授权直接切换权限模式并记住完全访问、插件自动推荐开关（默认关闭）、项目编辑、每设备记忆开关、使用统计本地不自动过期清除、归档会话永久删除、正文文件链接定位、图片预览操作菜单，以及更新手动确认/关窗续下/代理与自签证书支持、Windows 安装清理与残留旧进程修复、受限环境与特殊字符路径更新修复、工作流沙箱加固、本地凭据无密钥环回退与数据目录迁移一致、内置浏览器键盘输入、对话栏最窄 360px、窄窗设置页排版、项目搜索菜单防误拖、中文与空格路径默认应用打开、添加图片预览丢失、会话前后导航、删/归档关闭关联标签、托盘角标只计本次新增未读、模型失效提示与切换稳定性、工具流兼容与异常数据降级等修复。更新说明不含 Hub 管理后台内部变更、构建与测试记录，不含已排除项（语音输入与麦克风权限引导、云登录与区域 OAuth、Start 套餐与额度核销、手机推送开关、外部机器人通道及 ZCode Sites）。Hub 升到 0.3.2（`apps/tcode-hub/package.json` 独立维护）：新增分享有效期范围推导与设备自助管理 `/api/v1/shares/mine*` 接口及 SQLite 迁移（`user_version` 由 14 升到 15）。两处 `package.json`、`clientReleaseNotes.json`、构建元信息、Windows x64 安装包与更新清单统一为 0.0.22（Electron 44.7.0、Electron Builder 26.17.0）；本次以 `TCODE_ENV=production` 与 `TCODE_SKIP_REMOTE_ASSETS=1` 执行 Windows x64 本地打包，远端运行组件另行按同一版本准备，macOS 与 Linux 安装包及对应实机验收由对应目标机器后续执行，不以 Windows 结果代替；本地打包不自动安装、不上传、不提交。

0.0.16 交付“帮我批准”的模型代审、原版插件路径变量兼容，以及 Hub 插件复用当前 Host 随包 Node 的修复。
开发技能通过同一 Host 提供的显式解释器入口初始化和构建，不要求终端安装系统 Node。更新说明只包含
客户端已实现行为。两处版本号、随包说明、构建元信息、Windows x64 安装包与更新清单保持一致；
插件仍由 Hub 单独安装，本地打包不自动安装客户端或上传自动更新源。

0.0.15 包含内置浏览器同源派生标签页的初始会话存储继承，以及派生普通标签接管后的截图准备与释放修复。沿用既有生产构建、依赖闭包和离线资源校验；两处版本号、客户端更新说明、构建元信息、Windows x64 安装器与更新清单必须一致。本轮只生成本地安装包，不自动安装或上传 Hub。当前全局案件技能是独立用户配置，不将演示账号或案件技能写入通用安装包。

0.0.13 对应既有内网用量统计与客户端问题修复。本轮 ZCode 3.16.2 适配及 Windows 启动修复的产品版本递增为 0.0.14。两份包配置、随包 `clientReleaseNotes.json`、构建元信息、安装器和更新清单须对应同一版本；旧版验收证据保留原版本身份，不能改写为新版的实测结果。版本递增与本地打包不触发提交、推送或发布。

0.0.14 的客户端更新说明仅描述已实现的项目多目录、项目改名与归档、模型和思考菜单、MiMo 模板、Windows 未读提醒、分享、文件与图片操作及相关问题修复。Hub 管理、模型用量统计、源码维护、构建工具和测试记录不进入客户端说明；未引入的上游常驻远端、设备管理、工具搜索及手机布局也不作为新增能力展示。Windows 启动修复明确为受限本机通信的启动检查与失败退出，不宣称改变系统权限或保证所有受限环境可运行。

`clientReleaseNotes.json` 是本版本说明的唯一产品记录。Electron Builder 从它写入安装包与原始更新清单，发布汇总不传 `--notes-file`，直接使用与清单版本一致的同一记录；不以 Git 提交记录、技术审核报告或服务端发布备注替代。当前版本的更新后说明、待安装版本说明和两个发布通道的正文必须与已审核文案一致。

离线打包时可显式传入 `--electron-dist <目录>`，复用预先准备的当前目标平台 Electron 分发目录；它仅转交 electron-builder 的 electronDist 配置，不改变默认下载路径、目标平台、包内原生资源、依赖闭包和更新清单校验。路径从命令调用目录解析；参数缺失、目录不存在或不是目录时，在构建前报错。未提供时保持原打包契约。

本地清理限定在 `.agent-runtime` 中可确认属于测试、缓存和重复构建的路径，执行前列明范围并取得项目所有者同意。保留最新版交付物、必要工具链、构建引用的目录、验收报告与来源记录；对仍使用的路径和无法确认归属的用户资料不执行清理。保留清理清单与失败项，旧证据压缩归档时记录归档位置及哈希。

Windows 清理须保留枚举得到的字面文件名，包括测试夹具中的尾空格；规范化路径只用于验证运行目录边界，不改变实际删除目标。对带尾空格的目录和目录链接分别验证，链接目标在显式清理它之前保持原内容。

发布流程：

1. 修改两处 `package.json` 的版本号。
2. 在每台目标系统的机器上执行 `TCODE_ENV=production pnpm bundle:desktop -- --os <mac|win|linux> --arch <x64|arm64>`，产物在 `packages/desktop/dist`。本地桌面构建可设 `TCODE_SKIP_REMOTE_ASSETS=1`，远端运行组件须按同一版本另行准备和交付。
3. 各次打包的 `dist` 放进同一目录的不同子目录，运行 `node packages/desktop/scripts/collect-release-assets.mjs <产物目录> <发布目录> [--notes-file <说明.md>]`。
4. 把发布目录的全部文件复制到更新服务器的根目录：先复制安装包与 `.blockmap`，最后复制各通道 manifest。

| 平台                        | 安装包                      | 更新资产                                       |
| --------------------------- | --------------------------- | ---------------------------------------------- |
| macOS Apple Silicon / Intel | `.dmg`                      | `.zip`、`.blockmap`、合并后的 `latest-mac.yml` |
| Windows x64 / ARM64         | NSIS `.exe`                 | `.blockmap`、合并后的 `latest.yml`             |
| Linux x64                   | `.deb`、`.rpm`、`.AppImage` | `.blockmap`、`latest-linux.yml`                |
| Linux ARM64                 | `.deb`、`.rpm`、`.AppImage` | `.blockmap`、`latest-linux-arm64.yml`          |

- 打包必须设置 `TCODE_ENV=production`。未设置或取值不是 `production` 时按 test 处理：安装包是 `TCode Preview` 身份，文件名带 `_TEST`，且 Preview 身份禁用自动更新
- 不启用 Apple / Windows 签名和公证；本机打开 macOS 包仍按 README 去掉隔离属性
- `TCODE_SKIP_REMOTE_ASSETS=1` 让 `prepare:runtime-assets` 跳过 `prepare:remote-assets`。后者沿原 `mock-cdn` 组件格式准备远端资源，Node与mise固定24.14.0一致，使用官方 `.tar.gz` 及固定SHA/长度/二进制声明，镜像覆盖仍须同摘要，系统tar/gzip即可解包。`electron-builder.config.js` 不打包 `mock-cdn`；远端manifest与归档必须另行放入Hub `static/zcode/electron/releases`，仅升级桌面或Hub镜像不足以交付远端运行组件，manifest 目录名与桌面版本号一致。见 `scripts/remote-runtime-assets.spec.md`。
- 不另写打包实现，只调度 `packages/desktop/scripts/bundle.mjs`；它以 `--publish never` 调用 electron-builder，打包不上传
- 每台打包机只打本机系统的包。Linux 仍会多打 `.pkg.tar.zst`（electron-builder 现有 pacman target），打包机必须安装 `libarchive-tools`（`bsdtar`），否则 fpm 打 pacman 会以 127 退出，deb/rpm/AppImage 也一起失败
- Linux 按 electron-builder 约定分文件：x64 是 `latest-linux.yml`，arm64 是 `latest-linux-arm64.yml`，不得把 ARM 清单改名或并进 x64 文件。同名 manifest（如 mac 的 arm64 与 x64）由 `collect-release-assets.mjs` 合并
- 发布通道由 manifest 的版本号决定：含 `-`（如 `0.0.2-preview.1`）是预览版，只写 `preview*.yml`；不含 `-` 的正式版同时写 `latest*.yml` 与 `preview*.yml`（内容相同），preview 用户因此不会落后于正式版。通道文件名规则见 `desktop-auto-update.spec.md`
- `collect-release-assets.mjs` 只收集 manifest 引用的安装包及其 `.blockmap`，`win-unpacked`、`.app` 等中间目录里的文件不会混入；manifest 引用的文件缺失、或同一批产物混入多个版本时直接失败，不产生半成品发布目录
- Windows 普通卸载成功后，`build/installer.nsh` 的 `unregisterFileAssociations` 清理当前用户的 Explorer 右键菜单 `HKCU\Software\Classes\Directory\shell\TCode.OpenInTCode` 与 `HKCU\Software\Classes\Drive\shell\TCode.OpenInTCode`，以及 `HKCU\Software\Classes\tcode` 协议项。协议项只在打开命令指向被卸载的 `TCode.exe` 时删除。覆盖更新不清理，协议项在新版本启动时重新注册，Explorer 右键菜单只在设置页已开启时刷新。设置关闭时仅清理指向本安装、由旧版本留下的菜单项。卸载器只能清理当前用户的 HKCU。
- 更新说明写入各通道 manifest 的 `releaseNotes`，应用内更新提示与更新完成后展示；缺省时不展示
- 上传顺序：先传安装包与 `.blockmap`，最后才传各通道 manifest，客户端读到 manifest 时，它引用的文件一定已就绪
- 更新服务器只增不删：历史安装包与 `.blockmap` 保留，供差分更新使用；差分下载按客户端当前版本请求旧版本的 `.blockmap`，缺失或服务器不支持 Range 请求时 electron-updater 退回整包下载。旧版本的清理由运维手动完成
- 更新服务器是静态 HTTP 目录，对不存在的文件必须返回 404，不能像单页应用那样回退到 `index.html`；否则通道 manifest 缺失时客户端拿到的是 200 的 HTML，`electron-updater` 会报解析错误，而不是"通道文件不存在"
- 更新源是明文 HTTP，manifest 里的 sha512 只校验下载完整性，不证明来源。更新服务器必须限定在受信内网，且只有维护者可写；安装包未签名时，能改写该目录的人可以向所有客户端推送任意程序
- 重发较旧版本会把通道 manifest 回滚到旧版本（客户端不会降级，但也拿不到更新的版本），只应在有意回滚时这样做

## 更新服务器

服务器地址固定为 `update-feed.mjs` 里的 `http://192.168.9.164:51234/`，已打包的应用会忽略 `TCODE_UPDATE_FEED_URL` 覆盖（仅未打包的开发态生效）。服务器换 IP 或端口时，同步修改 `update-feed.mjs` 与 `dev-app-update.yml` 并重新打包，已安装的旧客户端仍会请求旧地址。

`packages/desktop/scripts/serve-update-feed.mjs` 是随仓库提供的参考实现，只依赖 Node，不需要安装仓库依赖：

```bash
node packages/desktop/scripts/serve-update-feed.mjs --root <发布目录> [--port 51234] [--host 0.0.0.0]
```

- 只响应 GET 与 HEAD，其余方法返回 405；不存在的文件与目录返回 404，越出发布目录的路径返回 404，畸形的百分号编码返回 400
- 不实现 Range，也不声明 `Accept-Ranges`：electron-updater 的差分下载因此明确失败并退回整包下载。需要差分更新时，换用支持多区间 Range 的静态服务器
- 每次请求都重新读取磁盘，发版时按上传顺序替换发布目录里的文件即可，不需要重启进程
- 每个请求向标准输出写一行日志。开机自启与崩溃拉起由服务器的系统服务负责，脚本不处理

## 运行时外联边界

打包应用运行时只访问内网更新服务器、内网 Hub，以及用户自己配置的模型、MCP、插件市场与网页；Chromium 内建的公网服务不得自行发起请求。

拼写词典是其中已确认的出口：Windows / Linux 的 Electron 用 hunspell 检查拼写，Session 创建后 Chromium 会立即为默认语言 `en-US` 从 `redirector.gvt1.com` 下载词典，并被重定向到 `gvt1-cn.com` 边缘节点，URL 参数里带有出口 IP。Electron 41 下实测 `session.setSpellCheckerEnabled(false)`、`webPreferences.spellcheck: false`、`--lang`、`--disable-spell-checking` 都不能取消这次下载，`setSpellCheckerDictionaryDownloadURL` 只是把请求改投别处；只有在下载发起之前把该 Session 的词典语言清空，才不会发出请求。

- 拼写检查在 `app` 的 `session-created` 事件里统一关闭：每个 Session 创建的同一同步时刻调用 `setSpellCheckerLanguages([])` 与 `setSpellCheckerEnabled(false)`。默认 Session、内置浏览器 partition、`<webview>` 自建的 partition 与浏览器录像的临时 partition 都由它覆盖，新增 Session 不需要再单独处理
- 监听在主进程入口模块求值阶段（`ready` 之前）注册。不能放到需要 `await` 的网络策略之后逐个补设：`ready` 处理函数最先访问默认 Session 与内置浏览器 partition，随后每个 `await` 都会让下载抢在补设之前发起
- 不预置假词典文件，也不靠改下载地址规避
- 内置终端在启动 shell 前关闭 PowerShell 自身的后台更新检查与遥测，规则及验收见 `packages/services/src/terminal/terminal-network.spec.md`；不修改用户系统环境。

## 所有者

开发态、远端准备和桌面打包都会生成 Agent 暂存目录。每次重新生成都要保留 `packages/bundled-skills/skills/dynamic-workflows` 下的 `SKILL.md`、`patterns.md`、`examples.md`。这些文件属于内置技能，独立于插件清单。

共用暂存入口负责复制并验证技能。即使显式跳过准备或构建，桌面打包也要在调用 electron-builder 前和最终 `resources/glm` 中分别核验这三份文件。文件缺失、为空或类型错误时报告实际路径并停止交付。验收包含远端准备后继续打包、缺件拦截和完整包读取。

`bundle.mjs` 是打包的唯一入口，每次只打本机系统。`collect-release-assets.mjs` 汇总产物、合并 manifest、按通道写出 manifest。`update-feed.mjs` 是更新服务器地址与通道命名的唯一来源，`dev-app-update.yml` 必须与它一致（有单测）。`serve-update-feed.mjs` 提供发布目录。发布目录复制到更新服务器由人工完成。

`desktopSpellcheckPolicy.ts` 是拼写检查开关的唯一写入点；`desktopNetworkPolicy.ts` 只负责代理与证书。

## Browser Use 与共享 REPL 暂存

开发构建和生产准备共用 official-runtime-plugin-assets.mjs 的 Browser Use、node-repl-host 资产声明。stageAgentBundle 在写入CLI后同时复制这两项及内容插件，验证声明的每个 requiredRuntimePaths/requiredSeedPaths 是实际文件；缺失直接失败，不能用其他工作目录或旧缓存补齐。Browser Use 必须在隔离HOME首启真实出现在插件列表，共享 node-repl-host 必须已种入缓存、运行协议保留该条目，用户界面仍按 isUserFacingPlugin 的完整官方 ID 规则隐藏；没有Desktop browser bridge不会删除插件条目，只影响实际浏览器调用可用性。

## 验收

- 0.0.17 的两处版本、随包更新说明、构建元信息、实际 Windows 可执行文件与通道清单版本一致；两通道正文与唯一说明记录相同，只包含已确认的三项公开更新，不出现办公角色或提示词调整。包内仍保留已验收的新功能与办公模式实现。
- 未设置 `TCODE_ENV=production` 时产物带 `_TEST` 后缀且应用名为 `TCode Preview`，不能作为正式发布包
- 汇总预览版后只有 `preview*.yml`，不会覆盖服务器上已有的 `latest*.yml`；汇总正式版后 `latest*.yml` 与 `preview*.yml` 内容一致
- 请求更新服务器上不存在的文件（如尚未发布的 `preview.yml`）返回 404
- `serve-update-feed.mjs` 完整返回 manifest 与安装包、忽略 `?noCache=` 查询串、`HEAD` 不带正文、拒绝 `..` 与 `%2e%2e` 越界、带 `Range` 的请求得到完整内容且响应不含 `Accept-Ranges`（有单测）
- 没有 manifest、引用的安装包缺失、多个版本混在一起时，汇总失败且不创建发布目录
- 汇总只复制 manifest 引用的安装包与 `.blockmap`，`win-unpacked` 里的同扩展名文件不会进入发布目录
- Linux ARM64 必须产出 `latest-linux-arm64.yml`；只有 `latest-linux.yml` 视为发布缺陷，安装包即使打完也不能当成功
- 每个新建的 Session 在创建时已清空词典语言并关闭拼写检查（有单测）；打包应用运行期间的 NetLog 里没有对 `gvt1.com` 的请求，也不会创建 `Dictionaries` 目录
- Windows 安装并启动一次后卸载，上述三处 HKCU 注册表项不再存在；覆盖更新后它们仍存在
- 资产名符合 `TCode-<version>-<mac|win|linux>-<arch>.<ext>`
- 0.0.14 的包配置、随包更新说明、构建元信息、实际运行版本和更新清单一致；新安装及更新后首次打开显示 0.0.14 的已审核客户端内容，确认后不重复。旧版原验收记录仍可追溯。
- 0.0.14 的 `latest.yml`、`preview.yml` 和随包更新记录正文一致，不包含 Hub 管理、用量统计、构建与测试记录；安装包、blockmap 的文件名、长度与 SHA-512 对应同一组产物。
- 清理只删除已同意且位于 `.agent-runtime` 内的临时路径，不跟随目录链接删除外部文件；清理前后核对最新版交付物的哈希，并记录释放空间和跳过项。
- Linux 打包机缺少 `bsdtar` 造成的失败，视为打包环境缺陷，不是打包脚本缺陷

# 0.0.10 更新刷新与说明

已发现但未下载的版本不是检查终态：自动轮询与手动检查均重新读取 Hub 当前频道。并发检查复用原检查所有者，下载中不切换目标。失败保留上次可用版本。已发布旧客户端无法通过 Hub 改写本地逻辑，验证和说明须区分旧客户端重启检查与新版刷新修复。

每次发布在版本记录中填写客户端更新内容，更新源和安装包共用该记录；客户端显示的更新记录不包含使用统计上报或 Hub 的功能更新，纯 Hub 变更留空。这只约束更新记录文案，不改变统计上报或 Hub 功能。更新后首次打开显示当前版本的非空说明，关闭后持久化确认，其他窗口及后续启动不重复。手动安装同样读取随包记录，不能展示旧版本说明。说明弹窗长内容可滚动，支持键盘关闭，确认失败保留重试。

随包记录对当前安装版本的客户端说明具有最终解释权；内容为空时清除同版本遗留说明，不把服务器侧备注当作客户端更新内容。尚未安装的更高版本说明仍保留，用于原有待安装状态恢复。
