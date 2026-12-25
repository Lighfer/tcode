# 官方市场本地目录与 Hub 内网市场

## 行为

商店官方市场 `tcode-plugins-official` 只由应用内置播种维护，不再拉取任何远端目录。

- 官方市场没有默认 CDN / git / URL source
- Catalog Auto-Refresh 不对官方市场发起网络请求
- Manual Refresh 跳过官方市场；个人来源仍按原 source 刷新
- 已落盘的退役 Z.ai CDN source 与 `cdn-marketplace.json` 分片在 ensure 时改写/删除，不继续混入公开目录
- 后续自建仓库通过 Personal Source（git / GitHub / URL / 本地目录）添加，不占用官方市场 id

## Hub 内网市场

`tcode-hub` 是第二个默认登记的市场，source 为客户端服务端点上的 `/marketplace/marketplace.json`
（清单由内网 Hub 提供，契约见 `apps/tcode-hub/hub.spec.md`）。

- 展示：与官方市场同属商店「公开」分段（Featured 只来自官方市场），不可移除。
- 登记：`ensureDefaultPluginMarketplaces` 缺失时补种；记录仍是自动补种的形态
  （source 的路径为 Hub 清单路径）而服务端点已变化时，改写 source 并清空 `lastUpdated` 与刷新失败，
  因为旧清单里的 zip 地址仍指向旧端点；用户手工指向其它地址的记录不改动；
  服务端点配置非法时不补种，也不影响其它市场。
- 拉取：进入商店页（`getPluginsOverview`）时按需刷新，仅在没有缓存或缓存超过 1 分钟时请求；
  当前自动登记的 Hub 失败静默保留缓存，不写刷新告警；通过旁路失败时间避免持续请求，并在 5 分钟内不再重试；请求含响应体最多 3 秒，商店最多为此多等 4.5 秒，
  Hub 不可达只影响 Hub 插件列表，不影响商店其它内容。同一存储目录的并发刷新共用一次请求。
- 下载：zip 来源默认要求 HTTPS；http 只放行回环地址与服务端点同源地址（即 Hub 自身），
  其它内网 http 地址一律拒绝，避免第三方市场借插件下载探测内网。`sha256` 校验对所有来源强制执行。

## 内置插件作者

## 原版文档与技能创建插件

- 用户已确认持有官方商业授权。文档内容取自官方 ZCode 3.14.4 Windows 发行包中的 documents/pdf/presentations/spreadsheets 0.1.7，
  完整保留四类技能、路由、参考、生成/编辑/检查脚本和各技能的 LICENSE.txt；发布为兼容聚合入口 `document-skills`。
  额外提供同名技能/命令作为路由入口，不能只有商店卡片而没有实际功能。原版 `skill-creator` 0.1.0 保留完整正文。
- 发布元数据作者为 TCode；上游来源登记为 ZCode，来源清单记录原安装包与逐文件 SHA256。许可证原文不改写；
  产品路径 `.zcode` 适配为 `.tcode`，不绑定已下线的官方账号。v4.2.0 同步后办公四插件不再分发 visual-judge 子代理，
  演示文稿视觉检查由当前 Agent 直接查看本地渲染图完成。
- 原版技能自动下载/安装 Python、Node、字体、LibreOffice 与浏览器的路径关闭，环境检查只报告本地能力与缺项。
  PDF 工具的 `env.fix` 和缺少 pypdf 的自动安装也必须在调用包管理器前拒绝。Node/Python 脚本不自动安装依赖。
  本地依赖由离线安装或管理员提供的内网资源准备；不能把宿主已安装依赖当作干净 Sandbox 的运行证据。
- HTML/PDF 渲染只读取本地文件、data/blob 资源，不访问 HTML 中的 HTTP 资源或 WebSocket；浏览器禁用后台联网，阻止 service worker。
  浏览器解析复用已安装的 Chromium/Chrome/Edge，缺少时报告离线准备要求，不调用 npx 或安装器。
  数学渲染使用本地 KaTeX 的脚本、样式与字体；缺少依赖时明确报告公式未渲染，不能静默丢失内容或回退公网 CDN。
  Mermaid 使用本地脚本，PDF 与海报均在导出前完成图表及全部公式；已有部分渲染不跳过剩余内容。
  图表语法错误或缺少本地库停止导出，不能用超时告警输出原始图表代码，详见文档插件的 `offline-render.spec.md`。
  Tectonic 只使用已缓存资源并关闭不可信输入能力，资源不全时报告失败；不下载 TeX 包。
- 表格重算复用本地 LibreOffice，使用隔离临时用户目录与输出目录执行无界面转换，完成后原子替换文件，保留公式并扫描缓存结果。
  Windows、macOS、Linux 都有完整子进程超时；不修改用户的 Basic 宏或共享 LibreOffice 用户目录，也不自动安装程序。
  Windows 优先使用等待 Office 完整退出的 soffice.com 控制台入口，再释放隔离目录，避免 GUI 启动器提前返回。
  独立临时目录的清理是尽力释放；Windows 短暂文件占用不能把已生成并原子替换的正确表格改报为重算失败。
  转换失败、超时和结果扫描失败仍如实返回；不得因清理语义而吞掉这些错误。
  生成的设计 HTML 使用本地字体，不注入 Google Fonts 链接。正文中的离线规则同样适用于路由和依赖说明。
