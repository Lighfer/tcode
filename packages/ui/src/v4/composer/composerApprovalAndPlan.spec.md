# Composer 批准菜单与计划模式

## 行为

输入框权限选择对齐 ChatGPT 批准菜单；计划模式对齐 Codex Learn，不再和批准项混在同一组单选里。

- 批准菜单只包含 `build` / `edit` / `yolo`。标题是「应如何批准 TCode 操作?」，每项为名称 + 说明，选中项右侧打勾。
- 计划模式不出现在批准菜单里。
- 计划模式放在 `+` 添加菜单的「添加」分区，作为独立开关：点击只切换 `planEnabled`，不插入 mention 或 slash 命令。
- 计划开启后，输入框旁显示 Learn 风格芯片；点击芯片关闭计划。行内编辑输入框不提供该开关。

## 所有者

- `draftConfig.mode` 与 `draftConfig.planEnabled` 仍由 Composer 草稿写入，经 `onSwitchMode` 进入 `useDraftConfigControl`。
- `V4ComposerModeControls` 只投影批准菜单和开启态芯片。
- `ChatPromptActionMenu` 只展示 `+` 菜单开关，不保存第二份计划状态。
- `ConversationComposer` 把草稿上的 `planEnabled` 注入添加菜单；`ChatPromptEditor` 行内编辑路径不传该入口。

旧localStorage草稿没有新版真实用户模式选择来源时，yolo/edit等宽松值安全恢复为build；保留正文、编辑器、mention、模型及Plan/guarded更严状态，不清除整个草稿。实际权限/Plan点击在同一草稿内记录与当前mode/Plan配对的permissionModeSelection，发送时冻结，不另建权限store。快照、历史替换和恢复不能伪造这个选择；程序性授权/Plan投影不得把旧用户选择标签套到不同mode上。

完全访问仅消费当前CLI验证过的新授权投影。旧grant标记或重复恢复快照不能把安全草稿重新变为yolo。UI保留模型与附件原合同，权限变更仍在原提交边界生效，不提前修改运行中任务。

旧草稿和Recent的宽松模式需要重新选择，这是安全迁移的可见变化。普通历史配置不会随新任务自动重新授权；当前草稿中真实点击产生的配对选择在提交时冻结，live已受理输入继续由CLI串行执行，冷恢复丢弃未消费pending的合同不变。

配对选择只在当前Renderer草稿生命周期内有效，不写入或从localStorage恢复。发送时保留该次点击的同一不可变对象；权威accepted ACK只消费这一对象。失败不消费，等待ACK期间任何新点击（包括再次选择相同模式）都有新对象，旧ACK不得清除它。正文的预先清空/失败恢复不决定授权消费；原CommandInbox里已accepted的冻结选择不受Renderer消费影响。

```mermaid
sequenceDiagram
  participant User as 用户
  participant Draft as 原Composer草稿
  participant CLI as 原CommandInbox
  User->>Draft: 选择权限或Plan（新不可变对象）
  Draft->>CLI: 冻结本次提交及选择
  opt 等待期间再次选择
    User->>Draft: 新对象，即使模式值相同
  end
  CLI-->>Draft: 权威accepted或失败
  Note over Draft: accepted只消费仍是本次对象的选择；失败保留
  Note over CLI: 已accepted输入持有自己的冻结选择，不随Renderer消费而改变
```

## 完全访问权限的作用范围

两个入口授予的「完全访问」范围不同，界面必须说清楚，不能让用户自己撞上。

