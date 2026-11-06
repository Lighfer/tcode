# ZCode 3.17.2 同步验收记录

本轮全部适用项已获准实施；Sites、Image Search由用户明确排除。交付范围为Windows x64；macOS/Linux代码契约保留，对应产物与实机验收后续执行。下述源码、受控测试、真实文件/RPC、实际PC和最终安装包证据分别记录，不能互相替代。当前源码已进入真实PC缺陷修复阶段，最终产品尚未验收完成。

## 当前正式检查

主线程第七轮正式根类型检查与完整Desktop图均退出0：`logs/integration-7-typecheck.log`及`logs/integration-7-desktop-typecheck.result.json`。完整图包含Main、Host、scheduler、preload、renderer；根`pnpm typecheck`不能单独证明这些图。实际Node为固定24.14；正式pnpm lint也退出0（`logs/integration-7-lint.result.json`）。`logs/integration-7b-architecture.log`为0违规、0基线违规、0新增；首次受限执行spawn git EPERM的原日志保留，不计为源码失败。

早期缺tsc/oxlint仅代表当时未还原工具；已被当前实际检查取代。第六轮错误字段uiSurfaces与漏导入主pane常量均已修正，并由6b及第七轮正式图覆盖。第七轮之前的图片无限行数禁用、ManagedPage超限、项目13方法和Hub类型环均已按实际职责或既有合同修正，未提升架构cap或刷新baseline。图片编辑唯一文件的固定有效465行上限由主线程审核保留。

独立QA的v4/plugin-ui源图曾退出0；扩大为跨UI/Main源别名并加入Root后出现既有JSX.Element与QA vite/client重复env的3条诊断，原`qa/ui/ui-final-source-check.log`保留。这不是正式产品图，主线程随后实际根/完整Desktop均0；未为该QA混图改动生产规则或无关文件。当前正式Lint结果为0；格式、剩余定向回归、宿主隔离及产物门禁以主线程最新集中结果为准。

首次108个永久测试文件已完成：613例中612通过、1失败、0跳过；UI18文件100例全部通过。唯一失败为Hub版本期望仍0.2.0，插件owner已按实际0.2.1修正并定向1例通过，未重复全仓回归。它与新增QA分开统计。

## UI、项目与平台的定向证据

下表日志均相对`.agent-runtime/upstream-sync-3.17.2/qa/ui`，是各稳定点有效结果的集合，不是一轮全套新回归，也不按重复日志累加用例数。逐需求路径、官方原文、验证类型与剩余gate见`acceptance-map.json`。

