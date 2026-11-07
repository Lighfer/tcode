# 联网工具开关（WebFetch / WebSearch）

## 产品规则

- 设置 → 常规里有两个开关，默认都关闭；关闭时不注册对应工具，也不会发出任何请求。
- 开关只影响之后新建的会话和应用重启后恢复的会话，已打开的会话保持原来的设置。
- WebFetch 只访问公网地址：`localhost`、`*.localhost`、`*.local`、回环、私网、链路本地和其他保留地址一律拒绝，开启开关也不放行。拒绝提示为中文，说明这是出于安全考虑的限制，并建议改用文件工具或终端。
- WebSearch 依赖模型提供商的原生搜索能力：只有当前所用模型在模型设置里声明了“原生联网搜索”时才有搜索；模型不支持时，开启开关也不会产生搜索。设置页的说明文字写明这一点。

## 所有者

- 开关与说明文字：`WebToolsSettings.tsx`，文案在 `zh-CN.ts` / `en-US.ts` 的 `settings.webFetch*`、`settings.webSearch*`。
- 地址拒绝规则与提示：`apps/tcode-cli/packages/core/src/tool/handlers/webfetch-egress-guard.ts`（出站层）和 `webfetch-url.ts`（URL 形态层）。

## 验收

- 对 `localhost`、`127.0.0.1`、`192.168.x.x`、`10.x.x.x`、`[::1]` 抓取，返回中文拒绝原因，且包含“安全”限制说明；公网地址不受影响（`webfetch-egress-messages.test.ts`）。
- 设置页 WebFetch、WebSearch 的说明文字分别写明公网限制与原生搜索前提。