- 从输入框批准菜单选择「完全访问权限」只对紧随的一条消息生效：配对选择随这次提交冻结，权威 accepted 后被消费，草稿随后按会话当前配置收紧，输入框回到「请求批准」，下一条消息重新按「请求批准」确认。这是上面「配对选择」合同的直接结果，也是放宽权限时偏保守的取舍，保持一次性，不改成持续。
- 从权限确认卡片选择「完全访问」是对该会话的授权，由 CLI 验证过的授权投影驱动，没有配对选择；输入框显示「完全访问权限」，后续消息不再确认，直到用户自己改回。
- 菜单里的「完全访问权限」项在说明下方追加一行「仅对下一条消息生效，发送后恢复为请求批准」。
- 一次性选择待发送时（草稿为 `yolo` 且持有与之配对的选择），输入框的权限按钮在名称后显示「仅下一条」标记；卡片授予的完全访问没有配对选择，不显示标记。发送被接受、配对选择消费后标记随之消失。
- 范围只限「完全访问权限」。「帮我批准」发送后回落并不稳定，复现条件未查清，不在本规则内。

## 验收

- 打开权限菜单能看到三条批准项，看不到计划勾选项。
- 菜单里选择「完全访问权限」后，权限按钮显示「完全访问权限」与「仅下一条」标记；发送后按钮回到「请求批准」，标记消失；再次从菜单选择，标记重新出现。
- 从权限确认卡片授予完全访问后，权限按钮显示「完全访问权限」，没有「仅下一条」标记，后续消息不再确认。
- `+` 菜单在附件之后提供「计划模式」；开启后输入框出现计划芯片，再点芯片即关闭。
- 行内编辑消息时，添加菜单没有计划开关。
- 快捷键循环权限仍只在 `build` / `edit` / `yolo` 之间切换，不把计划算进单选。
- 请求 ApplyPatch 等没有专用展示的工具时，确认卡片显示“patch”等参数名与按原样换行的正文，不出现 `toolId`、`status: completed` 之类内部字段（`permissionInputFields.test.ts`）。
- 中文界面下 `/` 列表里的 `compact`、`goal`、`init`、`plan`、`workflow` 说明为中文（`slashCommandBuiltinDescriptions.test.ts`）。

## 请求批准的说明与行为

「请求批准」（`build`）的说明写成“编辑文件和使用互联网时始终询问”，不再限定“外部文件”：该档位对工作区内的文件编辑同样逐次询问，工作区内自动放行的是「帮我批准」。说明必须与实际确认行为一致，改行为时同步改 `mode.description.glm.build`。

## 没有专用展示的工具的确认卡片

ApplyPatch、CronCreate 等没有专用展示的工具，权限确认卡片只展示待审批的入参：参数名在上、值在下，多行文本（补丁正文）保留换行并限制高度，超过 4000 字符的值截断并写明总字符数。不显示内部对象的 JSON（`toolId`、`kind`、`status`、`raw` 属于调试数据）。聊天区的未知工具块不受影响。

入参整理由 `ToolCallBlocks/permissionInputFields.ts` 持有，`PermissionInputSummary.tsx` 负责渲染，`FallbackToolCallBlock` 在权限预览（`isPermissionPreview`）下使用该组件。

## 工作流保存确认的标题

SaveWorkflow 的保存确认标题与落点一致：项目作用域问“保存到项目里？”，全局作用域问“保存为全局工作流？”，覆盖同名工作流是独立问句、与作用域无关。标题键由 `resolveSaveWorkflowTitleId` 决定（`saveWorkflowTitle.test.ts` 覆盖，含中英文文案键存在性）。自动化 → 工作流页的空状态说明同时写明：未打开的项目，以及不属于任何项目的任务（默认工作区）里保存的工作流，不会出现在该页。

## 斜杠命令的内置说明

输入框 `/` 列表里的内置命令说明跟随界面语言显示（`chat.slash.builtin.<命令>`），不显示 Agent 返回的英文原文；没有对应文案键的命令（插件、自定义命令）保持其自带说明。

## 帮我批准

`edit` 保持既有协议和草稿值，除自动允许工作区编辑外，常规确认由当前回合模型先评估，风险操作或
评估失败才交回用户。菜单说明明确这是模型代审；不会把选项替换成未解析解释器脚本的 guarded 模式。
策略、所有者、取消和恢复规则见 CLI 的 `permission/model-review.spec.md`。