| 功能与实际实现                                            | 有效证据与边界                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 完整模型配置三方增量、IME发布、未读、末终端标签、图片基础 | `state-contract-tests.log`保留首批模块结果；模型4例覆盖完整JSON增量及本地custom200k/严格regex/Hub覆盖，输入2、未读2、标签2、图像2；不代表实际模型调用/原生IME/Canvas                                                                                                                                                                   |
| 个性化用户AGENTS                                          | `personalization-io-tests.log`5例真实任务内HOME/UTF8字节上限/原字节/失败恢复/文件锁；React7例在`react-tests.log`，环境恢复；系统角色与项目AGENTS独立                                                                                                                                                                                   |
| 终端保活/物理owner/create和resize竞态                     | `terminal-owner-tests.log`4例、`terminal-pending-create-tests.log`5例；真实registry/React及可控RPC栅栏，底层PTY为替身；真实Host/PTY待PC                                                                                                                                                                                                |
| 浏览器下载、本地HTML、控制scope/ambient/录制与zoom        | `browser-local-preview-tests.log`5例真实隔离文件/junction；`browser-scope-tests.log`4例实际Main状态机，`browser-zoom-tests.log`2例；Electron/CDP端口替身，非真实画面/录制                                                                                                                                                              |
| 项目批量管理/软删恢复/严格projectData                     | `project-data-tests.log`6例命令/真实SQLite，`project-remote-access-tests.log`1例真实身份wrapper，`project-management-tests.log`3例React hook；非法operation副作用前拒绝，远端只移本机入口                                                                                                                                              |
| 项目永久清理与checkpoint资源锁                            | `project-data-routing-tests.log`1例接两个实际CLI Server/Runtime和真实文件；`checkpoint-lock-tests.log`3例、`checkpoint-lock-failure-tests.log`1例。逐cwd路由实际已有Agent；先取得目录外锁，再CLI权威忙态检查，成功才清checkpoint；失败保字节与重试行                                                                                   |
| 草稿App/市场首发/后台保留                                 | `draft-prewarm-tests.log`3例、`plugin-pane-session-tests.log`1例、`plugin-pane-visibility-tests.log`2例及权限intent；`plugin-managed-page-tests.log`2例含重复force-close容量栅栏。MCP ready不等于所有连接成功；真实首发、实例及CPU待PC                                                                                                 |
| 插件全部更新/推荐/独立投影/直接消费者                     | `plugin-management-tests.log`、`plugin-service-toggle-tests.log`、`plugin-consumers-tests.log`、`plugin-update-all.test.tsx`、`plugin-recommendations-tests.log`；真实store/hooks，服务端口替身。市场只沿bridge真实surface声明，停用项启用成功后默认重读；`market-plugin-ui-listing-tests.log`4例                                      |
| 坏配置与目录导入归属                                      | `config-preservation-tests.log`5例、`plugin-import-ownership-tests.log`6例及`plugin-link-target-tests.log`2例；实际文件、流式摘要、wx排他发布/无hardlink支持和no-follow回滚。外来内容与原地改写保留，目录仅非递归rmdir；不是仅凭exists递归rm                                                                                           |
| 工作区MCP审核/撤销                                        | `mcp-trust-service-tests.log`、`workspace-mcp-trust-tests.log`及后端runtime独立日志；只用真实digest/status，不乐观改trusted，不把MCP批准等同Hook批准；实际新动作撤销gate由runtime负责                                                                                                                                                  |
| 办公旧启停与逐技能升级                                    | `office-service-discovery-tests.log`5例在同一实际配置/cache比较CLI和三个service；`office-skill-upgrade-tests.log`1例使用真实docx/pdf/pptx/xlsx路径，显式新启用有效，保其它旧禁用；初次未隔离HOME的夹具故障不算产品反例                                                                                                                 |
| 办公多实例与嵌套帧                                        | `office-instance-tests.log`4例、`plugin-nested-frames-tests.log`2例；实际实例键与Main导航判定/能力字段，Electron frame端口替身；嵌套子帧不误撤销，shell/direct插件文档重载仍撤销                                                                                                                                                       |
| 六类双向同步与模型状态                                    | `data-sync-service-tests.log`3例真实FS、`data-sync-owned-publish-boundaries.log`4例归属边界、弹窗状态2/只读模型2/方向投影2；`data-sync-rpc-tests.log`1例两个独立HOME实际子进程、正式Channel/Proxy及真实六类FS，含五方法/正反方向/冲突/坏配置/敏感选项；真实frontmatter的description也断言。不是SSH/WSL/Docker实际transport             |
| 模型Main状态/重试                                         | `provider-lane-tests.log`2例与`provider-route-tests.log`2例：原lane/generation、无lane零执行、另窗口拒绝、旧closed路由晚到、首次失败与显式retry。新区域只保存masked/公开字段；既有getView临时响应可能含apiKey，不承诺Renderer从未读取；不新增密钥写入路由                                                                              |
| 长历史流式与初始化重试                                    | `conversation-partition-tests.log`2、`conversation-render-selector-tests.log`3、`conversation-derived-consumers-tests.log`5、`conversation-initialization-tests.log`3。实际store、1000轮同条件全量结果比对/引用复用、查找布局栅栏和两delivery的UI transport；布局/Agent端口替身。非真实Renderer性能数据，也不借官方Mac数字声称本地提速 |
| 紧凑历史搜索与重连入口                                    | `remote-connection-history-tests.log`2例真实React/历史投影：SSH/WSL/Docker字段搜索、冻结排序、不同authority隔离、失败保留/成功关闭；只委托原Root重连，不新建凭据路由                                                                                                                                                                   |
| Windows遮挡恢复/macOS图标                                 | `desktop-visual-recovery-tests.log`3例执行实际方法源码段；`desktop-visual-recovery-main-types.log`实际Main noEmit0；focus复用32ms双帧，透明alpha→异步NSWorkspace32px→通用图标、Promise失败逐出。OS/Electron端口替身，原生效果分别待PC/对应Mac                                                                                          |

