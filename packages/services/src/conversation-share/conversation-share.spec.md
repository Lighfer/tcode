# 会话分享导入与预检失败规格

适用范围：`ConversationShareService`（导入去重与落点）、Renderer 预检面板（传输层失败提示）。

## 1. 导入落点与去重

### 状态所有者

- 唯一所有者：`ConversationShareService`。Renderer 冻结工作区与所选项目作为意图目标，不参与去重。
- 有效落点由 `resolveImportTarget(input)` 唯一计算，包含目录、工作区身份和项目 ID。去重键、磁盘 `importRoot`、进行中标记（marker）、完成记录索引都只能使用同一有效落点，不得直接使用请求里的原始 `target*` 字段。

### 有效落点规则

| 请求条件                                                          | 有效 `workspacePath` | 有效 `workspaceIdentity` | 有效项目 ID           |
| ----------------------------------------------------------------- | -------------------- | ------------------------ | --------------------- |
| `targetWorkspaceKind === "remote"` 或带 `targetWorkspaceIdentity` | 默认会话目录         | 无                       | 无                    |
| 本地且带 `targetWorkspacePath`                                    | 请求的路径           | 无                       | 请求的项目 ID（若有） |
| 其他                                                              | 默认会话目录         | 无                       | 请求的项目 ID（若有） |

`importDedupeKey` 先生成 `shareCode + \0 + workspaceKeyOf(有效落点)`；有项目 ID 时追加 `\0project:` 和项目 ID，无项目及旧记录保留原键。`workspaceKeyOf(path, identity) = identity?.trim() || path?.trim() || 哨兵`。项目 ID 不能来自公开分享，任务创建入口仍确认项目归属和冻结目录。

### 行为约束

1. 同一分享码在同一有效工作区、同一项目重复导入：返回既有结果（`reused = true`），不请求分享服务，不新建会话，不触碰磁盘。
2. 不同有效落点或不同项目：各自独立导入，共用主目录也不相互复用。
3. 完成记录索引（`.tcode-share-imports.json`）加载时用记录内的 `workspacePath` / `workspaceIdentity` / `projectId` 重建去重键，不解析历史复合键字符串；缺少项目的历史记录按未归类兼容。
4. 异常恢复（`cleanupAbandonedImports`）写入的完成记录同时使用 marker 中的 `workspaceKey` 与 `projectId`，二者与有效落点同源。
5. `importRoot` 已存在、且既无 marker 也无完成记录：仍报「导入进行中」，不吞掉异常。
6. 导入目录 `<有效工作区>/.tcode-share` 只存放会话快照与附件，不属于项目源码。导入时在该目录内写入内容为 `*` 的 `.gitignore`，使这些文件不出现在工作区的 `git status`，避免被误提交；只写在该目录内，不改动工作区已有的 Git 配置或忽略文件。已存在的 `.gitignore`（用户改过，或旧版本导入留下的目录里已经有）不覆盖，缺失时在下一次导入补写。写入失败只记 warn，不阻断导入。

### 时序

以下是未归类任务的兼容路径。具名项目采用相同流程，并全程带入冻结的项目 ID。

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

同步 ZCode 3.15.1 的工具内嵌图片转换：预检与发布使用同一确定性转换，将合法 inline 图片纳入已有 artifact，检查 base64、MIME、大小和能力。服务端沿 Hub 与现有设备令牌契约，旧分享保持可读；格式失败不能发布半份内容。新增真实文件、转换和 Hub 契约验收位于 .agent-runtime/upstream-sync/qa。

- 预检请求在传输层失败且错误类型为 `network`（连接失败、超时、上游 5xx）时，预检面板显示明确的连接失败提示，包含用户可执行的动作（检查网络或服务地址后重试）。
- 该失败用 `scope = "transport"`、`code = "service_unreachable"` 的 issue 表达；发布失败的既有提示 `conversationShare.error.network` 保持不变。
- 预检面板的阻断问题全部是服务连接故障（`network`、`service_unavailable`、`connection_unavailable`、`service_unreachable`）时，摘要行写“暂时无法检查分享，查看原因”，标题写“暂时无法检查分享，请按下方提示处理。”，不得写成“有内容无法分享”，避免用户去检查对话内容；只要混有内容类问题，仍使用原有的内容问题摘要。判定函数是 `isConversationShareConnectionIssueOnly`。
- 未分类的传输失败仍归入 `unknown`。
- 文案必须同时提供中文与英文。

