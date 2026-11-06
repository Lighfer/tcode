# 四种办公插件与共享查看运行时

## 能力与状态所有者

Documents、PDF、Presentations、Spreadsheets 分别提供对应格式的创建、编辑、检查技能与查看面板。每个插件单独启用即可使用完整路径，不依赖旧聚合插件启用。四包沿用 ZCode `a9fe401eede6e6e5e01be9048679c206fe6f02d9` 的共享查看运行时；格式解析、文件读取、会话状态和缓存归 `office-runtime`，宿主只按现有 Plugin UI 与 MCP 协议承载面板。

制作技能只检查本地依赖，不自动安装、下载或访问外部字体。PDF 原文字符必须保真，日文假名、重复记号、补充平面字符等不能自动翻译、替换或删除；选择覆盖原文的本地字体，缺字则明确报告，不能用改写原文掩盖字体问题。

每个插件以 workspace 隔离 MCP 进程，进程内部以 `root_session_id`（缺省 `session_id`）隔离查看状态；缓存可跨同一进程的会话复用，缓存容量为 6、会话容量为 32、每个会话最多 4 个句柄。会话关闭后释放句柄，过期资源不可读取另一个会话的状态。文件访问受工作区与显式导入规则约束，资源地址不得绕过路径、长度或类型校验。

```mermaid
sequenceDiagram
  participant A as Agent 会话
  participant H as MCP 宿主
  participant O as Office 运行时
  participant P as Plugin UI 面板
  A->>H: 携带会话身份的文档操作
  H->>O: 路由到工作区插件进程
  O->>O: 查找会话句柄并复用受限解析缓存
  O-->>H: 文档信息与会话内资源
  H-->>P: 既有 Plugin UI 协议
  P->>H: 阅读、定位、截图与选区引用
  H->>O: 保留同一会话身份
```

## 旧聚合插件升级契约

旧 `document-skills` 仅保留入口、命令、离线环境检查和许可证/来源记录，不再重复注入四份生产技能。新包启停状态沿现有 enabled/suppressed/override 派生，不另存第二份状态：四包已有显式值优先；未配置项继承旧聚合项的开关及抑制状态；全新安装四项默认启用。旧限定名只对可信官方 `document-skills` 来源中的四个精确名称做兼容，用户技能和社区同名插件不受影响。旧路径禁用规则迁移至对应新路径，新路径的显式值优先；配置损坏时不覆盖原文件。

## 离线与打包

四包生产脚本继承本地既有离线补丁：不自动安装 Python、Node、浏览器、字体或联网模型；视觉检查复用用户当前配置模型；PDF 禁止 HTTP、WebSocket 与 service worker 外联，Tectonic 只用缓存资源；LibreOffice 使用隔离配置与有界子进程。缺少生产依赖时返回实际缺项和离线准备方法。

查看运行时从正式锁文件依赖构建，各包只打入其格式相关代码、字体、worker、WASM、许可证和清单。随包 Node 使用固定离线运行时；MCP 与前端不读取仓库外的开发依赖。保留现有 `zcode/csp`、`zcode/surface` 协议键以兼容宿主，不引入互联网白名单。构建输入与生产 seed 分别校验，禁止缺少 `dist/server.mjs` 或面板资源时发布空插件。

## XLSX 绘图命名空间兼容

ExcelJS 4.4.0按词法前缀识别DrawingML节点，默认命名空间或其它等价前缀可能使有效的带图表工作簿被误判为损坏。适配只属于XLSX解析adapter：复用现有openPackage的ZIP展开尺寸门禁后，按命名空间URI将drawing XML中属于spreadsheetDrawing的元素QName规范为xdr，供ExcelJS加载内存副本。不新增依赖、不修改ExcelJS、不忽略drawing或吞其它解析异常。

没有需要改写的绘图时复用原输入。需要改写时保留全部元素、属性、文本实体、图表/图片及关系和其它ZIP成员；命名空间冲突或非法XML必须返回可识别错误。原始导入文件、DocumentOwner缓存的原字节/内容hash、fileHandle和load_document分块载荷始终不变，内存副本不能成为用户下载或Viewer的输入。

验收必须保留同原SHA的真实Windows失败→修后读取：覆盖已有xdr输入原样路径、Openpyxl默认xmlns与不同前缀、嵌套命名空间和文本/属性实体保真、图表/图片关系与其它成员不变、坏XML/损坏ZIP/展开超限仍失败。QA派生文件能读不等于原文件在产品通过；最终以当前解析源的独立构建服务运行于实际Windows Node并读取同一原文件，随后候选3Viewer另验。

## 用户文件导入的取消

文件输入组件只拥有当前这一次用户导入的 AbortController。选择新文件先中止旧导入；从 begin/write/finish 到 await onOpen、open_document、load_document 和文件资源读取均传同一 signal。宿主只提供 `tcode/visibility=false`，不能声称区分隐藏与关闭：该事实、pagehide 和卸载都中止尚未完成的用户导入，但不销毁保活页面、不清已有文档/recent，也不取消其他面板或模型后台操作。旧宿主无该字段时沿 document.visibilityState 兼容。

中止请求经官方 App SDK 到现有 controller，按原 scope、instance 和 callId 取消；Agent 的 PermissionResolved 才移除权限卡，UI 不直接清镜像。新导入和旧响应以原 loadSeq 与本次 signal 拒绝迟到状态更新。导入后的打开必须被等待，不能把 open/load 尾段留成 void 请求。report_view 由原文档/位置 effect 拥有自己的可见性 signal，隐藏或卸载取消报告，不删除已打开文档。

取消不作为导入错误展示，真实当前操作失败仍显示原错误。用户中止后不为清理另发可能触发审批的 cancel_file_import；已分配的未完成文件仍由现有服务端十分钟 idle sweep 和每会话四槽上限管理，不承诺立即删除。未中止的真实导入错误保留原清理请求并使用同一 signal，清理失败不得覆盖原错误。

```mermaid
sequenceDiagram
  participant U as 文件输入/当前导入
  participant P as PagePlane
  participant A as Office App SDK
  participant H as 原Controller/Bridge
  participant R as Agent权限Owner
  U->>A: import/open/load(signal)
  A->>H: 原scope和callId
  H->>R: 等待实际权限
  P-->>U: visibility=false
  U->>A: abort同一次signal
  A->>H: cancelled通知
  H->>R: 取消原callId
  R-->>H: PermissionResolved
  H-->>U: 原权限投影终态
```

验收覆盖实际Page/visibility/controller/SDK端口的 begin_file_import 等待批准后关闭、导入替换与迟到回包、已完成导入的文档保留、open/load/resource等待中取消、report_view隐藏取消与可见重开、真实错误不吞。受控端口验证与最终Windows候选的真实关闭后权限卡消失分别记录。

## 验收

任务测试位于 `.agent-runtime/upstream-sync-3.17.2/qa/plugins`。覆盖新装、旧聚合开/关/抑制、四包显式启停、旧/新路径 override、可信旧限定名与社区同名隔离、坏配置不覆盖；四包各自独立生成/编辑/读取真实文件、面板打开/查找/定位/选区/截图及会话隔离与缓存复用。以最终 Windows x64 包执行真实安装与旧包升级验证，源码检查和开发态测试不能代替产物验收。
