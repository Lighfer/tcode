# Windows Computer Use 插件构建与发布

Computer Use 0.6.5 最初修复时的客户端为 TCode 0.0.11、Hub 为 0.1.0；当前客户端与 Hub 版本以各自 `package.json` 为准，三者独立管理。0.6.4 是首次发布记录，不能用修复内容替换该同版本包。

## 来源与运行条件

组件来自项目所有者提供的 ZCode 3.14.5 Windows x64 包，原版 SDK / Computer Use 组件版本为 0.6.3。原版 `ax_native.node` 不修改。原版插件清单的 MIT 声明及依赖许可证随包保留；新增适配源码采用本仓库 Apache-2.0 许可证。

0.6.5 仅修复项目所有者批准的三项 Windows 行为：当前窗口树中的过期元素校验、正确设置 UTF-16 文本选择范围、粘贴读取确认后的剪贴板恢复。SDK 的公共 API、helper 的公开消息、其他原生逻辑保持原版边界。Windows 连接鉴权缺口按已确认决定保留；不能将它列为安全校验通过。macOS PiP 不属于本次 Windows 功能承诺。

运行要求为 Windows x64、最低 TCode 0.0.11、Electron 41.0.3。小型 UI Automation 桥接程序使用 Windows 自带 .NET Framework 4.x / UI Automation；本次在干净 Windows 11 Sandbox 验证。SDK、库运行时、helper、原生模块、桥接程序及实际依赖随 zip 下载，运行时不下载 npm 包或编译器。

## 生成插件包

恢复 `mise.toml` 指定的 Node 与 pnpm 依赖环境后，在 Windows x64 仓库根目录执行：

```powershell
pnpm verify:source-assets
node scripts/computer-use/package-plugin.mjs --version 0.6.5 --out .codex-runtime/artifacts/computer-use
```

默认输入为 Git 内 `apps/tcode-cli/dependencies/computer-use` 的原版最小资源归档；脚本校验长度与 SHA-256 后解到输出目录的隔离 `.inputs-*` 子目录，不读取另一台机器的缓存。仍可用 `--source "<已核验的 zcode-reverse 目录>"` 显式提供原有 `computer-use-extracted` 布局。

脚本继续校验原版 helper 的固定来源哈希，在受限位置应用修复，并使用本机 .NET Framework 编译器生成桥接程序。输出插件 zip、SHA-256、`computer-use-runtime.json`、`provenance.json` 和 `SOURCE-NOTICE.md`。来源记录区分原文件、适配文件、桥接源码和编译器哈希，不把分发版本写成原生模块的来源版本。该重建命令只生成本地验证产物；已发布 0.6.5 的原字节基线不被覆盖，新功能或修复发布时须显式传入确认的新版本。

完整包契约测试默认读取 Git 内的真实 0.6.5 分发基线，不依赖历史运行目录；更新场景在 `.codex-runtime/tests` 只修订版本元数据，保留真实原生文件和完整性校验。`TCODE_CUA_TEST_ARCHIVE` 可显式指定待验证 ZIP。原版最小构建输入与完整分发基线作为固定依赖入库，新增构建输出、测试解包、脚本、截图、测试数据与日志仍不入库。常规架构、类型和 Lint 检查依照 `docs/development.md`。

## Hub 与客户端发布

先使用隔离 Hub 执行真实发布、下载、SHA-256、默认关闭、完整包安装/更新和篡改保留旧版本契约。线上沿用已有 zip 发布与下载接口，不增加客户端服务端或运行时下载渠道。完整卸载后的新安装默认关闭，必须由用户显式启用。

SDK 和截图处理会持有包内 DLL。目录事务必须通过现有 MCP 连接池维护边界先释放共享 node_repl，再停止 helper；成功或失败均恢复 admission。既有会话的下一次调用读取当前有效插件配置，不通过重建主 Agent 或新建会话隐藏恢复问题。

正式客户端构建必须设置 `TCODE_ENV=production`。Sandbox 对话中的 API、生命周期、真实应用闭环、布局及零外联验证通过后，按“安装包 → blockmap → latest.yml”的顺序上传。最后核对公开下载和实际客户端更新。只改变插件版本时，客户端版本和 Hub 版本不自动变化。

交付报告区分实际通过的场景、初始失败、测试脚本问题、原版限制、环境限制与未覆盖项。最终验收须由项目所有者审核并明确通过。

<!-- upstream-sync-aac475 -->

## 与本轮 ZCode 源码同步的边界

ZCode aac4755666d09fdcd70272fcf063c077a639015f 的浏览器权限、MCP 页面和 Gen UI 接入桌面壳时，继续保留现有 Windows Computer Use 插件、共享 helper、鉴权及上述三项原生适配。不以本次源码同步替换 ax_native.node，不恢复其他模拟器扩展或手机中继。

浏览器站点许可、MCP 页面资源声明和 Computer Use 授权是不同的权限入口。页面允许摄像头或内网网络，不授予操作桌面的能力。最终候选包需回归 Computer Use 插件安装、helper 的 single flight、关闭/升级收回、恢复标记及 native 资产完整性；无麦克风或锁屏等硬件/桌面限制须单列。
