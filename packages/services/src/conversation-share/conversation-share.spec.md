# 会话分享导入与预检失败规格

适用范围：`ConversationShareService`（导入去重与落点）、Renderer 预检面板（传输层失败提示）。

## 1. 导入落点与去重

### 状态所有者

- 唯一所有者：`ConversationShareService`。Renderer 只提交「当前活动 workspace」作为**意图目标**，不参与去重。
- 有效落点由 `resolveImportTarget(input)` 唯一计算，去重键、磁盘 `importRoot`、进行中标记（marker）、完成记录索引都只能使用有效落点，不得直接使用请求里的原始 `target*` 字段。

### 有效落点规则

| 请求条件                                                          | 有效 `workspacePath` | 有效 `workspaceIdentity` |
| ----------------------------------------------------------------- | -------------------- | ------------------------ |
| `targetWorkspaceKind === "remote"` 或带 `targetWorkspaceIdentity` | 默认会话目录         | 无                       |
| 本地且带 `targetWorkspacePath`                                    | 请求的路径           | 无                       |
| 其他                                                              | 默认会话目录         | 无                       |

去重键 = `shareCode + \0 + workspaceKeyOf(有效落点)`，其中 `workspaceKeyOf(path, identity) = identity?.trim() || path?.trim() || 哨兵`。

### 行为约束

1. 同一分享码在同一有效落点重复导入：返回既有结果（`reused = true`），不请求分享服务，不新建会话，不触碰磁盘。
2. 不同有效落点：各自独立导入，互不影响。
3. 完成记录索引（`.tcode-share-imports.json`）加载时用记录内的 `workspacePath` / `workspaceIdentity` 重建去重键，不解析历史复合键字符串。
4. 异常恢复（`cleanupAbandonedImports`）写入的完成记录使用 marker 中的 `workspaceKey`，该值与有效落点键同源。
5. `importRoot` 已存在、且既无 marker 也无完成记录：仍报「导入进行中」，不吞掉异常。

### 时序

```mermaid
sequenceDiagram
    participant UI as Renderer
    participant S as ConversationShareService
    participant D as 磁盘 .tcode-share
    UI->>S: importShare(无 target)
    S->>S: resolveImportTarget → 默认会话目录
    S->>D: 创建 importRoot，导入成功后移除 marker
    S-->>UI: 结果 workspacePath = 默认会话目录
    UI->>UI: 打开该目录对应的会话标签页，成为活动 workspace
    UI->>S: 再次 importShare(target = 默认会话目录)
    S->>S: resolveImportTarget → 默认会话目录（与首次相同）
    S-->>UI: 命中去重键，返回 reused = true
```

## 2. 分享服务不可达时的预检提示

同步 ZCode 3.15.1 的工具内嵌图片转换：预检与发布使用同一确定性转换，将合法 inline 图片纳入已有 artifact，检查 base64、MIME、大小和能力。服务端沿 Hub 与现有设备令牌契约，旧分享保持可读；格式失败不能发布半份内容。新增真实文件、转换和 Hub 契约验收位于 .codex-runtime/upstream-sync/qa。

- 预检请求在传输层失败且错误类型为 `network`（连接失败、超时、上游 5xx）时，预检面板显示明确的连接失败提示，包含用户可执行的动作（检查网络或服务地址后重试）。
- 该失败用 `scope = "transport"`、`code = "service_unreachable"` 的 issue 表达；发布失败的既有提示 `conversationShare.error.network` 保持不变。
- 未分类的传输失败仍归入 `unknown`。
- 文案必须同时提供中文与英文。

## 3. 无账号体系下的鉴权类提示

分享服务没有账号与登录：身份只有设备令牌（首次使用时在本机凭据存储生成，见 `createConversationShareDeviceTokenProvider`），只用于判定私有分享的所有者。因此任何提示都不得要求用户「登录」或提及「账号」。

| 场景                                                                   | 提示要点                                                                     | 文案键 / 常量                                                                              |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 发布或访问时服务返回 `authentication_required`（3201 / 3213）          | 说明服务要求设备令牌但请求没有携带有效令牌，给出重试与检查本机凭据存储的动作 | `conversationShare.error.authenticationRequired`                                           |
| 导入时服务返回 `authentication_required`（私有分享只能在发布设备访问） | 说明该分享为私有分享，只能在发布它的设备上导入                               | `conversationShare.import.loginRequired`（键名沿用上游，文案不含登录）                     |
| 导入需要创建会话，但没有可用的模型供应商和模型                         | 引导到设置中添加模型供应商，不要求登录                                       | `TCODE_AGENT_PROVIDER_NOT_READY_MESSAGE`（`@tcode/shared`，服务端错误 message 的唯一来源） |

验收：

- 中文与英文文案均不含「登录 / 账号 / sign in / log in / account」。
- 设备令牌类文案明确指出设备令牌；私有分享文案明确指出「发布它的设备」。
- 无可用模型供应商的错误 `message` 指向设置页，错误 `code` 与 `data.reason` 保持不变。