数据同步的真实合同为六类双向比较/显式导入与模型配置状态；模型不进入勾选/推送全部。尚未建立真实session的旧目录向导保留原三类入口，五个已连接入口与设置统一入口沿现注册表工作。OAuth不迁移，个人/Hub模型覆盖保持，官方账号/遥测不恢复。

远程设备“停止、重启远端服务”本轮不移植。官方SourceServerManagementPanel:650/677调用management.stopSource/restartSource管理持久服务；本地Host/index:2307→registry.disposeSession:667→entry.handle.dispose:364只释放窗口attachment/连接；SSH dispose→client.end，WSL只关闭自有child且明确不terminate distro。不存在对应常驻服务owner，不能把disconnect改名stop，也不引入第二Host。既有断开/重连与失败退出结算仍需真实回归。

## Computer Use官方文档与本地必要适配

固定a9的`docs/cua/producer/multi-session-cursor-overlay-spec.md:45`声称Windows端到端可用；实际services/node.ts:1910仍为darwin PiP gate，public pip client为stub，签名3.17.2 helper受runtimeReady/--pip-mode限制，Terra第三轮发现Windows终态未接。原生输入与helper逻辑存在不等于整个生命周期已打通。

本地通过已有helper私有父子IPC传递，不启动新helper，不因插件刚关闭跳过清理，原native字节不改。物理`runtime-retired`只隐藏，可由新incarnation恢复；永久`session-closed`才remove/tombstone，Mac公开PiP分支排除物理退役。`cua-spawn-generation-tests.log`4例为实际Node工厂/原生端口替身；插件域`windows-ghost-incarnation-{before,after,transport,full-fork}.log`区分受控fork/native计数替身，不能当真实光标验证。候选5已完成真实Windows生命周期与像素验收：`.agent-runtime/upstream-sync-3.17.2/qa/native/lifecycle-observation-a5fdc969-3481-4cbe-b3fd-eb4cdddaa843/result.json`记录同一fixture中A正常完成隐藏、B保留及后续取消；`.agent-runtime/upstream-sync-3.17.2/qa/native/lifecycle-observation-78a7a523-be8b-477d-8f8c-2c9b11b48eb6/result.json`与`screen.png`、`after-finish.png`保留原始像素，两图已由主线程核验，四个自有进程均已退出，控制器19564自然退出0。此前bf53轮仅QA采集参数失败，不计产品缺陷。该证据使用正式Host/真实Runtime链与自有fixture，不代表最终Desktop安装包或已安装插件升级验收。

目录来源协商已在现有services链收口：反向请求的workspace四字段与captured workspace匹配后，`resolveRuntimePreferencesDirectoryTarget`仅将`directorySessionId ?? sessionId`用于项目目录查询；原child业务sessionId与响应requestId不改。远端Host回调只返回设置，运行目录仍由执行所在Host解析，不把控制端本机路径带到远端。当前只核既有调用方与公开方法注释，没有另加Main解析路径或重复状态。

## 当前QA执行入口

当前显式清单为`qa/ui/current-qa-manifest.json`，74个测试文件分六组，文件无重复；不枚举目录中的未来临时测试，不运行before日志或生成实验脚本。该清单支持集中回归，不意味着74文件已经在当前源码一次全通过。office逐技能已并入files组，旧office-upgrade单独配置不重复执行；Main嵌套帧使用独立Node配置，未混入jsdom。nameFilter均为null，运行清单内每文件的全部当前用例。

从仓库根执行：

