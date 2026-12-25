# Windows Computer Use 插件构建与发布

TCode 0.0.23 使用 Electron 44.7.0，配套 Computer Use 0.6.8。插件由 Hub 0.3.3 按客户端能力分发，独立于桌面安装包。0.6.5 至 0.6.8 的完整 ZIP 已作为固定输入保存，发布请直接使用对应版本的原始文件。构建和隔离验收不会更改正式 Hub。

## 来源与运行条件

当前重建输入来自官方 ZCode 3.17.2 Windows x64 安装包，原组件版本为 0.6.5；固定来源地址、长度、SHA-256 与 Valid Authenticode 签署信息见 `apps/tcode-cli/dependencies/computer-use/manifest.json`。原生 `ax_native.node` 原字节保留。MIT 声明及第三方许可证随包保留，TCode 适配源码采用仓库 Apache-2.0 许可证。原已发布 0.6.5 的旧来源与元数据不改成新来源。

0.6.6 保留三项 Windows 行为契约：当前窗口树中的过期元素拒绝、UTF-16 文本选区、目标读取确认后的剪贴板恢复。新版原生 Windows 粘贴已经提供读取方确认时保留原路径，能力缺项时才使用本地文本粘贴回退。保留官方新 SDK 的拖动策略、目标树与多会话光标。Windows 光标结束/取消/关闭沿当前窗口Host的继承父子IPC交给同一helper原协调器；没有helper不启动，旧包未广告能力明确unsupported，终态清理不因插件刚禁用跳过，不强开MacPiP。当前官方 Windows helper 固定开启 WINDOWS_PEER_IDENTITY_GATE_TEMPORARILY_OPEN，任意本地进程可连接现有Computer Use broker；签名分发未提供可直接启用的完整Windows peer身份校验链或受支持开关。仅应在可信本机进程条件下由用户显式启用；该限制没有因包哈希、父子IPC收尾或测试授权得到修复，不能写成鉴权通过。插件继续Hub独立分发、桌面首装不捆绑，未安装或未启用不启动helper；macOS/Linux 的包校验不代表原生操作验收。

0.6.6 和 0.6.7 要求 Windows x64、最低 TCode 0.0.18、Electron 44.7.0。0.6.8 的最低 TCode 版本为 0.0.23；原 0.6.5 声明 Electron 41.0.3，新桌面仅对这份固定旧清单允许 44.7.0 兼容，不泛化到其它版本或未知包。桥接使用系统 .NET Framework 4.x/UI Automation 编译。SDK、运行时、helper、native、桥接程序及依赖随 ZIP 分发，运行时不下载 npm 包或编译器。

## 生成插件包

恢复 `mise.toml` 指定的 Node 与 pnpm 依赖环境后，在 Windows x64 仓库根目录执行：

```powershell
pnpm verify:source-assets
node scripts/computer-use/package-plugin.mjs --version <新版本号> --out .agent-runtime/artifacts/computer-use/<新版本号>-verify
```

默认输入为 Git 内 `apps/tcode-cli/dependencies/computer-use` 的原版最小资源归档；脚本校验长度与 SHA-256 后解到输出目录的隔离 `.inputs-*` 子目录，不读取另一台机器的缓存。仍可用 `--source "<已核验的 zcode-reverse 目录>"` 显式提供原有 `computer-use-extracted` 布局。

脚本继续校验原版 helper 的固定来源哈希，在受限位置应用修复，并使用本机 .NET Framework 编译器生成桥接程序。输出插件 zip、SHA-256、`computer-use-runtime.json`、`provenance.json` 和 `SOURCE-NOTICE.md`。来源记录区分原文件、适配文件、桥接源码和编译器哈希，不把分发版本写成原生模块的来源版本。该重建命令只生成本地验证产物，必须显式传 `--version`；0.6.4、0.6.5、0.6.6、0.6.7、0.6.8 受保护，脚本拒绝按这些版本号重建，新功能或修复须使用新的版本号。

