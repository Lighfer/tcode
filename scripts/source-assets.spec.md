# Git 源码还原与固定资源

## 规则与边界

- Windows 原生工具 ZIP 在验证原固定归档 SHA-256 后，复制到本次提取函数独占的临时目录并以短名 `source.zip` 再核同一摘要，再交 PowerShell 5 的 `Expand-Archive`。这是其长归档路径限制的本地适配，不改变来源、校验或目标文件验证，也不修改系统长路径设置；临时副本仍随原 `finally` 清理。
- Git 检出包含构建、内置插件与既有完整包契约测试所需的固定资源。开发机安装 `mise.toml` 的 Node / pnpm 并按锁文件安装依赖后，不需要复制另一台机器的 `.agent-runtime` 或仓库外来源目录。
- `.agent-runtime` 只持有可再生的工具链、缓存、解包目录、测试数据、日志和输出；凭据及个人数据始终忽略。不得将整个目录纳入 Git。
- 主锁文件不登记 `.agent-runtime` 的临时 QA 工程；固定资源门禁同时拒绝遗留 `.codex-runtime` 的 QA 工程路径。bootstrap 使用 `--frozen-lockfile`，缺少同步的锁文件时失败，不在初始化时重新选择依赖版本；正常开发调整依赖时显式执行 `pnpm install` 并审核锁文件。
- Visualize / Gen UI 的四个离线库、四份许可证及固定版本清单保存在已有 `assets/vendor` 中。它们是源码资源，不是下载缓存；按清单校验固定字节，不做格式改写。带 sourceMappingURL 的上游分发文件只复用既有打包策略移除映射注释，并在清单记录原始哈希与适配说明，避免 afterPack 再改文件而使随包完整性失效；库 API 与许可证不变。
- Gen UI 沙箱的 `genUiTweakRuntime.js`、配套 `.d.ts` 及无状态 `genUiTweakHelpers.js` 是 JavaScript 源码和类型边界，不是 TypeScript 生成物。三个文件精确例外纳入 Git；仅将值校验、目标快照与有界载荷序列化提取为无状态辅助函数以满足既有文件规模门禁，panels、preview、队列仍由原运行时唯一持有。既有 `genUi.ts` 调用及注册／预览／销毁事件顺序保持不变，并用原实现做等价回归。
- `assets/runtime-manifest.json` 只记录当前实际复制的 CSS、inner kit 与 calendar。Tweak 实现由沙箱入口编入 `gen-ui.js`，不再将不存在的旧 `tweak.js` 当作静态资源；inner kit 的校验值对应当前离线资源改写后的原文件。
- Computer Use 是 Hub 独立分发的 Windows x64 插件，不新增桌面首装捆绑或自动发布。原版组件最小构建输入与完整分发基线（原字节 0.6.5，以及实际构建的 0.6.6、0.6.7、0.6.8）分别保存在 `apps/tcode-cli/dependencies/computer-use`。前者用于重建插件，后者用于跨平台的真实包安装／升级契约；两者职责不同，不用虚假原生文件替代。
- 原版输入仅收录 `package-plugin.mjs` 使用的 SDK、清单、技能、文档、共享运行时、helper 与实际依赖，以及来源清单。当前原版输入为 ZCode 3.17.2；完整分发夹具分别保留原字节 0.6.5、实际构建的 0.6.6 与修复版 0.6.7，以验证真实旧包逐级升级，禁止只改旧包版本元数据；已入库版本的字节不再改变，新的修复使用新版本号并在清单中新增条目。原安装器、参考截图、提取工具和无关应用组件不入库。原版 `ax_native.node` 保持不变，来源与许可证一并保留。

## 所有者与流程

`scripts/source-assets.mjs` 是固定资源清单解析与校验的唯一所有者；`scripts/computer-use/source-archive.mjs` 只负责将已校验的来源 ZIP 解到调用方的隔离目录。既有插件打包器继续负责适配与生成 ZIP，既有 Hub 测试继续负责发布、安装与升级。Windows光标私有IPC契约源码由 packages/tcode-cua/windows-ghost-session.cjs 单独拥有，打包器复制同一文件到helper适配目录并记录来源哈希；不从任务缓存选取协议实现，不改变原native字节。

