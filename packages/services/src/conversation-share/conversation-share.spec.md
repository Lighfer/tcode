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
5. 确定性 `importRoot` 已存在时只读检查，不删除、不覆盖、不跟随链接：只有它是普通目录（非符号链接或目录联接）、内部 marker 是普通文件且与本次分享码和项目范围匹配、对应会话仍存在时，才返回复用结果；其余占用一律保留原目录与原文件，并在已校验的 `.tcode-share` 内创建带随机后缀的独立导入目录。失败残留或用户占用因此不再阻断重试，实际目录名统一用于附件相对路径、会话快照与 provenance。查询会话状态失败时直接向上报错，不把未知状态当作残留。
6. 导入目录 `<有效工作区>/.tcode-share` 只存放会话快照与附件，不属于项目源码。导入时在该目录内写入内容为 `*` 的 `.gitignore`，使这些文件不出现在工作区的 `git status`，避免被误提交；只写在该目录内，不改动工作区已有的 Git 配置或忽略文件。已存在的 `.gitignore`（用户改过，或旧版本导入留下的目录里已经有）不覆盖，缺失时在下一次导入补写。写入失败只记 warn，不阻断导入。

### 并发与路径边界

- 同一服务实例的同落点并发仍由 `inFlightImports` 合并为一次。不同进程或独立服务同时导入同一路径时，后来者只读检查并保留已占用目录；若尚未查到对应会话则使用独立目录完成导入，不删除对方或用户文件。该路径不提供跨进程严格单会话锁，两个独立 Host 同时导入同一分享时可能各自创建会话。
- `lstat` / `mkdir` 校验与后续按路径写入、失败清理之间仍存在本机同用户并发替换目录的理论窗口；实现拒绝直接命中的符号链接与目录联接，且只清理自己刚创建的独占目录，但不提供内核目录句柄级隔离。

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

## 8. 导入文件类型白名单与下载来源标记

1. **落盘类型裁决**：导入下载的附件由本端白名单 `resolveImportableArtifactFormat` 决定可落盘格式，不再只依赖 manifest 声明。`artifact_type`、扩展名与声明 MIME 必须同时命中同一项，支持的格式为 PDF、DOCX/XLSX/PPTX、PNG/JPEG/GIF/WEBP（扩展名与 MIME 一一对应）、HTML/HTM、Markdown 与纯文本 TXT。可执行文件、脚本、SVG 与未知类型一律拒绝，返回 `artifact_type_rejected` issue。
2. **内容签名**：落盘前按声明格式复核字节签名：PDF 以 `%PDF-` 开头；Office 文档必须是 ZIP 本地文件头；PNG、JPEG、GIF、WEBP 校验各自魔数（WEBP 同时校验 `RIFF....WEBP`）；HTML、Markdown、纯文本必须是合法 UTF-8。签名不一致返回 `artifact_format_mismatch`。
3. **文件名与路径边界**：落盘文件名只取清洗后的主名加白名单扩展名，去除路径分隔与首尾点/空格，避开 Windows 设备保留名（`CON`、`PRN`、`AUX`、`NUL`、`COM1`-`COM9`、`LPT1`-`LPT9`）；同目录重名追加 artifact ID 片段。导入根目录与分享目录同样按路径片段清洗，禁止路径穿越。
4. **半成品清理**：任一文件类型、大小、摘要、签名校验或写入失败时只删除本次创建的 `importRoot`；若删除失败或进程中断留下目录，下一次重试保留该目录并改用独立目录继续，不覆盖或删除其中已有文件与链接。`createSession` 提交后解除清理，避免删除已引用文件。
5. **来源标记**：每个落盘附件写入系统下载来源标记：Windows 写 `Zone.Identifier`（`ZoneId=3`，Mark of the Web），macOS 写 `com.apple.quarantine`，Linux 无通用机制不写。标记失败仅记录 warn，不阻断导入（文件类型与内容已受控）。

## 9. 结构化发布拒绝与旧 Hub 降级