- 切换 Hub 端点后，旧端点市场清单不能当作新端点缓存展示；已安装插件保留，新的有效清单成功写入后才重新展示新端点插件。
- 开发与发布两条 Agent 暂存链必须打包实际内容、来源清单与许可证，校验必需脚本；首启默认启用原技能，
  保留旧个人插件和用户技能，不能为了改名删除用户内容。原版功能通过实际创建、读取、编辑和检查 docx/pdf/pptx/xlsx 与创建技能验证。

随包内置插件的作者统一为 `TCode`，且不带外部主页链接：

- 官方市场条目：`OFFICIAL_PLUGIN_DEFINITIONS[].listing.author`
- 插件 manifest：`packages/*/.tcode-plugin/plugin.json` 的 `author`

`node-repl-host` 没有 listing；UI 按完整官方 id 从商店、已安装条、管理已安装、设置、搜索与计数统一隐藏，
保留完整运行清单与默认启用状态。个人来源同名插件正常显示，规则见 UI 的 `internalPluginVisibility.spec.md`。
作者只用于展示与搜索，不参与官方插件判定。

## 所有者

`ensureDefaultPluginMarketplaces` 是官方与 Hub 默认 known record 的唯一写入入口：
官方记录缺失时登记 bundled source，已有远端 source 时改写成 bundled 并清掉刷新失败；
Hub 记录的补种与改写由 `reconcileHubMarketplaceRecord` 完成。

`rebuildOfficialMarketplaceSync` 是官方合并目录的唯一写入入口，只读 bundled 分片。

`updateMarketplace` 对官方 id 直接跳过，不走 `addMarketplace` 的远端拉取。

`refreshHubMarketplaceIfStale`（Bootstrap 协议层）是 Hub 清单按需刷新的唯一入口，经 `updateMarketplace` 落盘。

## 验收

- 新安装的 `known_marketplaces.json` 官方记录 source 为 `{ source: "bundled" }`，并包含指向服务端点的 `tcode-hub` 记录
- 旧记录若仍指向 `cdn-zcode.z.ai/.../official-plugin/marketplace.json`，下次 ensure 后改为 bundled，且公开目录不再出现 CDN 插件
- 进入商店页或点顶栏刷新都不会请求 Z.ai 官方目录；唯一的自动请求是服务端点上的 Hub 清单
- 用户仍可添加个人 git/URL 市场，供后续自建仓库接入
- Hub 上发布的插件可在商店安装；包被篡改或替换后旧清单的下载被拒绝
- 商店与插件详情中所有用户可见的随包内置插件的开发者显示 `TCode`；内部宿主无用户管理入口

# Hub 官方镜像兼容

官方远端目录仍不由客户端读取。Hub 的官方镜像条目属于 `tcode-hub` 市场，本地内置市场保持 bundled。
Hub 下发的 zip 保留 ZCode 原版清单，安装、版本读取、插件发现和技能归属都支持 `.zcode-plugin/plugin.json`，
优先级位于 `.tcode-plugin` 后面，不改变已有 Claude/Codex 兼容路径。只兼容内容清单，不恢复账号、OAuth、官方 MCP 或遥测。
名称/路径/哈希/大小校验与既有安装链路相同；不能因来源是 Hub 跳过验证。客户端只下载 Hub 的清单、zip 和媒体。

## ZCode 内容插件的路径变量

接受原版 `.zcode-plugin/plugin.json` 时，MCP 解析器同时识别
`ZCODE_PLUGIN_ROOT`、`ZCODE_PLUGIN_DATA`、`ZCODE_PROJECT_DIR`，分别映射到加载器确定的插件根目录、
插件数据目录和当前工作目录。原有 TCODE 与 CLAUDE 同义变量保持一致，不读取同名环境变量来猜测路径。
stdio 子进程获得这三项兼容环境变量；显式清单配置仍按现有变量和敏感字段规则解析。

会话标识和技能目录只允许在已有运行时或技能上下文中解析。ZCODE 同义变量不能在 MCP 静态清单中
伪造会话、插件身份或官方 MCP 凭据；`TCODE_PLUGIN_ID` 仍由加载器在清单环境变量合并后权威写入。
这项兼容只支持本地内容运行，不恢复上游账号、套餐、遥测及官方远端服务。

插件 MCP 清单的 `protocolVersion` 使用配置入口已有的同一枚举校验，并传入 stdio、HTTP 和 SSE 的
既有 MCP 适配器。缺省保持自动协商；显式 `legacy`、`auto` 或 `2026-07-28` 不能在插件加载时被丢弃。
非法值禁用对应服务并给出诊断，不能静默改成其它协议。协议声明不改变插件身份或官方鉴权边界。

验收使用真实 Excalidraw 和九个 Craft 分发包：解析后的参数、cwd 与环境变量不存在未展开的
插件路径变量；带空格和中文的目录正确传入；用户配置默认值正常；敏感配置不能出现在可见参数里，
缺少必要值仍禁用对应服务；三种命名的会话及技能变量在缺少上下文时均明确报错。