宿主与截图契约的已恢复第三方模块由 `recover-original-module.mjs` 按 AST 收集明确符号及依赖，不执行应用入口。恢复工具的 sourceVersion 仅记录固定来源版本（缺省保持旧 3.14.5），新来源必须显式传入真实版本并保留输入/输出哈希。新恢复先在任务目录比较公开契约与实际调用方，再决定是否替换正式 vendor；开源占位模块不能作为已分发版本没有更新的证据。

```text
Git 固定资源 → source-assets 校验 → bootstrap / desktop runtime 构建
           ├→ 原版输入 ZIP → 隔离解包 → 既有插件适配与 Windows 编译 → 输出 ZIP
           └→ 已发布 ZIP → 隔离测试夹具 → 既有 Hub / 客户端安装与升级契约
```

- `pnpm verify:source-assets` 不需要先安装 npm 依赖，只读取仓库内的资源。bootstrap 与桌面运行时准备在开始昂贵构建前执行同一检查。
- 缺失、大小不符、哈希不符或清单路径无效时直接失败，错误指出具体资源；不从网络或本地旧产物回退，不写入运行时开关。
- 插件打包未传 `--source` 时从 Git 内的原版输入解包；显式 `--source` 继续支持既有 `zcode-reverse` 目录布局。Windows 桥接程序仍在 Windows x64 用系统 .NET 编译器生成，不伪造跨平台编译成功。
- Hub 测试默认固定到已入库的完整分发基线，不再选择 `.agent-runtime` 中的“最新”包。`TCODE_CUA_TEST_ARCHIVE` 保留为显式测试输入，错误输入直接报错。
- 固定资源门禁本身不自动升级或发布产品、Hub 或插件，不上传安装包、更新清单或插件。

## 验收

1. 仅用 Git 文件生成隔离源码副本，不复制旧的生成物；删除或没有历史运行目录不影响固定资源检查。
2. 离线库清单中的全部资源和许可证通过原有完整性校验；缺失或改动时失败。
3. Computer Use 原版输入和四个真实分发归档（0.6.5、0.6.6、0.6.7、0.6.8）通过版本、长度和 SHA-256 校验，来源输入能生成完整插件；原有显式来源入口仍可用。
4. Hub 完整包发布／下载／安装／重装／升级（0.6.5 → 0.6.6 → 0.6.7 逐级）／篡改回滚契约及 `tcode-cua` 的完整性检查实际执行，默认不需要测试输入环境变量。
5. 隔离源码按锁文件安装依赖，执行 bootstrap、类型、Lint、架构检查和 Windows x64 生产打包；检查真实包中的 Agent、内置插件、Gen UI 离线资源。其他系统由对应设备复验，不以 Windows 结果代替。
6. 文档给出新设备命令、网络和系统工具边界，区分 npm / Electron 构建缓存与必须由 Git 提供的产品资源。

# Hub 离线插件固定输入

`apps/tcode-cli/dependencies/offline-plugins/manifest.json` 记录 video2code 和指定界面插件的原版完整分发包，
以及离线运行所需的第三方输入。来源、版本、许可证、文件名、字节数和 SHA-256 必须完整。
`scripts/source-assets.mjs` 是解析与完整性校验的唯一入口，插件准备脚本复用它返回的已验证路径。
缺少归档、清单结构或路径非法、长度或摘要不符立即失败；不扫描 `.agent-runtime`，不联网补齐。
第三方输入按原字节保留，新组装包及解包目录仍位于 `.agent-runtime`。

九个Craft初始化适配由`scripts/offline-plugins/craft-initialization.mjs`在原UI打包器中应用，来源仍是
本清单已验证的官方0.2.4归档，不读取运行目录中的手改缓存。新包使用0.2.6-tcode.1，逐包记录原panel与
输出panel长度、SHA-256和适配原因；原Server、WASM及许可证不变。UI输出遇到已有异字节ZIP必须拒绝，
另选独立输出目录；旧0.2.5-tcode.1实际发布包作为升级/回退基线保留，不通过重建覆盖。

