# Git 源码还原与固定资源

## 规则与边界

- Git 检出包含构建、内置插件与既有完整包契约测试所需的固定资源。开发机安装 `mise.toml` 的 Node / pnpm 并按锁文件安装依赖后，不需要复制另一台机器的 `.codex-runtime` 或仓库外来源目录。
- `.codex-runtime` 只持有可再生的工具链、缓存、解包目录、测试数据、日志和输出；凭据及个人数据始终忽略。不得将整个目录纳入 Git。
- 主锁文件不登记 `.codex-runtime` 的临时 QA 工程。bootstrap 使用 `--frozen-lockfile`，缺少同步的锁文件时失败，不在初始化时重新选择依赖版本；正常开发调整依赖时显式执行 `pnpm install` 并审核锁文件。
- Visualize / Gen UI 的四个离线库、四份许可证及固定版本清单保存在已有 `assets/vendor` 中。它们是源码资源，不是下载缓存；按清单校验固定字节，不做格式改写。带 sourceMappingURL 的上游分发文件只复用既有打包策略移除映射注释，并在清单记录原始哈希与适配说明，避免 afterPack 再改文件而使随包完整性失效；库 API 与许可证不变。
- Gen UI 沙箱的 `genUiTweakRuntime.js`、配套 `.d.ts` 及无状态 `genUiTweakHelpers.js` 是 JavaScript 源码和类型边界，不是 TypeScript 生成物。三个文件精确例外纳入 Git；仅将值校验、目标快照与有界载荷序列化提取为无状态辅助函数以满足既有文件规模门禁，panels、preview、队列仍由原运行时唯一持有。既有 `genUi.ts` 调用及注册／预览／销毁事件顺序保持不变，并用原实现做等价回归。
- `assets/runtime-manifest.json` 只记录当前实际复制的 CSS、inner kit 与 calendar。Tweak 实现由沙箱入口编入 `gen-ui.js`，不再将不存在的旧 `tweak.js` 当作静态资源；inner kit 的校验值对应当前离线资源改写后的原文件。
- Computer Use 是 Hub 独立分发的 Windows x64 插件，不新增桌面首装捆绑或自动发布。原版组件最小构建输入与已发布 0.6.5 的完整分发基线分别保存在 `apps/tcode-cli/dependencies/computer-use`。前者用于重建插件，后者用于跨平台的真实包安装／升级契约；两者职责不同，不用虚假原生文件替代。
- 原版输入仅收录 `package-plugin.mjs` 使用的 SDK、清单、技能、文档、共享运行时、helper 与实际依赖，以及来源清单。原安装器、参考截图、提取工具和无关应用组件不入库。原版 `ax_native.node` 保持不变，来源与许可证一并保留。

## 所有者与流程

`scripts/source-assets.mjs` 是固定资源清单解析与校验的唯一所有者；`scripts/computer-use/source-archive.mjs` 只负责将已校验的来源 ZIP 解到调用方的隔离目录。既有插件打包器继续负责适配与生成 ZIP，既有 Hub 测试继续负责发布、安装与升级。

```text
Git 固定资源 → source-assets 校验 → bootstrap / desktop runtime 构建
           ├→ 原版输入 ZIP → 隔离解包 → 既有插件适配与 Windows 编译 → 输出 ZIP
           └→ 已发布 ZIP → 隔离测试夹具 → 既有 Hub / 客户端安装与升级契约
```

- `pnpm verify:source-assets` 不需要先安装 npm 依赖，只读取仓库内的资源。bootstrap 与桌面运行时准备在开始昂贵构建前执行同一检查。
- 缺失、大小不符、哈希不符或清单路径无效时直接失败，错误指出具体资源；不从网络或本地旧产物回退，不写入运行时开关。
- 插件打包未传 `--source` 时从 Git 内的原版输入解包；显式 `--source` 继续支持既有 `zcode-reverse` 目录布局。Windows 桥接程序仍在 Windows x64 用系统 .NET 编译器生成，不伪造跨平台编译成功。
- Hub 测试默认固定到已入库的完整分发基线，不再选择 `.codex-runtime` 中的“最新”包。`TCODE_CUA_TEST_ARCHIVE` 保留为显式测试输入，错误输入直接报错。
- 不改变产品、Hub 或插件版本，不上传安装包、更新清单或插件。

## 验收

1. 仅用 Git 文件生成隔离源码副本，不复制旧的生成物；删除或没有历史运行目录不影响固定资源检查。
2. 离线库清单中的全部资源和许可证通过原有完整性校验；缺失或改动时失败。
3. Computer Use 两份归档通过版本、长度和 SHA-256 校验，来源输入能生成完整插件；原有显式来源入口仍可用。
4. Hub 完整包发布／下载／安装／重装／升级／篡改回滚契约及 `tcode-cua` 的完整性检查实际执行，默认不需要测试输入环境变量。
5. 隔离源码按锁文件安装依赖，执行 bootstrap、类型、Lint、架构检查和 Windows x64 生产打包；检查真实包中的 Agent、内置插件、Gen UI 离线资源。其他系统由对应设备复验，不以 Windows 结果代替。
6. 文档给出新设备命令、网络和系统工具边界，区分 npm / Electron 构建缓存与必须由 Git 提供的产品资源。

# Hub 离线插件固定输入

`apps/tcode-cli/dependencies/offline-plugins/manifest.json` 记录 video2code 和指定界面插件的原版完整分发包，
以及离线运行所需的第三方输入。来源、版本、许可证、文件名、字节数和 SHA-256 必须完整。
`scripts/source-assets.mjs` 是解析与完整性校验的唯一入口，插件准备脚本复用它返回的已验证路径。
缺少归档、清单结构或路径非法、长度或摘要不符立即失败；不扫描 `.codex-runtime`，不联网补齐。
第三方输入按原字节保留，新组装包及解包目录仍位于 `.codex-runtime`。
