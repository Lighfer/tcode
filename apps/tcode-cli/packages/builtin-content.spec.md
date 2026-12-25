# 内置内容插件同步与离线执行

内置内容来自固定 ZCode a9fe401eede6e6e5e01be9048679c206fe6f02d9；TCode Guide、Android Emulator、iOS Simulator 与旧会话恢复补齐正式源码与离线随包资源。沿现有 official-plugin definitions、enabled/suppressed/override 和缓存播种所有者工作，不另存启用状态，不自动安装 SDK、模拟器镜像或系统工具。Sites 与 Image Search 不纳入。

Guide 只说明当前 TCode 的本地配置、现有 MCP、commands、skills、hooks 和 Hub 市场，不恢复官方账号或云服务。上游源码归属仍记 ZCode，用户路径、命令、环境变量和市场身份适配为 TCode。

Android 保留完整项目创建、构建、安装、启动、观察与 UI 自动化源码。默认仅使用现有 Android SDK、JDK、AVD 和 Gradle；Gradle 强制 --offline，直接选择本地已安装 Gradle 或与 wrapper 声明版本匹配的已解压缓存，不调用会下载发行版的 wrapper bootstrap。缺依赖明确返回 preflight/业务错误，不自动 sdkmanager 安装。模拟器仅在用户显式工具调用后启动，不在插件加载阶段启动。

iOS 保留完整官方源码，macOS/Xcode 是必要条件；Windows 工具调用明确报告平台不支持，不伪造可用模拟器。Xcode 构建及设置查询禁自动 Swift 包解析，缺本地包时失败；本轮 Windows 只验证平台失败与协议，不声称 macOS 实跑。

旧会话恢复沿当前 TCode v2 session/task-index 与 CLI 数据库实际格式，脚本默认只扫描；明确选择历史会话后先 dry-run 再显式 apply，旧快照与既有新会话不得无依据覆盖。命令写入前用 SQLite VACUUM INTO 创建含已提交 WAL 内容的一致备份；重复恢复只接受本脚本已恢复且没有新增普通消息的会话，已有普通会话拒绝覆盖。两个独立数据库各自事务，跨库提交并非原子；保留各自完整备份与明确失败，不声称有跨库事务。来源品牌、路径适配和生产脚本哈希分别记录。

验收包括完整源码/技能/命令/许可证播种、缓存缺项恢复、默认关闭项不启动进程、真实 MCP 握手与缺依赖错误；Android Gradle 已缓存/缺失版本边界、iOS Windows 平台失败；旧会话隔离样本 dry-run/apply/重复执行与原数据保留。所有新测试留任务 QA，正式构建不依赖 QA 资源。

Visualize 0.1.2 使用同一固定离线 CSS 与对应技能契约，恢复宿主字号、圆角层级、按钮与表单档位。CSS 不新增外部资源请求；第三方库和许可证保持已有固定原字节与离线映射，不能恢复上游新增的互联网 CSP 域。技能只允许随包且由宿主精确映射的库 URL，不引导使用未捆绑字体或联网回退；inline 与独立导出共用固定 CSS，runtime-manifest 同步真实来源和哈希。实际显示由最终桌面验收确认。

Design 0.8.0 为纯内容型内置插件（`defaultEnabled: false`，按需在插件设置启用），按交付物拆分 page / deck / app / motion 参考与目录，沿用 `OFFICIAL_DESIGN_REQUIRED_SEED_PATHS` 21 项必选 seed 文件与 `hooks/design-rules`（POSIX sh，兼容 `CLAUDE_PLUGIN_ROOT`/`TCODE_PLUGIN_ROOT`）。本版本不包含生图能力：入口、规则与目录登记的设计资源不引导云端生图、外部图片或图标 CDN；页面审计脚本只接受本地文件与回环地址并阻断页面发出的其他网络请求。交付给用户的 HTML 设计稿、可交互原型或演示稿使用系统回退字体与 `<html data-tcode-design>` 标记（`@tcode/design-runtime` 兼容 `data-tcode-design` / `data-zcode-design`），不发送联网请求；随包 `design-resources/` 中的第三方设计系统与开源骨架示例按 `third-party/copied-components.json` 保留原始来源与许可文本。