## Hub 随包技能固定输入

`apps/tcode-cli/dependencies/hub-skills` 保存两个真实已发布的完整 `.tcode-skill`、来源与许可证清单，以及实际离线执行生成的 `verification.json`。固定 Archify 3.0.1（源提交7f483b61e8f68d0d5c3219d2c943c5381c8db0b1）和 UI UX Pro Max 1.0.0-50d8a7de0900（源提交50d8a7de0900119855614541f15a1a616691eb33），不以准备流程的默认latest替换同版本原字节。

`source-assets.mjs` 是清单、包与proof摘要及许可证校验的唯一所有者。Hub `stage-skill-bundles.mjs` 默认读取Git固定输入，保留显式 `TCODE_HUB_SKILLS_DIR` 覆盖；显式覆盖仍须提供与两包摘要一致的真实离线执行记录，不能跳过校验。缺少包、proof、许可证、长度或SHA不符立即失败，不扫描旧运行目录或联网补齐。仅Git源码还原可以构建Hub镜像，不需要复制旧机器的技能验证目录。

proof声明必须由实际运行结果产生，不能把上游manifest的offlineVerified当测量。本次原字节与对应官方ZIP/Git blob逐项相等，运行时对照固定官方Node/Python发布文件；隔离QA使用包内Node执行十示例validate/deliver/check三门、包内Python执行十二领域/三栈/设计系统检索，并核原文件未变。未运行browser-check、技能安装维护或GUI的范围仍明确保留，不用这份proof宣称全部客户端验收完成。

## MCP 随包 npm 固定输入

在目标目录同卷的临时目录解包并核验固定 npm 后，直接以核验过的 `package/` 替换 `npm/`。Windows 文件句柄暂时占用时，仅对目录重命名的 `EPERM`、`EBUSY` 做有限重试。其它错误或重试耗尽时恢复之前的完整目录并使构建失败；恢复也失败时保留原目录并报告位置。新旧版本不能在一个目录里混合。

`apps/tcode-cli/dependencies/node-runtime/manifest.json` 声明完整 npm 11.9.0 官方 tarball。它是产品离线运行输入，不是开发 Node/pnpm 工具链缓存；普通开发 Node 仍按 mise 和文档准备。`source-assets.mjs` 唯一验证来源地址、版本、长度、SHA-256/SHA-512 与许可证，桌面准备从这份固定输入完整 stage 到 `glm/node-runtime/npm`，不登记会向 hoisted bin 写入 npm/npx 的开发依赖。新设备不需要复制本机 QA Node/npm。测试验证完整依赖与许可证、两条 CLI 入口、Node 24.14 与 Electron 44 的离线执行、缺失/篡改门禁；用户未显式配置联网工具时不自动联网安装包。

远端Node组件与mise固定24.14.0一致，四目标官方分发URL/长度/归档与二进制SHA及许可证声明保存在third-party/runtime/remote-node-distributions.json，由source-assets唯一解析。门禁只验证Git固定元数据和声明原文，不读取普通下载缓存、不自动联网。原prepare-prebuilds负责明确下载/镜像准备和同摘要字节验证；不把旧22缓存因路径存在就冒充24，不把普通Node下载归档纳入源码输入。完整远端交付见scripts/remote-runtime-assets.spec.md。

## 运行目录迁移

运行根由 `.codex-runtime` 整体迁为 `.agent-runtime`；现行构建、测试与操作入口统一使用新根。迁移前不跟随 ReparsePoint 记录链接类型及原始目标，内部绝对目标按相对位置映射，外部目标保持；碰撞或所有权不明时暂停，不合并覆盖。可再生依赖按既有锁文件和固定工具链还原，输入不足明确标记待还原，不修改历史日志、来源清单或已发布归档字节。历史文档中的旧根通过本次迁移记录映射查找，规格内既有验收目录的根名更新不代表重新执行过历史验收。
