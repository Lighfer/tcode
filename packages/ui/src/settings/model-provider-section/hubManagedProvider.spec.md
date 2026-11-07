# 模型设置页：Hub 受管供应商与刷新

## 受管供应商的访问密钥状态

受管供应商（`managedBy === "hub"`）的卡片只读，访问密钥一栏如实显示三种状态之一：

| 状态             | 判断                                                                        | 文案键             |
| ---------------- | --------------------------------------------------------------------------- | ------------------ |
| 个人密钥         | 本机为该供应商保存了个人密钥                                                | `hub.key.personal` |
| Hub 提供的密钥   | 没有个人密钥，且生效配置里的密钥不是空值或占位值                            | `hub.key.shared`   |
| Hub 没有配置密钥 | 没有个人密钥，且生效配置里的密钥为空或等于 `HUB_MANAGED_NO_KEY_PLACEHOLDER` | `hub.key.missing`  |

Hub 没有给模型配置密钥时，客户端为满足 Registry 的非空认证字段写入固定占位值，请求头带的是这个占位值，不代表凭据。此时不能显示“正在使用 Hub 提供的访问密钥”。共享密钥本身不回显。

判断由 `lib/hubManagedKeyState.ts` 的 `resolveHubManagedKeyState` 持有；占位值常量 `HUB_MANAGED_NO_KEY_PLACEHOLDER` 由 `@tcode/provider` 导出，写入方（`hub-managed-release.ts`）和显示方共用同一个常量。

## 页面右上角“刷新”

按钮只重新读取本机的供应商列表，不向 Hub 发请求；Hub 的模型配置靠控制通道自动推送，无需手动刷新。读取很快，所以结束后必须给出结果提示：成功提示“已重新读取模型配置”并说明 Hub 配置自动同步，失败提示失败并写 warn 日志。结果由 `modelProviderActions.ts` 的 `refreshModelProviderSection` 通过 `notify` 回传，页面用 toast 展示。

## 验收

- Hub 上没有设置 Key 的模型配置，设置页显示“Hub 没有为该模型配置访问密钥……”，而不是“正在使用 Hub 提供的访问密钥”（`hubManagedKeyState.test.ts`）。
- 点击刷新后出现结果提示；读取失败时出现失败提示（`modelProviderRefresh.test.ts`）。
