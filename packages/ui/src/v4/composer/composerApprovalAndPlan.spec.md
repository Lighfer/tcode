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

## 验收

- 打开权限菜单能看到三条批准项，看不到计划勾选项。
- `+` 菜单在附件之后提供「计划模式」；开启后输入框出现计划芯片，再点芯片即关闭。
- 行内编辑消息时，添加菜单没有计划开关。
- 快捷键循环权限仍只在 `build` / `edit` / `yolo` 之间切换，不把计划算进单选。

## 帮我批准

`edit` 保持既有协议和草稿值，除自动允许工作区编辑外，常规确认由当前回合模型先评估，风险操作或
评估失败才交回用户。菜单说明明确这是模型代审；不会把选项替换成未解析解释器脚本的 guarded 模式。
策略、所有者、取消和恢复规则见 CLI 的 `permission/model-review.spec.md`。
