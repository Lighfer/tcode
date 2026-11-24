# 扩展进程协议

本模块是扩展进程、Window Host、Renderer 三方共用的唯一定义，只含 schema、类型与纯函数。

- 清单校验分两步：先只读 `engines.zcode`（不兼容判 `incompatible`，不再看其余字段），再严格校验整个 `extension`（未知字段判 `invalid`，带字段路径）。
- 入口条目在清单顶层 `slots`（`manifestSlots.ts`），条目用 `target` 指向打开对象，`target` 只能有 `view`、`command`、`surface`、`tool` 中的一个键。未知插槽 id 忽略并记诊断；条目内的未知字段、超出上限、target 不被插槽接受、引用的视图或命令不可用，都只让该条目不可用（带字段路径）。
- `EXTENSION_SLOTS` 是插槽 id 的唯一定义，每个插槽声明它接受的 target 种类与每插件上限；插槽自己的条目字段写在 `itemFields`（`file.viewer` 的 `fileExtensions`），清单校验把它并进严格对象，别的插槽写了它按未知字段处理。五个插槽为 `composer.status`、`sidePane.launcher`、`nav.primary`、`file.viewer`、`composer.mention`。插槽可以声明 `commandResult`（`composer.mention` 用 `tcodePluginMentionItemsSchema`，与 CLI 共用）。静态表的 `file.viewer` 条目带小写去重后的 `fileExtensions`。
- 静态表（`staticTable.ts`）：唯一 owner 是 Window Host。`resolvePluginManifest` 把一个插件的 `plugin.json` 校验成静态表的一项和扩展声明；静态表带 `rev`，整份替换。
- 贡献表快照与增量共用 `rev`，每代际内单调递增，只含运行状态（`resolved`、`activating`、`active`、`failed`）与插槽动态值。`applyContributionMessage` 是接收方唯一的合入规则：新 gen 快照整份替换；增量必须同 gen 且 rev 更大，没有底稿的增量丢弃。
- 档位与协议（`grants.ts`）：档位 `sessions.read`、`sessions.write`、`sessions.fullAccess`、`notifications`；能力表每行的 `grant` 是 `none` 或一个档位，可选 `protocol`（`sessions` 或 `rows`）。`EXTENSION_API_VERSION` 为 `1.4.0`，类型包 `@tcode/plugin-api` 的 version 与它相同。
- 能力表 `EXTENSION_CAPABILITIES` 是能力的唯一定义；`ExtensionContext` 的能力部分由它推导。
- 跨进程的形状不含函数、`AbortSignal`；需要取消的调用设计显式 cancel 方法。
- 给类型包 `@tcode/plugin-api` 的推导类型也定义在这里：`ExtensionCapabilityInput<K>` / `ExtensionCapabilityOutput<K>`、`SessionAction` / `SessionActionInput<A>` / `SessionActionResult<A>`、`SessionRow`、`ManifestSlotTarget`、`ManifestSlots`。类型包只转出，不另写类型。