```powershell
$qaNode = Join-Path $PWD '.agent-runtime/upstream-sync-3.17.2/toolchain/node-v24.14.0-win-x64/node.exe'
$qaManifest = Get-Content .agent-runtime/upstream-sync-3.17.2/qa/ui/current-qa-manifest.json -Raw | ConvertFrom-Json
$env:TSX_TSCONFIG_PATH = 'packages/ui/tsconfig.json'
foreach ($qaGroup in $qaManifest.groups) {
  $qaArguments = @($qaGroup.args)
  & $qaNode @qaArguments
  if ($LASTEXITCODE -ne 0) { throw "QA组失败：$($qaGroup.id)" }
}
```

六组依次为React/jsdom、Main/Node工厂端口、真实文件服务/办公适配、双实际CLI Server项目路由、Main嵌套帧、Node模块/文件/SQLite/双进程RPC。需要正常子进程权限的esbuild/Vitest按既有授权执行；受限spawn失败保留，不降级模拟通过。永久108文件回归由主线程另行归集，不与新增QA累计混算。

## 草稿初始化与办公面板的当前真实验收

旧首发失败已在checkpoint8真实GUI由两个独立任务发送并收到回环模型替身回复；四办公错误server入口也已修正。PDF通过真实HTML file input及正常五次权限确认显示实际中文。初始ACK/CLI根因证据保留。持久化策略不等同落行事实：合法immediate和deferred空live会话均可能尚无CLI父行，runtime正按matching-id/nonretiring/isSessionPersisted真实状态收口，不能把早期deferred限定称为全部覆盖。

checkpoint8另发现Word草稿导入后只剩问候、权限和Composer均不可达。源码因果已核：Composer按blocking interaction隐藏，而SessionPane权限入口只认持久sessionId，漏掉已有预热session。当前改为同一effectiveSessionId并核对snapshot身份；`draft-interaction-routing-before.log`为有效反例，修后通过，保首发提升同session与旧snapshot隔离。

关闭PDF后继续poll与权限请求由三域按真实生命周期处理：PagePlane透`hostContext['tcode/visibility']`，后台保留guest的document.visible不能冒充用户可见；Office负责单飞/hidden/unmount abort；UI controller先取消原scope/instance/callId，再closeInstance，关闭期间旧bridge新调用拒绝。`plugin-visibility-cancel-tests.log`4文件7例及后续同关闭例`plugin-controller-cancel-tests.log`通过，不重复累计；权限表单、plane与OS端口为替身。

Host pendingPermissions=20是未消费终态的镜像残留，不能直接写成20个CLI活waiter。现按同client/workspace/session/requestId的CLI permission/userInput.resolved清理，旧client不能删新请求，缺requestId旧协议沿client失效清理。`host-pending-interactions-before.log`有效失败后，实际Host+两个identity的独立stdio反向请求/重发/终态/取消1例通过；真实CLI waiter取消另由runtime给证。不得按tab关闭静默删除权限。

本组源码/受控测试不等于真实Word已可用。当前out与CLI dist未改，待root重bundle/重启后由Terra执行草稿Word导入审批→首发、关闭PDF停止新轮询、真实取消/恢复；旧首发和PDF显示成功不重复调查。当前显式QA清单已为74文件，新增两个React文件及一个Host/stdio文件，整组当前全跑结果由主线程归集。Windows Computer Use现有总开关说明补真实peer身份校验临时关闭限制，不新增审批流，也不代表门已修或生产发布获批。

## 最终真实验收

`qa/ui/pc-scenarios.md`包含完整当前入口，包括长历史/初始化重试、紧凑连接、六类同步/只读模型状态和四办公多实例/嵌套帧。真实IME、剪贴板、Canvas、PTY、webview、窗口遮挡、已安装插件及实际远程连接均由主线程统一调度Terra，受控测试不能代替。

实际保留的升级安装基线为0.0.16（149798004字节，SHA-256前缀348a6608）；没有0.0.17安装包，不能声称验证0.0.17安装升级。最终还需仅Git文件宿主隔离还原、Windows x64生产安装包、安装/0.0.16→0.0.18升级/重启/数据保留/恢复、已安装插件升级、Hub与插件产物和零外联。Mac/Linux对应机器验收延期，Windows不代替。0.0.18更新说明草稿在既有`packages/desktop/src/main/clientReleaseNotes.json`；该文件描述功能与使用条件，不声称未执行的最终检查已通过。
