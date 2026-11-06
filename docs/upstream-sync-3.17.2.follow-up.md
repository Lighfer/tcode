# ZCode 3.17.2 同步：本轮验收范围与后续工作

本文件保留用户于 2026 年 11 月 5 日确认的 17 项决策原意，并以用户最新纠正收敛当前收尾：**不再开展任何 Craft 功能复验，不新增 Browser 或 CUA 功能专项。** 此前自列的“原保留事项”不是用户确认范围，已经撤回，不能从旧计划、诊断建议或验收标题重新恢复。对应机器清单为 [已批准验收范围](../.agent-runtime/upstream-sync-3.17.2/qa/approved-validation-scope.json)，执行状态由 [统一执行记录](../.agent-runtime/upstream-sync-3.17.2/execution-state.json) 维护。

**延期、取消本次测试和复用证据都不等于验收通过，也不删除产品功能、固定资源、测试源码或历史结果。** 不在执行过程中自行增加场景、故障注入、设备组合或第二套环境。必要修复只复验其实际影响；已经有效且前提未改变的结果继续复用。下表的“后续触发条件”用于再次明确安排工作，不是本轮新增门禁。

## 17 项决策与未验边界

表中 QA 路径均相对 `.agent-runtime/upstream-sync-3.17.2/`；它们是既有证据入口，不代表每个条目已完成真实人工验收。具体测试类型、失败记录与适用范围以 [UI 验证记录](../.agent-runtime/upstream-sync-3.17.2/qa/ui/validation.json) 和统一执行记录为准。

