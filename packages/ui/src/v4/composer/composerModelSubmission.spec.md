# Composer 提交选型

## 行为

点击发送时，本次请求的模型以 Composer 冻结的 Submission 为准。`ModelSelectionView` 只解析当前草稿意图（账号套餐重映射、档位补全），不保存第二份选型。

- 账号套餐重映射可以改 `providerId`、保留 `modelId`。View 已按当前草稿 `getView({ selection })` 时，提交必须用 View 的 `effectiveSelection`，不能因为 `providerId` 变了就当成过期 View 而发送未映射草稿。
- 切模后 `getView` 尚未跟上时，hook 不会交出上一份 ready View。此时展示仍用草稿；提交门禁因 View 未就绪而挡住。
- View 已就绪但 `effectiveSelection` 为空（`selectionIssue`：账号连接不可用 / provider 或模型找不到）时，不得回落到未解析草稿去发送。
- 已有会话在 `running` / `prewarming` 时，发送前不得 `switchModelConfig`。进行中的回合已冻结 admitted Selection；共享 Session 选型被改掉会污染 subagent、标题生成和 compact。下一回合由 `sendText` 携带的 Submission 应用。
- 空闲已有会话仍可在发送前 best-effort 对齐 runtime。CAS 失败只记日志，不阻断 `sendText`：冻结意图已经足够，且部分成功后抛错会留下「Session 已切、正文被还回输入框」。
- `/compact`与上下文用量面板的压缩按钮均在点击时取得同一冻结Submission，只把其中modelSelection传给compact命令；不带草稿mode、Plan或workMode。无法解析当前选型时不提交。排队后的持久化/立即执行仍由CLI原intent持有，后来切模不改变已受理压缩。

## 所有者

- 草稿意图：`useDraftConfigControl` / Composer draft
- 当前草稿的解析结果：目标 Host `ModelSelectionView.effectiveSelection`
- 一次发送的执行配置：`createComposerSubmissionConfig` 冻结的 Submission；CLI `sendText` intent 与 `applySubmissionExecutionState` 消费它
- 共享 Session 选型：仅空闲时由发送前 `switchModelConfig` 对齐；进行中的回合不是它的写入窗口

```text
点击发送
  → View 未就绪：不发送
  → View 就绪且 effectiveSelection 为空：不发送
  → 冻结 Submission（含账号重映射后的 providerId）
  → 会话空闲：best-effort switchModelConfig（失败不阻断）
  → 会话 running/prewarming：跳过 switchModelConfig
  → sendText(intent.modelSelection = Submission)
```

## 备用模型接手后的草稿跟随

回合内备用模型接手后，会话选型已经改成备用模型（见 `apps/tcode-cli/packages/core/src/runtime/methods/model-fallback.spec.md`）。如果输入栏草稿仍停在原来的主模型，输入栏显示的就不是实际执行的模型，下一次发送还会把会话改回主模型，用户要把主模型的重试预算再等一遍。因此草稿跟随会话的实际选型：

- 触发：当前会话的 store 收到实时 `modelTransition`（`origin: "turnFallback"`）。initial / recovery 快照里重放的旧 transition 只更新观察基线，不改草稿。
- 条件：权威投影 `config.modelSelection` 已经是 transition 的目标模型；草稿当前选型仍等于 transition 的来源模型。草稿选型与来源模型不同，说明用户在回合期间另选了模型，保留这份意图。
- 动作：把草稿选型写成投影里的实际选型，含补齐后的思考档位。只改草稿，不派发会话配置命令，会话已经在这个模型上。
- 提示：`chat.modelFallback.switched` 提示保持原样，只在聚焦窗格弹出；草稿跟随不受聚焦限制，同一会话的每个已挂载窗格都对齐。
- 窗格没有挂载时收不到实时事件，草稿保持原样；重新打开后输入栏显示草稿里保存的选择，下一次发送按它执行。

## 选择失效提示

Hub 受管模型的档位会被管理员修改，模型也可能被删除。草稿里已选的模型或思考档位随之失效时，发送按钮已经因为没有可提交的选型而不可用，输入框必须同时说明原因，不能让用户面对一个没有任何说明的灰色按钮。已有草稿和会话的档位不静默补全：补成默认档位会改掉用户原来的选择（例如把「关闭」思考变成开启），由用户重新选。

