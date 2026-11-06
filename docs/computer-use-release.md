# Windows Computer Use 插件构建与发布

本轮目标是 TCode 0.0.18、Electron 44.7.0、Computer Use 0.6.6 与 Hub 0.2.1。0.6.6 当前为尚未发布的候选，最终交付必须与固定完整包测试输入保持同一字节和 SHA-256。0.6.4/0.6.5 已发布包保持原样；本地构建不代表已上传或部署。

## 来源与运行条件

当前重建输入来自官方 ZCode 3.17.2 Windows x64 安装包，原组件版本为 0.6.5；固定来源地址、长度、SHA-256 与 Valid Authenticode 签署信息见 `apps/tcode-cli/dependencies/computer-use/manifest.json`。原生 `ax_native.node` 原字节保留。MIT 声明及第三方许可证随包保留，TCode 适配源码采用仓库 Apache-2.0 许可证。原已发布 0.6.5 的旧来源与元数据不改成新来源。

0.6.6 保留三项 Windows 行为契约：当前窗口树中的过期元素拒绝、UTF-16 文本选区、目标读取确认后的剪贴板恢复。新版原生 Windows 粘贴已经提供读取方确认时保留原路径，能力缺项时才使用本地文本粘贴回退。保留官方新 SDK 的拖动策略、目标树与多会话光标。Windows 光标结束/取消/关闭沿当前窗口Host的继承父子IPC交给同一helper原协调器；没有helper不启动，旧包未广告能力明确unsupported，终态清理不因插件刚禁用跳过，不强开MacPiP。当前官方 Windows helper 固定开启 WINDOWS_PEER_IDENTITY_GATE_TEMPORARILY_OPEN，任意本地进程可连接现有Computer Use broker；签名分发未提供可直接启用的完整Windows peer身份校验链或受支持开关。仅应在可信本机进程条件下由用户显式启用；该限制没有因包哈希、父子IPC收尾或测试授权得到修复，不能写成鉴权通过。插件继续Hub独立分发、桌面首装不捆绑，未安装或未启用不启动helper；macOS/Linux 的包校验不代表原生操作验收。

新包要求 Windows x64、最低 TCode 0.0.18、Electron 44.7.0；原 0.6.5 声明 Electron 41.0.3，新桌面仅对这份固定旧清单允许 44.7.0 兼容，不泛化到其它版本或未知包。桥接使用系统 .NET Framework 4.x/UI Automation 编译。SDK、运行时、helper、native、桥接程序及依赖随 ZIP 分发，运行时不下载 npm 包或编译器。

## 生成插件包

恢复 `mise.toml` 指定的 Node 与 pnpm 依赖环境后，在 Windows x64 仓库根目录执行：

```powershell
pnpm verify:source-assets
node scripts/computer-use/package-plugin.mjs --version 0.6.6 --out .agent-runtime/artifacts/computer-use/0.6.6-verify
```

默认输入为 Git 内 `apps/tcode-cli/dependencies/computer-use` 的原版最小资源归档；脚本校验长度与 SHA-256 后解到输出目录的隔离 `.inputs-*` 子目录，不读取另一台机器的缓存。仍可用 `--source "<已核验的 zcode-reverse 目录>"` 显式提供原有 `computer-use-extracted` 布局。

脚本继续校验原版 helper 的固定来源哈希，在受限位置应用修复，并使用本机 .NET Framework 编译器生成桥接程序。输出插件 zip、SHA-256、`computer-use-runtime.json`、`provenance.json` 和 `SOURCE-NOTICE.md`。来源记录区分原文件、适配文件、桥接源码和编译器哈希，不把分发版本写成原生模块的来源版本。该重建命令只生成本地验证产物；已发布 0.6.5 的原字节基线不被覆盖，新功能或修复发布时须显式传入确认的新版本。

输出目录必须是新的隔离目录，脚本拒绝覆盖既有插件目录/ZIP及已发布版本号。完整包合同默认读取 Git 中 `distribution` 原字节 0.6.5 与 `distributionNext` 真实构建的 0.6.6，禁止只改旧包版本元数据制造升级。原版最小 `upstream` 输入仍负责源码重建，不以完整分发夹具代替。`TCODE_CUA_TEST_ARCHIVE` / `TCODE_CUA_TEST_NEXT_ARCHIVE` 仅作显式测试输入；候选实现变化后重建并同步尚未发布的新夹具和清单，最终 Hub 文件必须与最后固定夹具字节相同。产物、解包、测试脚本/数据/日志仍在 `.agent-runtime`，常规检查依开发文档。