## 3. 无账号体系下的鉴权类提示

分享服务没有账号与登录：身份只有设备令牌（首次使用时在本机凭据存储生成，见 `createConversationShareDeviceTokenProvider`），只用于判定私有分享的所有者。因此任何提示都不得要求用户「登录」或提及「账号」。

| 场景                                                                   | 提示要点                                                                     | 文案键 / 常量                                                                              |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 发布或访问时服务返回 `authentication_required`（3201 / 3213）          | 说明服务要求设备令牌但请求没有携带有效令牌，给出重试与检查本机凭据存储的动作 | `conversationShare.error.authenticationRequired`                                           |
| 导入时服务返回 `authentication_required`（私有分享只能在发布设备访问） | 说明该分享为私有分享，只能在发布它的设备上导入                               | `conversationShare.import.loginRequired`（键名沿用上游，文案不含登录）                     |
| 导入需要创建会话，但没有可用的模型供应商和模型                         | 引导到设置中添加模型供应商，不要求登录                                       | `TCODE_AGENT_PROVIDER_NOT_READY_MESSAGE`（`@tcode/shared`，服务端错误 message 的唯一来源） |
| 导入时服务返回 `import_not_allowed`（3214，只读分享被非所有者导入）    | 说明此分享仅支持查看、无法导入，不提供重试                                   | `conversationShare.import.notAllowed`                                                      |
| 导入时服务返回 `unsupported_schema_version`（3203）                    | 说明当前版本不支持此分享格式，请更新 TCode，不提供重试                       | `conversationShare.import.unsupportedVersion`                                              |

验收：

- 只读分享被非所有者导入时，提示是“此分享仅支持查看，无法导入”，不能落到“请检查网络后重试”（`shareImportFailurePresentation.test.ts`）。

- 中文与英文文案均不含「登录 / 账号 / sign in / log in / account」。
- 设备令牌类文案明确指出设备令牌；私有分享文案明确指出「发布它的设备」。
- 独立 Web 预览同样使用设备凭据说明，不提示网页登录；匿名 404 保持“找不到分享”及中性的私有访问建议，不能擅自判断链接必然存在或转成登录要求。
- 无可用模型供应商的错误 `message` 指向设置页，错误 `code` 与 `data.reason` 保持不变。

## 4. 工作流与工具图片的静态快照

分享事实仍由现有服务持有。预检和发布在同一 workspaceIdentity、remoteSessionId、sessionId 下读取工作流事件及产物，按有界分页和字节预算形成公开快照；不把执行会话、原始工具输入、宿主路径或授权放入公开块。无法读取的快照使用明确的不可用状态，不能伪造完成。

Hub 通过 content_block_versions 声明能力。声明支持时发送 content_blocks，并对原始块数组单独计算 SHA-256；未声明时仅保留原位文字摘要。旧分享和旧客户端保持 schema_version 1，新增块不能改变既有 rows 与 artifact 摘要算法。导入后的快照随原会话导入文件离线保存，不在查看时启动工作流。

工作流图、指标、看板、表格与图片只读呈现。资源必须引用本次附件集合，不允许从公开内容自行解析宿主路径或任意 URL。图片沿已有 artifact 大小、类型、完整性和来源约束。

工作流快照因来源不可用而没有运行详情或产物时，仍呈现明确的不可用状态，不能同时隐藏内容块和原位摘要。只有成功呈现的已知块才可替代对应摘要；未知类型或版本保留原位文字。同一 product turn 的多次 query 继续使用既有 turnId 聚合，不重复追加快照。

工作流产物只包含内嵌正文预览时，该预览就是可读内容，不显示笼统的“资源不可用”。存在资源引用但下载地址缺失时，继续提示原始资源不可用，同时保留已有预览。运行详情和产物弹窗的关闭标签随页面语言切换；没有独立说明时不保留无效的说明关联。

顶栏分享入口打开设置弹层，范围选择、预检、披露确认、发布进度、错误与链接继续使用现有草稿 owner；切换范围不能引入第二份发布 attempt。弹层键盘、外点、窄屏、滚动与发布期间关闭规则均需真实交互验收。新增测试和产物只写 .agent-runtime。