Hub 分享接口错误信封为 `{ code, success: false, msg, logid, data? }`，`x-request-id` 复用请求头或生成并回写；`data` 按 `apps/tcode-hub/hub.spec.md` 的固定 rejection schema 返回 `rule` 及可用的 `path`、`field`、`row_index`、`row_kind`、`artifact_id`、`product_turn_id`、`actual`、`limit`、`next_step`、`retryable`。

1. 服务层把 `rule` 映射为本地 issue code，并用 `artifact_id`、`product_turn_id`、`row_index` 换回本端文件名、所属轮次与轮次序号；`actual`/`limit` 原样保留，生成带定位的 `ConversationShareFailureIssue`，同时保留 `requestId`、`clientRequestId`、HTTP 状态、业务码与原始 rejection。
2. 传输类错误（网络、5xx、限流、鉴权）不转成内容 issue；旧 Hub 缺少 `data` 或 `logid` 时按现有错误类型降级：上传失败可定位到当前上传文件，confirm 等无定位信息的拒绝保留原客户端错误，不伪造问题文件或轮次。
3. UI 从错误详情解析 rejection，按 `retryable` / `next_step` 判定是否需要调整内容；确定性拒绝禁用原样重试并提供取消问题轮次入口，网络、限流及可重试拒绝保留重试；未知 `next_step` 或新字段被忽略，不使整条错误解析失败。

## 10. 预检与发布的附件规则和按轮预算

1. **同一判定**：预检与发布共用 `matchShareFileArtifact`（扩展名与 MIME 同时命中服务端能力），用户附件缺少扩展名不再回退按 `txt` 处理；不支持的附件只产生 `artifact_type_not_allowed` 非阻断提示，不计入预算。工作流合成摘要行不参与附件引用发现。
2. **按轮预算**：预检在每个 `turnResults[]` 上返回 `artifactBudget = { items: [{ key, bytes }], countLimit, bytesLimit }`。`key` 使用不透明摘要：用户附件按 `input:<rowId>:<attachmentIndex>`、已登记产物按 `registered:<sourceRef>`、可见预览文件按真实 `canonicalPath`，跨轮引用同一文件得到相同 key。文件数量与总大小是整组选中项的约束，顶层 `blockingIssues` 可包含整批超限，但按轮结果不缓存这两项合计阻断。
3. **选择变化重算**：UI 只缓存每轮结果，当前选中轮变化时用 `aggregateConversationShareBlockingIssues` 按 key 去重合并 `artifactBudget` 并重新判断数量/总大小上限；单轮的文件级问题只留在该轮，取消该轮后不再阻断其他轮。旧 Host 缺少 `artifactBudget` 时保留原阻断项降级。

## 11. 进度订阅生命周期

- 唯一所有者：`ConversationShareService` 的 `progressEmitters` / `importProgressEmitters`。两个 Map 只保存当前有订阅的 `operationId -> Emitter`，进度事件只向当前订阅者实时发送，不建立历史回放缓冲。
- `onDynamicPublishProgress` / `onDynamicImportProgress` 返回事件函数本身不创建 Map 项；首次监听时登记，最后一个监听解除时移除并释放。无人监听时上报进度只更新发布阶段或日志，不创建空 Emitter。
- 发布或导入 Promise 结算时，服务按 Map 中保存的同一个 Emitter 实例再次移除并释放；订阅者晚到的解除操作不得删除之后为同一 `operationId` 新建的 Emitter。成功与失败路径都在结算时完成回收。

```text
订阅方                         ConversationShareService（唯一所有者）
  │ onDynamicXxx(operationId) ──▶ 仅返回事件函数，不写 Map
  │ 监听 ───────────────────────▶ Map[operationId] = Emitter
  │ ◀──────────── progress ───── report 只查找现有 Emitter；无订阅则丢弃
  │ 解除最后一个监听 ───────────▶ 移出 Map 并释放 Emitter
  │ 操作 Promise 结算 ──────────▶ 按 Emitter 实例身份移出 Map 并释放
```