## Hub 与客户端发布

先使用隔离 Hub 执行真实发布、下载、SHA-256、默认关闭、完整包安装/更新和篡改保留旧版本契约。线上沿用已有 zip 发布与下载接口，不增加客户端服务端或运行时下载渠道。完整卸载后的新安装默认关闭，必须由用户显式启用。

旧 0.0.16/0.0.17 市场请求不携带客户端/Electron 版本，旧 Hub 同名发布还会删除旧 ZIP；只给新包加最低版本字段不能保护旧端“全部更新”。Hub 0.2.1 专门保留真实 0.6.5/0.6.6：发布读取受文件哈希验证的 ZIP 内运行时清单，同版本不同字节拒绝；缺旧完整包拒绝新发布，prune 不删除必要兼容包。

新客户端仅向 Hub 发 `X-TCode-Plugin-Runtime` JSON 头 `{appVersion,electronVersion,platform,arch}`。产品版本沿 `TCODE_APP_VERSION`；Electron 值由 Main 实际进程经受控 `TCODE_HOST_ELECTRON_VERSION` 传给 Host/Agent，独立 Node 不猜宿主。普通 CLI/远端缺事实保守选择旧包。该头用于兼容选择，不是鉴权。

| 请求事实                                             | 目录选择                           |
| ---------------------------------------------------- | ---------------------------------- |
| 无头、畸形或字段不足                                 | 原字节 0.6.5                       |
| Windows x64、客户端至少 0.0.18、Electron 精确 44.7.0 | 已登记 0.6.6，尚未登记则保留 0.6.5 |
| 明确非 Windows x64                                   | 不列出 Computer Use                |
| 其它有效 Windows x64 组合                            | 0.6.5，运行时仍执行平台/版本校验   |

正式操作先备份 Hub 数据与更新源，再依次升级 Hub 0.2.1、用既有 `plugin add` 登记原字节 0.6.5 和最终 0.6.6、核无头/现代目录及两包下载字节，最后发布新桌面。旧用户无需记先后顺序，其更新入口仍选择旧包；不要把新包直接覆盖到旧 Hub。新桌面可以先用已安装旧包再正常更新，显式启停、配置、数据和安装时间必须保留；没有安装过的用户不自动安装 Computer Use。

SDK 和截图处理会持有包内 DLL。目录事务必须通过现有 MCP 连接池维护边界先释放共享 node_repl，再停止 helper；成功或失败均恢复 admission。既有会话的下一次调用读取当前有效插件配置，不通过重建主 Agent 或新建会话隐藏恢复问题。

正式客户端构建设置 `TCODE_ENV=production`。Windows 宿主机隔离目录的真实旧桌面安装升级、原生应用、布局和零外联验收通过后，按“安装包与 blockmap 在前、latest.yml 在后”上传。模块加载、静态检查与 ZIP 生成不能代替真实控制、中文/emoji 选区、剪贴板中途变化、双会话光标结束/取消/切窗及旧 SDK 在新 host 的操作验收。

交付报告区分实际通过的场景、初始失败、测试脚本问题、原版限制、环境限制与未覆盖项。最终验收须由项目所有者审核并明确通过。

## 恢复边界

Hub 发布校验或文件操作失败时保留旧登记和旧包；旧包损坏时先恢复已知原字节包，再重试新发布。数据库已升级后不能直接用不认识新 schema 的旧 Hub 打开，也不能为回退程序覆盖升级后新增业务数据，服务回退与数据库恢复分别评估。插件回退用真实保留旧包和现有安装入口，不篡改版本或重新压缩旧基线。

浏览器站点许可、MCP 页面资源声明和 Computer Use 授权是不同的权限入口。页面允许摄像头或内网网络，不授予操作桌面的能力。最终候选包需回归 Computer Use 插件安装、helper 的 single flight、关闭/升级收回、恢复标记及 native 资产完整性；无麦克风或锁屏等硬件/桌面限制须单列。
