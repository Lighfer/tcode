# 电脑控制设置页：运行时不可用原因

## 范围

仅限 Windows 桌面本机工作区的「设置 → 电脑控制」。macOS 权限页、远端与 Linux 的不支持卡片、Web 展示保持现状；不新增平台 API、审批、自动修复、自动重试或自动重装流程。

## 产品规则

- 电脑控制已启用时，设置页展示 Host 报告的运行时状态：只有 `unavailable` 显示提示卡；`inactive`、`ready`、查询中和查询失败都不显示，不增加常驻噪声。插件未启用时不查询、不显示。
- 提示卡位于总开关卡片下方，由警告图标、标题「电脑控制当前无法运行」、一段按原因码本地化的说明和「重新检测」按钮组成。图标加文字，不只靠颜色表达；使用 DESIGN.md 的警告语义色与 `text-ui-*` 字号，首层容器 `rounded-xl`。
- 说明由原因码决定，中英文各一份，包含必要的版本事实和下一步（升级 TCode、更新或重新安装插件）。原因码未知，或缺少该原因所需的版本事实时，显示通用说明并指向应用日志。界面不显示 Host 的原始异常文本、本机路径和调用栈。
- 提示卡只做说明，不替用户关闭开关、重装插件或升级客户端；总开关与输入框入口开关保持原有行为。
- 「重新检测」重新向 Host 查询；检测中按钮禁用并显示「检测中…」，保留上一次结果直到新结果返回。

## 状态所有者与事件顺序

- 运行时是否可用的唯一事实来源是 Host 的有效运行时解析（见 `packages/services/src/cua-permission-broker/computer-use.spec.md`）。设置页只持有最近一次投影，不派生、不持久化、不广播，也不写入 Zustand。
- 查询时机各一次，不轮询：进入页面；工作区、插件版本或安装包状态变化；该插件的在途操作（启用、停用、安装、更新、重装）结束；点击「重新检测」。
- 插件管理 store 对启用开关是乐观更新：界面先显示新状态，Host 随后才落盘。因此提示卡只在该插件没有在途操作时才评估与显示；操作进行中卸载提示卡并丢弃旧请求，操作结束后重新挂载并查询一次，读到的就是 Host 已落定的状态。不用延时、轮询或二次探测补位。
- 同一页面内只采用最后发起的请求结果；组件卸载、工作区或插件状态变化后，旧请求的返回丢弃，并且切换时立即清掉旧提示，不把上一个插件版本的失败带到新版本上。
- 查询通道本身失败（RPC 错误）不显示提示卡，写 UI 日志 warn；用户可重新进入页面。

```mermaid
sequenceDiagram
  participant S as 设置页：电脑控制
  participant P as 插件管理 store（乐观更新）
  participant Q as 状态查询（最后请求优先）
  participant H as Host：getRuntimeStatus
  S->>P: 切换开关
  P-->>S: 界面先显示新状态，操作在途
  Note over S,Q: 在途期间不挂载提示卡，旧请求的返回被丢弃
  P->>H: 写入启用状态
  H-->>P: 落盘完成
  P-->>S: 操作结束
  S->>Q: 挂载 / 工作区或插件状态变化 / 重新检测
  Q->>H: 第 N 次查询
  Note over Q: 第 N+1 次发出后，第 N 次的返回被丢弃
  H-->>Q: inactive / ready / unavailable(原因码、版本事实)
  Q-->>S: 仅 unavailable 渲染提示卡
```

## 文案

占位符 `{pluginVersion}`、`{minimumClientVersion}`、`{requiredElectronVersion}` 取自 Host 返回的版本事实；缺少所需事实时按 unknown 显示。

| 原因码                     | 中文                                                                                                                             | English                                                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 标题                       | 电脑控制当前无法运行                                                                                                             | Computer Use can't run right now                                                                                                                                       |
| platform_unsupported       | 电脑控制插件仅支持 Windows x64。                                                                                                 | The Computer Use plugin only supports Windows x64.                                                                                                                     |
| package_unavailable        | 插件安装文件缺失或无法读取。请在「插件」中重新安装电脑控制插件。                                                                 | The plugin's installed files are missing or unreadable. Reinstall the Computer Use plugin in Plugins.                                                                  |
| package_invalid            | 插件安装包结构不符合要求。请在「插件」中重新安装电脑控制插件。                                                                   | The plugin package structure is invalid. Reinstall the Computer Use plugin in Plugins.                                                                                 |
| manifest_incompatible      | 插件运行时清单与当前 TCode 不兼容。请更新电脑控制插件。                                                                          | The plugin's runtime manifest is incompatible with this version of TCode. Update the Computer Use plugin.                                                              |
| client_version_unsupported | 电脑控制插件 {pluginVersion} 要求 TCode {minimumClientVersion} 或更高版本。请升级 TCode。                                        | Computer Use plugin {pluginVersion} requires TCode {minimumClientVersion} or later. Update TCode.                                                                      |
| electron_incompatible      | 电脑控制插件 {pluginVersion} 面向 Electron {requiredElectronVersion}，与当前 TCode 的桌面运行时不兼容。请升级 TCode 或更新插件。 | Computer Use plugin {pluginVersion} targets Electron {requiredElectronVersion}, which is not compatible with this TCode's desktop runtime. Update TCode or the plugin. |
| integrity_failed           | 插件文件未通过完整性校验，可能已损坏或被改动。请在「插件」中重新安装电脑控制插件。                                               | The plugin files failed the integrity check and may be damaged or modified. Reinstall the Computer Use plugin in Plugins.                                              |
| version_mismatch           | 插件登记版本与安装包版本不一致。请在「插件」中重新安装电脑控制插件。                                                             | The registered plugin version does not match the installed package. Reinstall the Computer Use plugin in Plugins.                                                      |
| unknown                    | 插件运行时校验失败。详情见应用日志。                                                                                             | The plugin runtime check failed. See the application log for details.                                                                                                  |
| 按钮                       | 重新检测 / 检测中…                                                                                                               | Check again / Checking…                                                                                                                                                |

## 验收场景

- 映射：每个原因码得到上表对应文案及占位符；未知原因码和缺少版本事实都落到 unknown；中英文文案键一一对应，占位符一致。
- 最后请求优先：先后发起两次查询，先发起的晚返回时被丢弃；卸载或销毁后的返回不再更新；失败时清空结果并通知；检测中保留上一次结果。
- 查询上下文：只有插件已启用、Windows 本机工作区、且该插件没有在途操作时才给出查询上下文（否则不挂载提示卡）；刷新键随插件版本与安装包状态变化，二者都不变时保持不变。
- 真实桌面（隔离环境，Windows 本机工作区，已安装并启用 0.6.6）：运行时校验失败时「设置 → 电脑控制」显示对应原因；最低客户端不满足与文件被篡改分别得到版本说明和完整性说明；恢复后点击「重新检测」或重新进入页面，提示消失；停用插件后不显示；故障仍在时重新启用插件，开关操作结束后不离开页面即显示原因卡；macOS 与远端路径的既有展示不变。截图与日志登记在运行目录，未实测的部分如实标注。