| 用户决策与功能                                     | 本轮执行边界                                         | 已有证据入口                                                                                                                                         | 确切未验或延期场景                                                                                             | 后续触发条件                                                    |
| -------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1．PDFCraft、SoundCraft、Excalidraw、Developer Kit | 仅安装、打开；完整编辑延期                           | `qa/installer/old-plugin-baseline.json`、`qa/installer/candidate2-gui-progress.json`；旧 editor 生命周期说明见 `qa/ui/legacy-editor-close-review.md` | 导入、完整编辑、保存、重开，以及这些操作的失败/恢复组合；打开成功不证明保存成功                                | 这些插件单独安排编辑验收，或后续版本实质修改对应编辑/保存流程时 |
| 2．DesignCraft、CADCraft、Video2Code               | 本次不开展测试；保留固定资源与既有软件验证           | `qa/installer/old-plugin-baseline.json`、统一执行记录中的插件与构建证据                                                                              | 三个插件本次实际操作与完整编辑均未由本决策补验；不得借 13 插件状态核对扩展操作                                 | 用户另行安排这三个插件的功能验收或其实现发生相关变化时          |
| 3．真实 Microsoft Pinyin 输入法                    | 本次不测，复用已有软件验证                           | `qa/ui/state-contract-tests.log`、`qa/ui/validation.json` 中 IME 纯逻辑边界                                                                          | 真实候选窗、首字、候选确认/取消、候选中回车及切页后的原生行为                                                  | 后续安排真实输入法专项或出现可复现的输入法问题时                |
| 4．Windows 窗口                                    | 只看一个正常窗口                                     | `qa/ui/pc-evidence/` 的既有 C2 画面；Main 定向检查见 `qa/ui/validation.json`                                                                         | 遮挡恢复、系统/应用缩放、窄窗口，以及相互组合；macOS 原生图标仍只待对应机器                                    | 明确安排窗口适配专项、对应机器验证或实际窗口缺陷复现时          |
| 5．长历史流式、查找和性能测量                      | 取消本次性能专项；已有软件结果保留                   | `qa/ui/current-qa-manifest.json` 中 conversation 相关明确入口及 `qa/ui/validation.json`                                                              | 长历史同条件帧耗时/交互延迟、流式与查找的性能比较，不声称已达到官方性能数值                                    | 有明确性能目标、复现样本和专门测量安排时                        |
| 6．终端 owner 重绑和远控组合                       | 复用现有结果，不补完整矩阵                           | `qa/ui/terminal-owner-tests.log`、`qa/ui/terminal-pending-create-tests.log`、`qa/ui/pc-evidence/candidate2-terminal-rebind.png`                      | 尚未覆盖的真实换代、跨工作区、远控、断连/迟到事件组合；替身测试不代替真实 PTY                                  | 修改终端 owner/Host 路由，或明确安排这些真实组合验收时          |
| 7．六类远程数据同步                                | 本次不测，保留软件验证                               | `qa/ui/data-sync-rpc-tests.log`、`qa/ui/data-sync-service-tests.log`、`qa/ui/data-sync-dialog-tests.log`                                             | SSH/WSL/Docker 上六类、双方向、冲突/断连等完整 UI 与真实传输组合；双进程本机 RPC 不等于这些远端结果            | 用户安排远程同步专项或相关同步实现变更时                        |
| 8．项目移除、撤销与永久清理                        | 只执行一次移除/撤销                                  | `qa/ui/project-management-tests.log`、`qa/ui/checkpoint9-project-routing-tests.log`、`qa/ui/project-data-tests.log`                                  | 永久清理 UI 确认、running/referenced/部分失败、并发记忆/检查点等人工组合；已有真实文件/Server 软件结果继续保留 | 单独启用永久清理验收或修改清理 owner/文件语义时                 |
| 9．HTML 目录授权与浏览器边界                       | 本次不测；仅复用已有证据，普通页面功能接线也不再追加 | `qa/ui/browser-local-preview-tests.log`、`qa/ui/browser-scope-tests.log`、`qa/ui/browser-zoom-tests.log`                                             | HTML 父目录/隐藏文件/跨工作区访问、录制释放、缩放与 scope 边界矩阵                                             | 浏览器授权或目录解析发生相关变更，或用户明确安排边界专项时      |
| 10．MCP 声明信任界面                               | 仅复用软件测试，不做完整 UI 流程                     | `qa/ui/workspace-mcp-trust-tests.log`、`qa/ui/mcp-trust-service-tests.log`、`qa/ui/mcp-trust-ui-tests.log`                                           | 真实界面逐项审阅、批准、撤销、声明变更及旧能力拒绝的完整操作                                                   | 明确安排信任 UI 验收或更改声明/审批协议时                       |
| 11．文件树、未读、托盘、帮助菜单、模型模板         | 合并一次 10–15 分钟正常巡检，不逐项制造失败          | `qa/ui/state-contract-tests.log`、`qa/ui/validation.json` 中完整模型 delta 与 UI 测试                                                                | 剪贴板拒绝、远端迟到/离线、模板连接失败、重启等故障组合不在该巡检内                                            | 日常巡检发现具体问题，或对应实现后续变化时才安排受影响验证      |
| 12．图片剩余工具和失效组合                         | 复用已有结果，不继续扩展测试                         | `qa/ui/current-qa-manifest.json` 中 image-editor 明确入口；`qa/ui/pc-evidence/` 与统一执行记录中的 C2 图片导出结果                                   | 剩余工具逐项、导出中切页/关闭/失效等组合不追加                                                                 | 出现可复现问题或图片实现相关变更时                              |
| 13．个性化剩余失败与远端组合                       | 复用已有结果，不继续扩展测试                         | `qa/ui/personalization-io-tests.log`、`qa/ui/react-tests.log`、`qa/ui/validation.json`                                                               | 真实桌面/远端/Web 与文件失败组合，不因软件测试通过声明全部 PC 通过                                             | 个性化文件契约/平台入口修改或实际故障出现时                     |
| 14．Hub 用量上报异常组合                           | 仅最终安装版一次实际接线                             | [统一执行记录](../.agent-runtime/upstream-sync-3.17.2/execution-state.json)、`qa/network-contracts/report.md`；软件异常路径证据按原归属保留          | 离线重启补传、切 Hub、bootstrap 与失败重试全部组合不重做；一次接线只证明该次流向/结果                          | 用量协议、落盘或 Hub 切换实现改变，或用户明确安排异常专项时     |
| 15．完整应用回退/恢复演练                          | 复用已有结果，不补完整矩阵                           | `qa/installer/old016-backup-verification.json`、`qa/installer/actual-old-install-baseline.json`、`qa/ui/validation.json` 的旧版预核                  | 完整旧应用回退、数据恢复及新增数据处理的完整演练仍延期；备份 integrity 正常不等于做过恢复                      | 后续回退演练获安排或确需实际回退前，重新核实恢复边界与备份      |
| 16．从零还原环境                                   | 现有隔离副本精确同步后构建，不再新建第二套从零环境   | [统一执行记录](../.agent-runtime/upstream-sync-3.17.2/execution-state.json) 中既有隔离源码/构建身份，固定资源检查按原入口保留                        | 不再通过第二套环境重复安装、bootstrap、构建；未执行的目标平台不能借 Windows 结果替代                           | 新设备或新平台的独立还原另行安排时                              |
| 17．历史运行目录大清理                             | 发布后处理                                           | [统一执行记录](../.agent-runtime/upstream-sync-3.17.2/execution-state.json)、现有备份/候选身份记录                                                   | 历史解包、缓存、日志和候选的大清理不在本次发布前执行；保留仍需验收/回退材料                                    | 发布交付后先明确可删除范围、占用与保留包，再按授权清理          |