## 5. 逻辑项目中的导入

项目所有者确认按分享、工作区身份和项目 ID 去重。同项目重复导入及重启重试复用原任务；不同项目即使共用主目录，也创建各自的导入任务及独立文件目录。未归类和旧客户端继续使用原去重键及目录，旧完成索引不会被任意命名项目认领。项目改名不影响去重；导入任务创建时由原 Host 预留项目和冻结执行目录，不从公开分享接受项目 ID、路径或权限。

Renderer 收到导入意图时冻结目标目录和所选项目；若当前是历史任务且项目树尚未就绪，只向同一 Host 查询其权威归属，不按目录猜项目。远端目标继续回退本机会话目录，并丢弃远端项目 ID。用户切到其他任务或项目后，迟到结果保留到原目标并通过完成提示提供打开操作，不抢回当前导航。重试复用冻结意图；新项目中的第二次导入不被另一个项目的在途请求吞掉。

完成索引、marker、文件目录及会话创建必须携带相同项目范围。启动恢复对缺项目字段的旧记录按未归类兼容，不能改变历史 sessionId 或覆盖其他项目的结果物。测试覆盖同目录两项目、同项目并发、重启/marker 恢复、旧记录、远端回退、项目切换和错误重试。

## 6. 发布时的访问权限默认值

分享弹层的访问权限默认选中「仅自己可见」（`private`），用户要让同事访问时再显式改选「拥有链接的人都可查看」或「拥有链接的人可导入并继续」。选择按任务记住：同一任务再次打开保持上次的选择，换到另一个任务回到默认值。默认值的唯一来源是 `DEFAULT_CONVERSATION_SHARE_ACCESS_MODE`（`packages/ui/src/store/conversationShareSelectionStore.ts`）；发布前仍须勾选披露确认。

验收：`packages/ui/test/conversationShareSelectionStore.test.ts` 覆盖新任务默认私有、同一任务记住改选、另一个任务回到默认值。

## 7. 分享有效期、来源会话与设备自助管理（对接 Hub `0.3.2`）

1. **能力协商与有效期（`ttlOptions` / `ttl_ms`）**：
   - `GET /api/v1/shares/capabilities` 返回可选正整数 `min_ttl_ms` / `max_ttl_ms`。`resolveConversationShareTtlOptions` 仅在 `min_ttl_ms <= ttl_ms <= max_ttl_ms` 成立时输出 `ttlOptions`，候选由标准预设与默认 `ttl_ms` 并集排序组成；条件不成立时不向 UI 返回 `ttlOptions`。
   - `POST /api/v1/shares/preparations` 仅附带可选正整数 `ttl_ms` 与不透明 `source_session_id`（不附带任何宿主路径）；同一 `client_request_id` 重试由客户端及 Mock 核对 `ttl_ms` 与 `source_session_id` 一致性。
2. **设备自助管理与已撤销语义**：
   - 仅使用本机设备 Bearer 令牌（`resolveRuntimeTCodeEndpointOrigin()`），不要求账号或登录；服务端及客户端均**禁止**对可选 string 字段（`source_session_id`、`next_cursor`）发送或期待 `null`（无值省略键）。
   - 接口映射：`listManagedShares({ cursor? })` 调 `GET /api/v1/shares/mine?limit=20&cursor=...`；`revokeManagedShare(shareId)` 调 `POST /api/v1/shares/mine/:shareId/revoke`；`restoreManagedShare(shareId)` 调 `POST /api/v1/shares/mine/:shareId/restore`；`deleteManagedShare(shareId)` 调 `DELETE /api/v1/shares/mine/:shareId`。
   - 对已撤销分享的 `GET /preview`、`POST /continuation` 及附件下载返回 `HTTP 410 / code: 3218`，统一映射为 `reason: "revoked"`。
3. **过滤与兼容**：
   - 公开投影过滤受管 worktree 系统的 `worktreeCreated` marker 行；导入遇到不可读消息行（`UnreadableConversationRow`）计入 `skippedUnsupportedRows` 提示；`formatImportedShareSessionTitle` 支持 5 种应用语言。