新建空白任务的首次初始化是唯一例外：仅当任务正文为空、没有 mention/editorState，且 Recent 的 Provider/模型仍在当前目录时，为失效或缺失的 reasoning level 补同模型最高可用档位。该补全只改当前新任务草稿，不改写持久化 Recent，不更换模型，不改变已有文字、附件草稿或已有会话；模型或 Provider 不可用时保留原选择身份，由界面显示明确的不可用空态。

- 提示只由目标 Host 对当前草稿的解析结果派生（`ModelSelectionView.selectionIssue`），UI 不另存状态；选型重新有效后随 View 刷新消失。
- `reasoning-level-not-supported`：显示「思考档位已变更，请重新选择」。
- `provider-not-found`、`model-not-found`：显示「所选模型已不可用，可能已被管理员移除，请重新选择」。
- 不提示的情形：View 未就绪；草稿没有选择（`selection-missing`，正常的待选择状态）；账号连接不可用（`account-connection-unavailable`，由登录引导处理）；`reasoning-level-missing`（切模后档位由选型入口补全，属于过渡状态）。
- 提示行带「重新选择」按钮，点击后打开合并的模型与思考菜单。不自动弹出菜单：Hub 同步通常发生在用户正在输入时，自动展开会抢走输入焦点。

## 验收

本次上游同步的补充规则：配置顺序屏障只合并尚未发送的配置意图，点击发送时封住此前配置槽；发送之后的新选择影响后续输入。模型、响应风格和其他执行配置由本次准入快照决定，旧异步结果不能回填新草稿。响应风格失效时明确阻止提交，不默默换用其他样式。CommandInbox 仍是唯一已接受队列；Desktop continuous 与 Web replayable 分别验证。新增测试位于 .agent-runtime/upstream-sync/qa。

- 草稿仍是 `account:zai-individual-coding-plan/glm-4.6`，当前唯一账号是 team 套餐时，提交使用 team 的 providerId。
- 用户刚切到另一供应商、View 仍在加载时，不拿上一份 effectiveSelection 覆盖草稿，发送被挡住。
- View 报 `account-connection-unavailable` 且没有 effectiveSelection 时，发送按钮不可用。
- 回合进行中再切模发送：不调用 `switchModelConfig`；新消息随 sendText 排队，当前回合模型不变。
- 发送前 CAS 连续 stale 或 dispatch 失败：正文照常发出，不把草稿还回输入框。
- 已选「关闭」思考的受管模型被 Hub 改成不含「关闭」的档位集合：同步后输入框显示「思考档位已变更，请重新选择」，发送不可用；点「重新选择」打开菜单，选定任一档后提示消失、发送恢复。
- 输入框选中的受管模型被 Hub 删除：输入框显示模型已不可用的提示，重新选择可用模型后提示消失。
- 新任务草稿没有选择模型时不出现提示。
- 主模型连续失败、备用模型接手后：输入栏显示备用模型；再发一条消息仍由备用模型执行，命令行日志里没有把会话改回主模型的 `session.model.updated`。
- 备用模型接手前用户已另选第三个模型：草稿保持用户的选择，不被备用模型覆盖。
- 重放的旧 transition（重连、恢复快照）不改草稿。

## 合并模型和思考选择（ZCode 3.16.2）

Composer 使用单一菜单显示供应商、模型和思考档位，沿现有 onSelectModel/onSelectThought 更新同一草稿所有者。菜单不维护第二份选择；滑杆的每一格对应模型真实 option 值，按目录顺序展示，不能按名称推断等级。无模型也保留管理入口，单档位不展示可调滑杆。键盘、焦点恢复、窄屏供应商导航沿既有组件。

同一 Host 重新解析期间只保留可展示的目录，不把旧 effectiveSelection 视为新请求 ready。提交门禁维持等待当前解析结果；正文、附件和新的显式选择不因目录刷新回滚。不同 Host 不共享目录缓存。本轮不接入官方账号切换、团队套餐或加速卡。