## 当前仅余收尾事项

上表保留17项决策及已有证据，不是重新执行清单。当前只做其中尚未完成的三项：

- 一次项目移除/撤销，不进入永久清理或并发组合。
- 文件树、未读、托盘、帮助菜单、模型模板合并一次10–15分钟正常巡检，不逐项制造失败。
- 最终安装版Hub用量一次接线，不重做异常组合。

交付收尾仅整理已有基础网络、代码/软件/原生及产物证据，正常结束本任务进程，按既有备份和所有权条件恢复临时系统项，完成最终文档。不得借收尾再安排升级、插件、Viewer、Browser、CUA、新Agent远端等功能复验或重新构建；已收结果按实际版本和范围复用，未额外实测的最终版本部分如实注明。

## 明确转入后续的功能复验

- **所有Craft功能复验停止**，包括Word/Grid/Photo冷恢复保存、Vector基础编辑保存，以及其它Craft导入、编辑、保存、重开、维护组合。已有正常保存、冷恢复和失败记录完整保留，不追加测试；未定位或未复验的失败如实列为后续，不称通过。线索见`qa/ui/legacy-editor-close-review.md`、`qa/ui/wordcraft-final-permission-review.md`及各owner记录，后续只有用户再次明确安排才启动。
- PDFCraft/SoundCraft/Excalidraw/Developer Kit只保已有安装/打开证据及入口说明，完整编辑延期；Developer Kit按真实详情/技能入口，不编造MCP编辑器。DesignCraft/CADCraft/Video2Code不测。九Craft版本/完整性已有制品记录保留，不因此安排客户端操作。
- Browser和CUA复用已有代码、软件及原生证据，不再做功能专项或最小动作。最终版没有额外实测的部分保持未验；CUA既有Windows peer限制仍披露，不因测试授权或摘要核对称鉴权已修。
- 四Viewer、Restore、旧版升级/会话/13插件、新Agent远端等已有证据保留，不从此前自列“原保留”追加人工路径。其它17项延期边界继续有效；历史运行目录大清理仍在发布后按授权处理。

## 执行与完成的判定

[PC 场景入口](../.agent-runtime/upstream-sync-3.17.2/qa/ui/pc-scenarios.md) 和 [当前 QA 清单](../.agent-runtime/upstream-sync-3.17.2/qa/ui/current-qa-manifest.json) 只列上述当前收尾。测试文件、旧诊断建议或原功能要求仍存在，不构成再次执行授权；不得以“最小复现”或“更放心”为由恢复用户停止的Craft等功能测试。

本文件是范围决策，不是通过报告。最终交付写明三项收尾的实际结果、复用证据版本、真实产物身份与后续未验边界。停止测试不删除功能或原127项要求，也不把未执行的最终版本功能写成通过；不得把后续未验事项重新当成本轮新增门禁。
