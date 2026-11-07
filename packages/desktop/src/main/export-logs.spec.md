# 日志导出

## 背景及规则

导出日志把应用数据目录、Agent 运行日志（`~/.tcode/cli/log`，只保留最近 3 天）、Agent 配置、模型请求记录（`~/.tcode/cli/rollout`）和 Computer Use Helper 诊断打成 zip，用于排障反馈。凭据文件、高频协议流和非日志目录按名称排除。

**导出前确认**

- 手动导出必须先让用户确认。对话框写明：日志包含最近会话的完整模型请求与回复原文（含用户消息和系统提示词）以及任务索引等运行数据，密钥类字段已替换为占位符，对外分享前请自行检查。
- 用户取消时不生成任何文件，返回 `{ success: false, cancelled: true }`；界面不提示错误。
- 界面菜单与原生应用菜单都进入同一个 `exportLogs()`，确认只在这里实现一次。
- 反馈附带完整日志走自己的授权流程，不经过这个确认。

**脱敏规则**

- 键名含密码、令牌、凭据、认证、Cookie、连接串等字样的字段视为敏感，值整体替换为占位符 `***REDACTED***`。
- 模型 token 的计数与预算字段不是凭据，保留原值，便于判断请求是否撞到上限：`max_tokens`、`max_completion_tokens`、`max_output_tokens`、`budget_tokens`、`cache_creation_input_tokens`、`prompt_tokens_details` 等由“计数限定词 + tokens”构成的键。`access_tokens`、`session_tokens`、`refresh_tokens` 这类凭据仍然脱敏；限定词清单见 `exportLogsRedaction.ts`。
- 能整行解析为 JSON 的记录（运行日志、模型请求记录）按结构脱敏：敏感键的值（含对象与数组）整体替换为字符串占位符；字符串值里的 `Bearer` 令牌、URL 查询凭据、连接串凭据只替换凭据本身。脱敏后的每一行仍是合法 JSON；没有命中的行保持原字节不变。
- 其余文本（普通日志、多行 JSON、`.env` 风格配置）按键值模式脱敏。带引号的键对应的数字、布尔、`null` 等未加引号的值，占位符也加引号，保持 JSON 形态。
- 脱敏发生在复制到暂存目录的流式过程中，不改动用户数据目录里的原文件。

## 所有者及接口

- `exportLogsRedaction.ts`：脱敏规则的唯一所有者，纯函数、不依赖 Electron；导出 `sanitizeSensitiveLogContent(content)` 与 `isSensitiveKeyName(name)`。
- `exportLogs.ts`：收集文件、流式脱敏、打包与确认流程；`exportLogs({ locale, parentWindow, confirmExport })` 在收集文件之前调用确认，`confirmExport` 仅供测试替换。
- 平台接口 `IPlatformService.exportLogs()` 的返回值增加可选的 `cancelled`，`runExportLogsAction` 在取消时静默结束。

```text
菜单 / 原生命令 → exportLogs() → 确认对话框 ─取消→ { success:false, cancelled:true }
                                      └确认→ 收集文件 → 流式脱敏 → zip → 打开所在目录
```

## 验收

- 脱敏单测：上面列出的计数键保留原值，凭据类键仍脱敏；整行 JSON 脱敏后逐行 `JSON.parse` 通过；对象、数组、数字、布尔、`null` 值的敏感键均替换为字符串占位符；字符串内嵌 `Bearer` 令牌与转义引号不破坏 JSON；无敏感内容的行字节不变；非 JSON 文本行的既有脱敏行为不变。
- 确认流程单测：取消时不调用打包、不创建文件；确认后正常导出；`confirmExport` 抛错时按导出失败返回。
- 真实客户端：从界面菜单与原生菜单各触发一次导出，均先出现确认；取消后没有文件；确认后解压日志包，模型请求记录逐行可解析。
