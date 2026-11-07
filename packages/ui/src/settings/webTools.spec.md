# 联网工具开关（WebFetch / WebSearch）

## 产品规则

- 设置 → 常规里有三个开关，默认都关闭：网页抓取（WebFetch）、允许网页抓取访问本机和内网、网络搜索（WebSearch）。网页抓取或网络搜索关闭时，不注册对应工具，也不会发出任何请求。
- 开关只影响之后新建的会话和应用重启后恢复的会话，已打开的会话保持原来的设置；子代理沿用创建它的会话的设置。
- WebFetch 默认只访问公网地址：`localhost`、`*.localhost`、`*.local`、回环、私网、链路本地和其他保留地址一律拒绝，仅开启网页抓取开关不放行。拒绝提示为中文，说明这是出于安全考虑的限制，并建议改用文件工具或终端，或在设置里开启“允许网页抓取访问本机和内网”。
- “允许网页抓取访问本机和内网”（内网开关）默认关闭，只在网页抓取开启时可操作；关闭网页抓取不会清除它的取值。开启后：
  - 放行 `localhost`、`*.localhost`、`*.local`、不含点的内网主机名（如 `http://wiki/`），以及回环（`127.0.0.0/8`、`::1`）、私网（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`）和 IPv6 唯一本地（`fc00::/7`）的字面地址，含 IPv4 映射与 NAT64 写法。
  - 链路本地（`169.254.0.0/16`，含云元数据地址 `169.254.169.254`；`fe80::/10`）、未指定（`0.0.0.0/8`、`::`）、广播、组播、运营商级 NAT（`100.64.0.0/10`）、基准测试（`198.18.0.0/15`）及其他保留地址仍然拒绝；提示写明即使开启内网访问也不放行这些地址。
  - 指向上述放行目标的 `http` 地址不再升级为 `https`，因为内网服务通常没有受信任的证书；公网地址仍按原规则升级。
  - 内网页面内容与公网内容一样可能连同处理提示发送给模型，设置页说明文字写明这一点。
  - 不改变代理规则：配置了 HTTP 代理时，内网地址是否走代理仍由 `NO_PROXY` 决定。
- 内网开关关闭时，上述放行目标的拒绝行为与提示保持不变；缓存里的内网抓取结果也不会在关闭后继续返回。
- WebSearch 依赖模型提供商的原生搜索能力：只有当前所用模型在模型设置里声明了“原生联网搜索”时才有搜索；模型不支持时，开启开关也不会产生搜索。设置页的说明文字写明这一点。

## 所有者

- 开关与说明文字：`WebToolsSettings.tsx`，文案在 `zh-CN.ts` / `en-US.ts` 的 `settings.webFetch*`、`settings.webSearch*`。
- 设置取值：`webFetchEnabled`、`webFetchPrivateNetworkEnabled`、`webSearchEnabled`（`validationAppSettings.ts`），随配置备份迁移；Host 在会话创建与恢复时通过运行时偏好交给 Agent（`tcodeSessionRuntimePreferencesResultSchema`，旧 Host 缺字段按关闭处理）。
- 会话内取值的所有者：Agent 的会话运行时配置 `webFetchPrivateNetworkEnabled`，经工具执行上下文交给 WebFetch；不另存全局状态。
- 地址放行规则与拒绝提示：`apps/tcode-cli/packages/core/src/tool/handlers/webfetch-egress-guard.ts`（出站层）和 `webfetch-url.ts`（URL 形态层）；两层读同一个内网开关取值。

## 验收

- 内网开关关闭：对 `localhost`、`127.0.0.1`、`192.168.x.x`、`10.x.x.x`、`[::1]` 抓取，返回中文拒绝原因，且包含“安全”限制说明；公网地址不受影响（`webfetch-egress-messages.test.ts`）。
- 内网开关开启：上述地址与 `*.local` 主机名不再被拒绝，`http` 地址保持原协议；`169.254.169.254`、`0.0.0.0`、`[fe80::1]`、组播、`100.64.0.1` 等仍被拒绝，提示为中文；公网 `http` 地址仍升级为 `https`（`webfetch-private-network.test.ts`）。
- 开启后再关闭：同一个 URL 不再从缓存返回，而是回到拒绝（`webfetch-private-network.test.ts`）。
- 设置页 WebFetch、内网开关、WebSearch 的说明文字分别写明公网限制、内网放行范围与内容会发送给模型、原生搜索前提；网页抓取关闭时内网开关不可操作。
- 设置默认值、补丁、旧 Host 缺字段和配置备份见 `webToolPreferences.test.ts`。