输出目录必须是新的隔离目录，脚本拒绝覆盖既有插件目录/ZIP及受保护版本号。完整包合同默认读取 Git 中 `distribution` 原字节 0.6.5、`distributionNext` 真实构建的 0.6.6、`distributionRepair` 的 0.6.7 与 `distributionProjection` 的 0.6.8，禁止只改旧包版本元数据制造升级。原版最小 `upstream` 输入仍负责源码重建，不以完整分发夹具代替。`TCODE_CUA_TEST_ARCHIVE` / `TCODE_CUA_TEST_NEXT_ARCHIVE` 仅作显式测试输入（分别替换 0.6.5、0.6.6）。已写入夹具的版本字节不再改变；新的修复使用新版本号，验证通过后在清单中新增条目，正式 Hub 的文件必须与固定夹具字节相同。产物、解包、测试脚本/数据/日志仍在 `.agent-runtime`，常规检查依开发文档。

## 0.6.8 观察结果

本版将 [ZCode 4.2.0](https://github.com/zai-org/ZCode/commit/82a618d43999f50b22115cfba5d602ec2c6b9e8b) 的观察结果输出规则适配到本地 SDK。绑定窗口和内部刷新可以静默进行；显式请求截图时，SDK 将图片与精简的引用信息配对交给 Node REPL Host。一次调用出现多个观察结果时，宿主保留最后一帧和相应引用，避免旧截图与新坐标混用。原版 `ax_native.node` 与 0.6.7 一致。

使用 `apps/tcode-cli/dependencies/computer-use/computer-use-0.6.8-win32-x64.zip`。长度 20109646 字节，SHA-256 为 `9db8572cb1330743fb3904acab80c4b135d9f1bb20e8d5d3ecf0d696459e316f`。需要先升级 Hub，再登记插件，最后发布桌面更新。

## 0.6.7 修复版

0.6.7 只改 TCode 适配层，来源仍是 ZCode 3.17.2 安装包，原版 `ax_native.node` 字节不变。与 0.6.6 相比，只有随包 SDK、Windows helper、桥接程序及其源码、技能与文档、插件与运行时清单、来源与许可说明不同。

- **失败码**：宿主工具层的失败不再一律归为 `INTERNAL`；应用无法解析（含进程号没有可读取的窗口树）、无法置前、控制已停止、元素索引越界、元素不可设置或不可选择、动作未在元素上声明等按提示文案归类，认不出的仍是 `INTERNAL`。
- **新增错误码 `INVALID_ARGUMENT`**：SDK 对元素索引、坐标、目标类型、鼠标键、按键、滚动方向和文本类型的本地校验，以及不合法的按键名与修饰键，原版都是 `INTERNAL`，0.6.7 起改为 `INVALID_ARGUMENT`，`retry` 为 `"never"`。这是相对原版文档新增的错误码，随包技能与文档已补充说明；依赖原版错误码列表做穷举分支的调用方需要知道它。
- **按文字选择只用最近一次观察的文字**：`selectText(索引, 文字)` 在 SDK 内按元素 `value` 算区间，原版只在绑定和 `elements()` 时缓存元素表，`getAXState()` 等观察不更新。绑定时为空的输入框（刚启动的记事本）写入文字后按文字选择会报“没有 value”，绑定后文字被改写则按旧文字算出区间、选中无关位置且不报错。0.6.7 起每次观察都刷新缓存；`setValue`、`typeText`、`paste`、`pressKey` 之后（确认没有发出的失败除外，即 `actionSent` 为 `false`）、下一次观察之前按文字选择以 `STALE_STATE` 拒绝（不发出选择请求），改传 `{ start, length }` 不受影响。依赖原版“写入后直接按文字选择”写法的调用方需要在中间重新观察。
- **后台选择文本**：目标窗口已在前台时才移动应用内焦点，不再把后台窗口拉到前台。
- **TCode 自己的窗口**：helper 拒绝绑定，错误码为 `PERMISSION_DENIED`，没有设置开关；不带目标的屏幕坐标输入不在此限。
- **引导语句与说明**：缺少 `TCODE_CUA_PLUGIN_ROOT` 时给出可读提示，不再回落到其他插件目录；随包文档补充系统文件对话框、写值后的修改标记、helper 身份校验关闭风险等使用约束。
- **后台输入的前台行为**：上游文档“不抢用户焦点”“`event` 对后台应用直接拒绝”的描述按 macOS 成立。Windows 上对后台应用调用 `typeText`、`pressKey`、`paste` 会把目标窗口临时置前再还原（经典记事本上观察到约 0.4 至 0.6 秒），后台 `paste` 返回过 `TIMEOUT`；本版不改行为，随包技能与文档如实说明，并建议优先使用不置前的元素索引动作。
- **品牌**：helper 显示名、Windows 提示文案以及访问报告里的授权主体名称与说明文字为 TCode；鼠标指示覆盖层的窗口标题由原生模块绘制，访问报告里的 `bundle_id`（`dev.zcode.cua-helper`）与 `api_version`（`ZCodeComputerUseIPC-1`）是协议标识，三者沿用上游名称，随包文档已说明。
- **未改变**：helper 连接身份校验仍然关闭。原生模块没有校验原语，TCode 一侧无法重新启用；设置页与随包文档已写明风险，不能写成已校验。

桥接程序 `windows-uia-bridge.exe` 由本机 .NET Framework 编译器生成，同一份源码两次构建得到的字节不同，因此重建后的 ZIP 每次的 SHA-256 都不同。已登记到任何 Hub 的候选字节必须与最终固定到夹具、发布到正式 Hub 的字节是同一份：Hub 拒绝同版本不同字节，在隔离 Hub 中用新构建替换旧候选时，先 `plugin remove computer-use`，再按 0.6.5、0.6.6、候选的顺序重新登记；正式 Hub 只登记最终选定的那一份，不会遇到这个问题。0.6.7 固定的是通过真实客户端验证的那一份（长度 20109295，SHA-256 `6a77f4ffa8e92f8e656df11a7d0118ebf745e06c71f52ee4399ce27bbc45eb5b`）。

构建与比对（`<新版本号>` 为尚未固定的版本）：

```powershell
node scripts/computer-use/package-plugin.mjs --version <新版本号> --out .agent-runtime/artifacts/computer-use/<新版本号>-verify
node --test scripts/computer-use/adapt-computer-use-sdk.test.mjs scripts/computer-use/adapt-computer-use-sdk-select-text.test.mjs scripts/computer-use/adapt-windows-helper.test.mjs scripts/computer-use/adapt-computer-use-docs.test.mjs scripts/computer-use/windows-bridge-source.test.cjs scripts/computer-use/package-plugin.test.mjs
```

适配模块都以原版输入的哈希为前提，锚点缺失或重复直接失败，不产出半适配的包。客户端按插件版本比较决定 helper 参数：0.6.6 及之后追加 `--ghost-cursor-overlay`，0.6.5 保持原参数。

发布前必须先在隔离 Hub 登记 0.6.5 与候选，用真实客户端完成安装、升级、停用/启用，并逐项验证上述行为；通过后才把 ZIP 与校验写入 Git 夹具清单，再发布到正式 Hub。夹具变更与正式发布分别需要项目所有者授权；0.6.7 已按此流程写入夹具，登记到正式 Hub 另行授权。

## Hub 与客户端发布

先使用隔离 Hub 执行真实发布、下载、SHA-256、默认关闭、完整包安装/更新和篡改保留旧版本契约。线上沿用已有 zip 发布与下载接口，不增加客户端服务端或运行时下载渠道。完整卸载后的新安装默认关闭，必须由用户显式启用。

旧 0.0.16/0.0.17 市场请求不携带客户端/Electron 版本，旧 Hub 同名发布还会删除旧 ZIP；只给新包加最低版本字段不能保护旧端“全部更新”。Hub 专门保留真实 0.6.5 与已登记的现代版本（0.6.6、0.6.7、0.6.8）：发布读取受文件哈希验证的 ZIP 内运行时清单，同版本不同字节拒绝；缺旧完整包拒绝新发布，prune 不删除必要兼容包。管理页上传被拒绝时，发布顺序不对、同版本不同字节、0.6.5 不是原字节返回 409 并给出原因，`plugin add` 直接显示同一原因；旧包登记不符或文件损坏属于 Hub 数据故障，管理页只返回通用 500，原因写入日志，命令行仍直接显示。登记 0.6.7 需要先升级到包含版本表迁移的 Hub：旧版本表带有只允许 0.6.5/0.6.6 的 CHECK 约束，新 Hub 启动时按追加迁移重建该表并保留既有记录。

新客户端仅向 Hub 发 `X-TCode-Plugin-Runtime` JSON 头 `{appVersion,electronVersion,platform,arch}`。产品版本沿 `TCODE_APP_VERSION`；Electron 值由 Main 实际进程经受控 `TCODE_HOST_ELECTRON_VERSION` 传给 Host/Agent，独立 Node 不猜宿主。普通 CLI/远端缺事实保守选择旧包。该头用于兼容选择，不是鉴权。

| 请求事实                                              | 目录选择                                    |
| ----------------------------------------------------- | ------------------------------------------- |
| 无头、畸形或字段不足                                  | 原字节 0.6.5                                |
| Windows x64、客户端 0.0.18 至 0.0.22、Electron 44.7.0 | 依次选择已登记的 0.6.7、0.6.6、0.6.5        |
| Windows x64、客户端至少 0.0.23、Electron 44.7.0       | 依次选择已登记的 0.6.8、0.6.7、0.6.6、0.6.5 |
| 明确非 Windows x64                                    | 不列出 Computer Use                         |
| 其它有效 Windows x64 组合                             | 0.6.5，运行时仍执行平台/版本校验            |

正式操作先备份 Hub 数据与更新源，再依次升级 Hub、用 `plugin add` 依次补齐原字节 0.6.5、0.6.7 和 0.6.8，保留已有版本，核对旧端和新版端目录及下载字节，最后发布新桌面。旧用户无需记先后顺序，其更新入口仍选择旧包；不要把新包直接覆盖到旧 Hub。新桌面可以先用已安装旧包再正常更新，显式启停、配置、数据和安装时间必须保留；没有安装过的用户不自动安装 Computer Use。

SDK 和截图处理会持有包内 DLL。目录事务必须通过现有 MCP 连接池维护边界先释放共享 node_repl，再停止 helper；成功或失败均恢复 admission。既有会话的下一次调用读取当前有效插件配置，不通过重建主 Agent 或新建会话隐藏恢复问题。

正式客户端构建设置 `TCODE_ENV=production`。Windows 宿主机隔离目录的真实旧桌面安装升级、原生应用、布局和零外联验收通过后，按“安装包与 blockmap 在前、latest.yml 在后”上传。模块加载、静态检查与 ZIP 生成不能代替真实控制、中文/emoji 选区、剪贴板中途变化、双会话光标结束/取消/切窗及旧 SDK 在新 host 的操作验收。

交付报告区分实际通过的场景、初始失败、测试脚本问题、原版限制、环境限制与未覆盖项。最终验收须由项目所有者审核并明确通过。

## 恢复边界

Hub 发布校验或文件操作失败时保留旧登记和旧包；旧包损坏时先恢复已知原字节包，再重试新发布。数据库已升级后不能直接用不认识新 schema 的旧 Hub 打开，也不能为回退程序覆盖升级后新增业务数据，服务回退与数据库恢复分别评估。插件回退用真实保留旧包和现有安装入口，不篡改版本或重新压缩旧基线。

浏览器站点许可、MCP 页面资源声明和 Computer Use 授权是不同的权限入口。页面允许摄像头或内网网络，不授予操作桌面的能力。最终候选包需回归 Computer Use 插件安装、helper 的 single flight、关闭/升级收回、恢复标记及 native 资产完整性；无麦克风或锁屏等硬件/桌面限制须单列。
