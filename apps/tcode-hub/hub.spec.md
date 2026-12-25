# TCode Hub 行为规格

逐模型思考档位、请求参数、容量与能力的配置及新旧客户端协商见[模型参数配置](model-parameters.spec.md)。

本轮模型图片能力与旧版本升级补充规则分别见[模型图片数量限制](../../packages/provider/model-image-limits.spec.md)和[旧桌面升级兼容](legacy-upgrade.spec.md)。0.0.6控制协议无新增字段，图片能力由显式请求头协商；更新源保持原静态路径。

TCode Hub 是部署在内网的单进程服务，向 TCode 客户端提供原本由官方云端承担的能力。
客户端只需把服务端点指向 Hub，官方账号、套餐、额度、闲时任务等商业能力不在范围内。

## 内网使用统计与终端展示

- 内网 Hub 使用统计是明确授权的产品能力；外部 ARMS、OTLP、数仓与崩溃遥测仍固定关闭。
- 本地 `model_usage` 拥有模型请求事实；上报游标仅是该事实的投递状态，不保存第二份会话或任务事实。递增 revision 随事实持久化，已确认版本按 Hub 端点独立保存；确认必须匹配发出时的 revision，不能确认期间产生的新版本。切换 Hub 不复用旧端点的已确认状态。
- 上报只包含去重所需的记录标识、供应商、模型、结果、时间、次数、Token 与耗时。不包含提示词、消息、文件、路径、错误正文、密钥、请求体或模型响应。不额外散列或脱敏内网统计字段。
- 客户端复用安装级终端身份与凭据，仅向当前配置的 Hub POST `/api/v1/client/usage`。每批至多 100 条，整包至多 128 KiB；非法字段或凭据错误不得部分写入。首次接入补传本地仍保留的用量，后续后台重试，失败不阻塞会话。重复与乱序批次以 `(terminalId, eventId, revision)` 幂等接纳，不累加重复计数。
- 统计由 Hub SQLite 唯一持久化；新增迁移只追加，不改写历史迁移。Hub 重启保留统计。客户端本地仍按已有 30 天策略保留详细记录。
  统计查询读取按北京自然日汇总的 `usage_daily`，明细表 `client_usage` 只负责去重与更新时扣减旧值，
  可按 `HUB_USAGE_RETENTION_DAYS` 定期清理明细而不影响统计；规则见「性能与资源预算」的「用量汇总与明细保留」。
- 安装级内网使用上报自动启用，不增加显式配置。网络端点只复用当前内网 Hub；外部遥测总开关仍不可开启。旧 Hub 返回 404 时保留本地未确认记录，按后台间隔重试，不影响使用。
- 管理员 GET `/admin/api/usage` 查看统计，受既有管理认证保护。支持日期、终端、模型、供应商、平台和版本筛选；按日、终端、模型、供应商、平台、版本分组；可按请求数、Token、耗时和失败率排序，支持分页。时间以北京时间自然日展示；缺失 Token 不推测，成功/失败/取消分别计数；平均耗时以请求数量为分母，首 Token 耗时只对有值的记录取平均。响应中的 `total` 是分组总数；`models`（供应商与模型的组合）与 `versions` 是库内曾出现过的全部取值，不受日期与筛选限制，供筛选下拉使用。查询的实现约束与耗时预算见「性能与资源预算」。
- GET `/admin/api/ip-users` 仅供已认证管理页调用；每次实际请求 `https://192.168.9.3/api/public/users/current-ips`，不保存、不持久化、不复用映射，不接受客户端传入目标 URL，不跟随重定向。按项目所有者明确授权，仅该固定内网接口的独立 HTTPS 请求允许不验证私有证书，不修改全局 TLS 设置。设置超时和响应大小上限。失败返回不可用状态与空映射，终端/统计/消息页仍展示 IP；没有姓名就不渲染姓名标签。管理页的会话分享列表在发布者旁显示人名标签，用的是分享创建时记录的发布者 IP（见「会话分享」的「发布者来源」），同样遵守这里的规则。
- 姓名只解释当前 IP 的归属，不将当前人名追溯为历史使用人。刷新、切页和重新进入后重新获取，旧请求不能覆盖新刷新结果；搜索可匹配当前姓名。
- Windows `10.0.<build>` 且 build >= 22000 显示 Windows 11；较低的 10.0 显示 Windows 10。保留构建号，不按包含 `10` 的字符串一概标 Windows 10；macOS/Linux/Web 保持对应平台名。

```mermaid
sequenceDiagram
  participant Agent as Agent 本地用量数据库
  participant Sender as 后台上报适配器
  participant Hub as Hub 用量存储
  participant Admin as 管理台
  participant Names as 内网人员接口
  Agent->>Agent: 写入请求事实并递增 revision
  Sender->>Agent: 读取尚未确认的版本
  Sender->>Hub: 终端凭据与有界批次
  Hub->>Hub: 校验整包后事务接纳更高版本
  Hub-->>Sender: 成功确认
  Sender->>Agent: 仅确认仍匹配的 revision
  Admin->>Hub: 认证查询统计与当前终端
  Admin->>Hub: 刷新当前 IP 姓名
  Hub->>Names: 无缓存查询
  Names-->>Admin: 经 Hub 返回当前标签，失败不影响统计
```

管理登录使用随机会话标识，数据库只保存摘要及签发时的管理令牌摘要，不设置服务端过期时间，不因正常 Hub 重启失效。浏览器使用长期持久 Cookie，并在认证请求中续写浏览器有效期；主动退出、清空浏览器数据或管理令牌变更使会话失效。会话数量不因新登录被自动淘汰；保持既有错误延迟、限流、HttpOnly、SameSite、HTTPS Secure 与 CSRF 校验。首次从旧版纯内存会话升级时需要重新登录一次，之后的持久会话可跨重启保留。

## 运行形态

- 单进程 HTTP 服务（Hono + `@hono/node-server`），数据库为 `node:sqlite`（WAL），运行时要求 Node 24。
- 发行物是 `dist/hub.mjs` 单文件 bundle，依赖全部内联，镜像内不需要 `node_modules`。
- `bundle` 同时生成 `dist/web/`（分享落地页）与 `dist/admin/`（管理页）；三项位于同一发行目录，
  `dist/admin/index.html` 引用 `dist/admin/assets/` 下带哈希的脚本与样式。
- 管理操作有两个入口：容器内 CLI（`node hub.mjs <命令>`），以及默认关闭的网页管理台
  （设置 `HUB_ADMIN_TOKEN` 后启用，见「管理界面与管理接口」）。二者共用同一套存储与校验逻辑。
- 客户端可访问的接口（配置、场景、模型配置、更新源、插件市场、分享）全部免登录（内网信任模型）；
  只有 `/admin` 与 `/admin/api/*` 需要管理令牌。
- 正式客户端默认 Hub 为 `http://192.168.9.164:51234`，自动更新源与它同源；客户端端点可经既有环境变量覆盖。
  本轮人工验收脚本显式指定 `http://127.0.0.1:9559`，该回环地址不写入正式包默认配置。

### 环境变量

| 变量                              | 默认值                     | 说明                                                                                        |
| --------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------- |
| `HUB_HOST`                        | `0.0.0.0`                  | 监听地址                                                                                    |
| `HUB_PORT`                        | `51234`                    | 监听端口                                                                                    |
| `HUB_DATA_DIR`                    | `./data`（镜像内 `/data`） | 唯一数据根目录                                                                              |
| `HUB_PUBLIC_URL`                  | 空                         | 对外地址（反向代理/域名场景）；为空时按请求 Host 与 `X-Forwarded-Proto` 推导                |
| `HUB_WEB_DIR`                     | `<hub.mjs 所在目录>/web`   | 分享落地页构建产物目录                                                                      |
| `HUB_SHARE_TTL_DAYS`              | `30`                       | 默认分享有效期（天）；`min_ttl_ms = min(1 小时, 默认值)`、`max_ttl_ms = max(默认值, 30 天)` |
| `HUB_SHARE_MAX_ROWS`              | `20000`                    | 单次分享最大 rows 数                                                                        |
| `HUB_SHARE_MAX_PAYLOAD_MB`        | `32`                       | rows 载荷上限                                                                               |
| `HUB_SHARE_MAX_ARTIFACTS`         | `50`                       | 单次分享最大附件数                                                                          |
| `HUB_SHARE_MAX_ARTIFACT_MB`       | `32`                       | 单个附件上限                                                                                |
| `HUB_SHARE_MAX_TOTAL_ARTIFACT_MB` | `128`                      | 附件总大小上限                                                                              |
| `HUB_ADMIN_TOKEN`                 | 空                         | 管理令牌；为空时关闭网页管理台与管理接口，设置后至少 16 个字符                              |
| `HUB_ADMIN_WEB_DIR`               | `<hub.mjs 所在目录>/admin` | 管理页构建产物目录                                                                          |
| `HUB_ADMIN_MAX_UPLOAD_MB`         | `2048`                     | 管理界面单次上传（更新源文件、插件包）的大小上限                                            |
| `HUB_CLIENT_RATE_PER_SECOND`      | `100`                      | 每个来源 IP 对控制同步与用量上报的持续速率上限（次/秒），`0` 关闭限速                       |
| `HUB_CLIENT_RATE_BURST`           | `300`                      | 上述限速的瞬时突发容量（令牌桶容量）                                                        |
| `HUB_MAX_TERMINALS`               | `10000`                    | 终端登记总数上限，`0` 不限制                                                                |
| `HUB_USAGE_RETENTION_DAYS`        | `0`                        | 用量明细保留天数，`0` 不清理；清理只删明细，统计不受影响，不可恢复                          |
| `HUB_DEBUG`                       | 空                         | 设为 `1` 时命令行失败在原因之后附带调用堆栈；默认只输出一行原因                             |

非法取值（非正数、非法 URL、过短的管理令牌）在启动时直接报错，不回退默认值。`HUB_CLIENT_RATE_PER_SECOND` 与
`HUB_MAX_TERMINALS` 须为非负整数（`0` 分别表示不限速、不限制），`HUB_CLIENT_RATE_BURST` 须为正整数；
`HUB_USAGE_RETENTION_DAYS` 须为 `0` 或不小于 31 的整数（客户端本地保留 30 天，明细保留期不得短于客户端可能重传的范围）。

### 数据目录布局

```
<HUB_DATA_DIR>/
  hub.sqlite     配置、场景模板、模型配置、插件索引、分享元数据
  static/        静态根目录：更新源、远程运行时资产
  plugins/       插件 zip 包
  shares/        分享附件文件
  uploads/       管理界面上传的暂存文件（不对外提供；启动时清空，校验通过后原子移入目标位置）
```

## 通用约定

- 成功信封：`{ "code": 0, "success": true, "msg": "ok", "data": ... }`；
  场景接口沿用官方形状 `{ "code": 0, "msg": "ok", "data": [...] }`。
- 错误信封：`{ "code": <数字>, "success": false, "msg": "<中文说明>" }`。
  未预期错误返回 HTTP 500 与 `code: 500`。
- 访问日志只记录方法、路径、状态码与耗时，不记录查询串（避免带签名的下载地址进入日志）。
  终端按固定间隔发起的高频成功请求不逐条记录，改为运行状态行，见「性能与资源预算」。

## HTTP 接口

### `GET /healthz`

返回 `{ "status": "ok", "service": "tcode-hub" }`。

### `GET /api/v1/client/configs`

查询参数 `app_version`、`platform` 被接受但不参与决策。响应 `data.configs`：

- `desktopContextPrompt`：默认 `{ "enabled": true, "config_version": "hub" }`。
- 管理员经 `config set` 写入的合法共享配置键，覆盖同名默认值；个人配置命名空间不发布。
- 不下发 `rendererActionTrace`（客户端据此视为未启用）。

### 客户端配置范围

个人应用、显示与通知、Agent 运行参数和个人资源不在 Hub 统一管理范围。范围、历史数据兼容及验收见 [client-configuration-scope.spec.md](client-configuration-scope.spec.md)。撤回个人政策 API、字段 PATCH 与增强模型引用关联，原配置和控制接口保持。四类个人命名空间及子键禁止新增或修改，历史值保留但不发布；整批导入先完成安全 JSON 校验，失败不部分保存。

### `GET /api/v1/client/scenes`

返回 `scenes import` 导入的场景模板数组，按 `namespace`、`scene` 排序；未导入时为空数组。

### `GET /api/v1/client/provider-presets`

兼容前一版本客户端，返回管理员登记的模型配置，见「模型配置」。本版持续同步使用「持续控制、终端管理与消息推送」中的控制接口。
响应 `data.presets` 为数组，按创建先后排序，未登记时为空数组；
每项含 `id`、`name`、`apiType`、`baseUrl`、`apiKey`（未设置时为 `null`）、`modelIds`、`defaultModelId`。
`Cache-Control: no-store`：响应含 Key 明文，不允许被中间缓存保存。

### 静态文件（`static/` 根目录）

- 仅支持 `GET`/`HEAD`；不存在的文件返回真实 404，不回退成页面；不列目录。
- 路径解析同时校验字面路径与符号链接解析后的真实路径，越出根目录一律拒绝；非法百分号编码返回 400。
- 不实现 `Range`，也不声明 `Accept-Ranges`：electron-updater 的差分下载会明确失败并退回整包下载。
- `Cache-Control: no-cache`，`Content-Length` 精确；`.yml/.yaml` 返回 `text/yaml`。
- 更新源约定：`latest.yml`、安装包、`.blockmap` 直接放在 `static/` 根；
  远程运行时资产放在 `static/zcode/electron/releases/<版本>/`。

### 分享落地页与前端资源

- `GET /share/:code`、`GET /cn/share/:code` 返回 `HUB_WEB_DIR/index.html`，由前端解析分享码。
- `/assets/*` 等前端资源从 `HUB_WEB_DIR` 提供，`/assets/` 下带哈希资源 `immutable` 长期缓存，入口页 `no-cache`。
- `HUB_WEB_DIR` 不存在时落地页路由返回 404。
- 落地页构建产物来自 `packages/web`：`pnpm --dir apps/tcode-hub bundle` 依次生成 `dist/hub.mjs`、`dist/web`
  与管理页 `dist/admin`（`build:web` 以 `TCODE_ENV=production` 构建并排除 sourcemap；入口页或样式表引用外部主机资源时
  构建失败，保证在无互联网的内网中可完整加载）。页面加载只访问同源资源，预览数据来自
  `GET /api/v1/shares/<分享码>/preview`。
- 页面以 `tcode://share/import?code=<分享码>` 引导用户回到桌面端继续会话。浏览器内不提供账号登录：
  匿名访问私有分享时提示「请在桌面端打开此分享，或使用公开链接」。

### 插件市场

video2code 与界面编辑器的完整内网分发、固定来源及验收要求见 [offline-plugins.spec.md](offline-plugins.spec.md)。

Computer Use 以管理员发布的完整 zip 分发，沿用本节的发布、清单、下载和 SHA-256 校验接口，不增加专用运行服务。插件包含 Windows x64 SDK、运行时、helper、原生模块、技能、文档及必需依赖；安装后由用户显式启用。已发布 0.6.5（最低客户端 0.0.11、Electron 41.0.3）保持原字节；0.6.6 与 0.6.7 使用 ZCode 3.17.2 原始组件（最低客户端 0.0.18、Electron 44.7.0）；0.6.8 使用相同的 ZCode 3.17.2 安装器与原生模块字节，最低客户端 0.0.23、Electron 44.7.0，配合 TCode 0.0.23 的共享宿主 0.7.2 投影。同版本不同字节拒绝发布，来源组件与分发版本分别记录；已发布版本的修复一律发新版本，不重建覆盖。

Hub 只为 Computer Use 已登记的版本（0.6.5 兼容基线与 0.6.6、0.6.7、0.6.8 等现代版本）保留兼容记录和真实 ZIP，不扩展其它插件的版本历史；现代版本白名单、最低客户端版本与 Electron 门槛由 `computerUseCompatibility.ts` 的单张发布表统一持有，发布校验和市场选包都读取同一张表，新增一个版本需要连同其清单字段一起核验后再加入。发布从受校验 ZIP 内 `computer-use-runtime.json` 读取兼容字段，并验证声明文件哈希；0.6.5 还必须匹配固定原包 SHA-256，现代版本还必须匹配 ZCode 3.17.2 安装器哈希与未修改的原生模块哈希。发布任一现代版本前必须已有已验证的 0.6.5，旧数据库只有当前 0.6.5 时先校验其真实 ZIP 再登记，缺失或异常直接拒绝新发布，不删除旧记录或旧包。

发布被拒绝时既有登记与包文件保持不变，管理接口按拒绝原因的性质区分状态码：请求与已登记状态冲突——登记 0.6.5 之前发布现代版本、同版本不同字节、0.6.5 不是固定原字节（上传的包或已登记的旧包）——是调用方调整上传顺序或内容即可消除的预期失败，`POST /admin/api/plugins` 返回 409 并在 `msg` 中给出原因；旧 0.6.5 登记与其真实 ZIP 的哈希、版本或兼容记录不符、旧兼容包文件损坏是 Hub 自身的数据故障，管理接口返回通用 500，原因写入日志，不误报为请求冲突。`plugin add` 对两类拒绝都直接显示原因并以退出码 1 结束。

新客户端仅向内网 Hub 市场发送 `X-TCode-Plugin-Runtime` JSON 头：`appVersion` 来自已有 `TCODE_APP_VERSION`，`electronVersion` 来自 Main 实际进程经受控 `TCODE_HOST_ELECTRON_VERSION` 启动环境传给 Host/Agent 的事实，另含实际 `platform`、`arch`。独立 Node 不猜宿主，远端无此事实。这不是鉴权。缺失或畸形头选择 0.6.5；明确非 Windows x64 的有效请求不列出 Computer Use。Windows x64、Electron 精确为 44.7.0 时，按客户端 `appVersion` 从高到低选择已登记且门槛满足的现代版本：`appVersion >= 0.0.23` 可选中 0.6.8，若 0.6.8 未登记则继续选择已登记的 0.6.7 或 0.6.6；`0.0.18 <= appVersion < 0.0.23` 不选择 0.6.8，只选择已登记的 0.6.7 或 0.6.6；没有满足门槛的已登记现代版本时回退原字节 0.6.5。客户端低于 0.0.18 或 Electron 不是 44.7.0 选择旧包。不得依赖旧客户端不认识的最低版本字段阻止其更新。清单响应带 `Vary: X-TCode-Plugin-Runtime`，禁止中间缓存跨能力复用。

兼容选择先识别 Node 的平台与架构字段，再按可解析的宿主版本事实匹配发布表。远端或独立 CLI 清除宿主 Electron 环境后仍发送实际平台与架构：可识别的非 Windows x64 不列出 Computer Use；Windows x64 缺少 Electron 事实仍选择 0.6.5。无法识别平台或架构的缺失、畸形头按旧端处理，不从缺少 Electron 信息推断为 Windows。

Hub 托管管理员发布的插件包，客户端把它当作默认登记的第二个市场（id 固定为 `tcode-hub`），
用户无需手工添加市场源即可在插件商店的「公开」分段看到并安装这些插件。

- `GET /marketplace/marketplace.json`：Claude 兼容的市场清单，`name` 固定为 `tcode-hub`，
  `Cache-Control: no-cache`。每个插件条目由发布时读取的插件清单生成：
  `name`、`version`、`description`、`author`、`homepage`、`tags`（来自 `keywords`）、`category`，
  以及 `source`：`{ "source": "url", "type": "zip", "url": "<对外地址>/marketplace/plugins/<名称>/<sha256>.zip", "sha256": "<64 位十六进制>" }`；
  发布时指定了压缩包内子目录则追加 `path`。清单不含 `icon`（内网站点为 http，客户端只加载 https 图标），
  商店使用默认图标。
- `GET|HEAD /marketplace/plugins/<名称>/<sha256>.zip`：提供数据库中登记的当前版本；Computer Use 额外允许已登记的兼容版本；
  文件内容按 sha256 寻址，因此 `Cache-Control: public, max-age=31536000, immutable`。
  名称或哈希格式非法返回 400，未登记返回 404。
- 客户端下载 zip 后按清单中的 `sha256` 校验；Hub 侧发布时计算该值，客户端拒绝任何不匹配的包。
- 客户端打开商店时按需刷新清单（缓存超过 1 分钟才请求）。同名插件被替换或下架后，旧包地址立即失效，
  仍持有旧清单的客户端在下一次刷新前安装会得到 404，刷新后恢复；除 Computer Use 必要兼容版本外，不保留其它插件历史版本。
- 为让客户端接受内网 http 下载地址，客户端的 zip 来源校验在「HTTPS 或回环地址」之外，
  额外允许与客户端服务端点同源的 http 地址（端点即 Hub 自身）；其它 http 地址仍被拒绝，
  以避免第三方市场借插件下载探测内网。

发布校验（`plugin add`，与客户端安装时的解压规则一致，避免发布出客户端装不上的包）：

- 压缩包条目数不超过 20000，解压后总量不超过 500 MB，单文件不超过 50 MB；
- 拒绝加密条目、符号链接、绝对路径、盘符与 `..` 越界；压缩条目名中的反斜杠与客户端一致，按 `/` 处理；
  `--path` 参数本身不允许含反斜杠；
- 插件根目录按客户端同样的规则确定：显式 `--path` 优先；否则压缩包根含插件清单则取根，
  否则要求只有唯一顶层目录（GitHub 下载的仓库压缩包即此形态）并取该目录；
- 插件清单依次查找 `.tcode-plugin/plugin.json`、`.claude-plugin/plugin.json`、`.codex-plugin/plugin.json`，
  必须是 JSON 对象且 `name` 匹配 `^[a-z0-9][a-z0-9._-]{0,127}$`，`version` 缺省为 `0.0.0`；
- 插件名以清单中的 `name` 为准，同名再次发布即替换为新包并删除旧包文件；Computer Use 已登记的兼容包例外保留，下架时一并删除。

### 模型配置

管理员登记模型服务（接口地址、协议、模型、可选 Key），客户端不论是否已有个人供应商均持续接收并同步。
Hub 保存后的新增、修改、删除应在 30 秒内进入所有在线客户端的受管配置源；个人配置不被覆盖。
受管供应商与模型在客户端只能查看、选择、使用和测试连通性，仅能单独配置个人访问密钥，不能编辑其他字段、删除、禁用、排序或被 Personal 供应商覆盖。
模型设置页对受管供应商的密钥状态分三种如实显示：已设置个人密钥、使用 Hub 提供的访问密钥、Hub 没有配置密钥（客户端请求带固定占位值 `tcode-hub-no-key`，不代表凭据）。
模型配置是 Hub 持续维护并强制同步的可用模型。旧 `provider-presets` 路径保持兼容，管理界面统一称「模型配置」。
客户端缓存最后有效快照；Hub 失联不删除缓存、不回滚已同步模型、不阻塞正常使用，不产生 Hub 故障告警。
只能通过网页管理台维护（需设置 `HUB_ADMIN_TOKEN`），没有对应的 CLI 命令。

字段与校验（管理接口写入时逐项校验，不合法一律 400 且不入库；客户端接口只输出已通过校验的数据）：

| 字段             | 规则                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `id`             | Hub 生成的 UUID，创建后不变                                                                               |
| `name`           | 供应商名称，去除首尾空白后 1–64 个字符，不含控制字符；不区分英文字母大小写唯一，重复返回 409              |
| `apiType`        | `openai-chat-completions`、`openai-responses`、`anthropic-messages` 之一，与客户端供应商协议枚举一致      |
| `baseUrl`        | `http` 或 `https` 绝对地址，不含用户名密码与片段（`#`），去掉首尾空白与末尾 `/`；不自动补 `/v1`，前缀写全 |
| `modelIds`       | 1–50 个模型 ID，每个去除首尾空白后 1–200 个字符且不含控制字符，不重复                                     |
| `defaultModelId` | 必须出现在 `modelIds` 中；省略时取第一个                                                                  |
| `apiKey`         | 可选，1–512 个字符，不含空白与控制字符（会进入请求头）；未设置时客户端接口下发 `null`                     |

- 排序：按创建先后；受管模型的默认选择由既有 Provider Registry 的 Model Selection View 决定。
  客户端只消费已进入 Registry 的配置，不复制到个人层，也不主动探测或回滚受管配置；用户正在手动配置供应商时不打断表单。
- 数据库结构版本 4 新增 `provider_presets` 表，`name` 上有不区分英文字母大小写的唯一索引。
- **API Key 明文下发的风险**：客户端接口免登录，知道 Hub 地址的任何内网主机都能读到下发的 Key，Key 也以明文存放在
  SQLite 中，备份 `data/` 即带走 Key。因此只应填写允许内网全体使用者共用的 Key（建议专用、限额、可随时吊销），
  不要填写个人或高权限 Key；模型服务无需鉴权时留空即可。管理接口与管理页不回显 Key：列表只返回 `hasApiKey` 与
  `apiKeyHint`（Key 不少于 12 个字符时为 `••••` 加末 4 位，否则只有 `••••`）；编辑时 `apiKey` 缺省表示保持原值。
  管理页在 Key 输入处给出同样的警告。
- **上游探测**（管理页「测试连接并获取模型列表」）：`POST /admin/api/provider-presets/probe`，请求体
  `{ apiType, baseUrl, apiKey?, presetId? }`。由 Hub 服务端向表单里的接口地址发**一次** `GET` 模型列表请求，
  只在管理员点击时发出，没有定时与自动探测，也不发模型推理请求（不消耗 Token，没有模型「试运行」）。
  - 地址与请求头沿用客户端取模型列表的约定：地址以 `/models` 结尾则原样使用；Anthropic 协议在地址未以 `/v1`
    结尾时补 `/v1/models`；其余补 `/models`。有 Key 时 Anthropic 协议带 `x-api-key` 与 `anthropic-version`，
    其余带 `Authorization: Bearer`；无 Key 不带鉴权头。
  - 不跟随重定向（收到 3xx 按失败返回，避免把 Key 带到未登记的地址）、不配置代理、不读取任何终端数据；
    超时 15 秒，响应体最多读取 2 MiB，超出按失败处理。
  - 响应正文不原样返回，只提取模型 ID、上下文长度（`context_length`、`context_window`、`max_model_len`）与
    最大输出（`max_output_tokens`、`max_completion_tokens`），最多 1000 项（超出时 `truncated: true`）。
  - `apiKey` 缺省且给出 `presetId` 时使用该配置已保存的 Key，但只在提交的地址（规范化后）与已保存地址相同时；
    地址不同返回 400，防止借已保存的 Key 探测其他地址。Key 不写入日志与响应。
  - 成功信封的 `data` 为 `{ ok, status, latencyMs, url, kind, message, models, truncated }`，`kind` 取
    `ok`、`auth`、`not-found`、`redirect`、`http-error`、`timeout`、`network`、`tls`、`invalid-response` 之一；
    探测失败仍是 HTTP 200（结果就是失败原因），输入非法 400，`presetId` 不存在 404。
  - 结果反映 Hub 所在网络，不代表终端网络可达。这是 Hub 向管理员显式填写并点击测试的模型服务地址发出的请求，
    属于允许的运行时访问范围，不访问任何其他地址；测试只对回环地址上的模拟上游进行。
- **请求归属头**：客户端向 Hub 受管模型服务（供应商 ID 以 `hub:` 开头）发送模型请求时，附带 `X-TCode-Session-Id`
  （会话 ID）与 `X-TCode-Project`（会话所属项目名，经 `encodeURIComponent` 编码，网关用 `decodeURIComponent` 还原；
  会话没有项目时不带该头），供模型网关识别请求属于哪个会话和项目。个人配置与内置目录的供应商不带。Hub 自身不是这些请求的
  接收方，不读取也不记录这两个头；规则与验收见 `packages/provider/model-request-identity.spec.md`。
- 客户端读取既有 Host 的本地 View，不等待 Hub 网络请求；无缓存、空快照或 Hub 故障时静默显示“没有可用模型”的提示，
  由用户手动配置供应商。当前版本没有首次启动欢迎页（`WelcomeScreen` 组件没有入口引用）。
  持续同步与最后有效缓存由安装级控制监督器拥有，详见 `packages/provider/hub-managed-models.spec.md` 与
  `packages/ui/src/login/loginHubPresets.spec.md`；旧接口的兼容响应由 `test/providerPresetsClientContract.test.ts` 固定。

### 会话分享

客户端把会话的公开投影（rows）与附件发布到 Hub，得到一个可在浏览器打开的落地页链接，
其他人可预览，或在允许导入时用自己的 TCode 继续该会话。接口前缀 `/api/v1/shares`，
落地页与接口同源（前端用 `window.location.origin` 访问接口，因此不需要 CORS）。

**身份（设备令牌）**

- 客户端首次使用分享时在本机凭据存储中生成 256 位随机令牌，此后所有分享请求携带
  `Authorization: Bearer <令牌>`。Hub 不签发、不校验令牌来源，只把它当作不透明的所有者标识；
  数据库仅保存其 SHA-256 摘要，不保存原文。令牌字符集为 `[A-Za-z0-9._~-]`、长度 32–512，不满足视为未携带。
- 由此「所有者」等价于「持有同一令牌的设备」：`private` 分享只有发布它的设备能预览与导入，
  更换设备或重装丢失令牌后无法再访问自己的私有分享（公开分享不受影响）。
- 桌面端顶栏的「分享」入口不依赖账号登录态（内网版本没有账号体系）：窗口运行在桌面端且存在活动任务即显示，
  发布与导入的身份完全由设备令牌承担。

**发布者来源（连接 IP）**

设备令牌只能区分设备，看不出是谁发布的。为让管理页在分享列表里显示发布者的人名标签，Hub 在创建分享时记录发布请求的连接 IP：

- 创建发布准备（`POST /shares/preparations`）时，把该请求的连接 IP 写入 `shares.publisher_ip`（文本，可空）。
- 取值规则与终端 IP 一致：只取 Node HTTP 连接的对端地址，`::ffff:a.b.c.d` 归一为 IPv4；取不到地址或不是合法 IP 时为空。
  不读取 `X-Forwarded-For`、`X-Real-IP` 等转发头，也不接受请求体里的同名字段：这个值只用于辅助展示，不能由客户端指定。
- 只保存 IP，不保存人名。人名由管理页按当前 IP 经 `/admin/api/ip-users` 对照得到（规则见「内网使用统计与终端展示」），
  所以人名只代表该 IP 现在的使用人，不代表发布当时的人。
- 同一 `client_request_id` 的重放沿用首次记录的 IP；准备过期被丢弃后重新创建的记录，取新请求的 IP；确认阶段不更新。
- IP 随分享记录一起删除（撤销、过期清理），没有单独的保留期。
- 升级前创建的分享没有这个字段，为空，管理页不显示人名标签；不回填。
- 预览、导入、发布与设备自助管理（`/shares/mine*`）响应都不返回该字段；只有管理接口 `GET /admin/api/shares` 返回 `publisherIp`。
- 经反向代理访问时记录的是代理地址，与终端 IP 同一限制（见「客户端写接口的限速与终端总数上限」）。
- 结构迁移追加一条：`ALTER TABLE shares ADD COLUMN publisher_ip TEXT`，不改写历史迁移。

核对记录：

- 隔离的真实客户端（Windows x64 打包产物）经回环连接向本机真实 Hub 发布一次分享：管理接口返回的 `publisherIp` 与数据库里的 `publisher_ip` 都是 `127.0.0.1`，库的 `user_version` 为 14。
- 管理页（构建产物由本机 Hub 托管，人员目录换成进程内的假数据，没有访问内网人员接口）：宽度 1440 像素时没有横向滚动；发布者列标识前缀在上、人名标签在下，一个 IP 对应多人时每人一个标签；历史分享（没有 IP）与有 IP 但没有匹配的分享只显示标识前缀。人员目录有数据时列头只有标题和口径提示；把人员目录换成请求出错后，列头出现「人员标签暂不可用」警告图标，列头仍是单行，表格同样没有横向滚动，名字标签全部消失，标识前缀照常显示。
- 预览、导入与发布响应不含该字段由自动化测试覆盖，真实客户端检查中没有单独验证。没有覆盖：真实内网人员接口、反向代理后的部署、Linux 与 macOS 客户端。

**接口**（错误信封的 `code` 沿用客户端已知业务码，HTTP 状态见下表）

| 接口                                                | 令牌 | 说明                                                                                                                                                     |
| --------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /shares/capabilities`                          | 必需 | 返回 `ttl_ms`、`min_ttl_ms`、`max_ttl_ms`、各项上限、`schema_version: 1`、`content_block_versions`、三种 `access_modes` 与允许的附件类型                 |
| `POST /shares/preparations`                         | 必需 | 以 `client_request_id` 幂等创建发布准备，可选 `ttl_ms` 与 `source_session_id`；同请求重放返回同一准备，已确认则直接返回分享记录（已撤销返回 410 / 3218） |
| `POST /shares/preparations/{id}/artifacts`          | 必需 | `multipart/form-data`（`descriptor` JSON + `file`）上传单个附件                                                                                          |
| `POST /shares/preparations/{id}/confirm`            | 必需 | 提交投影并完成发布，按准备保存的 `ttl_ms`（缺省取默认值）计算有效期，返回 `share_code`、`share_url`、`access_mode`、`expires_at`                         |
| `GET /shares/mine`                                  | 必需 | 按 `owner_id`（Bearer 令牌 SHA-256）分页列出当前设备已确认且未过期的分享（含 `active` 与 `revoked`）                                                     |
| `PATCH /shares/mine/{shareId}`                      | 必需 | 修改本设备分享的 `access_mode` 与/或 `ttl_ms`（从当前时刻重算 `expires_at`）                                                                             |
| `POST /shares/mine/{shareId}/revoke`                | 必需 | 幂等撤销本设备分享（置为 `revoked`，保留数据库记录与磁盘附件以便恢复）                                                                                   |
| `POST /shares/mine/{shareId}/restore`               | 必需 | 幂等恢复本设备已撤销的分享（恢复为 `active`，不改变 `expires_at`）                                                                                       |
| `DELETE /shares/mine/{shareId}`                     | 必需 | 永久删除本设备分享记录及磁盘附件目录，成功返回 `data: null`                                                                                              |
| `GET /shares/{code}/preview`                        | 可选 | 预览：`rows`、附件描述（含限时下载地址）、完整性摘要                                                                                                     |
| `POST /shares/{code}/continuation`                  | 可选 | 导入：与预览同形，另含 `import_grant_id`，附件下载地址与导入授权同寿命                                                                                   |
| `GET /shares/{code}/artifacts/{artifactId}?exp&sig` | 无   | 凭签名下载附件字节                                                                                                                                       |

- `share_url` 形如 `<对外地址>/cn/share/<code>`，分享码为 128 位随机数的 base64url。
- 准备阶段 24 小时内未确认即过期清理；确认后有效期为准备阶段指定的 `ttl_ms`（未指定时为配置默认 `ttl_ms`）。
- 有效期范围（`capabilities`）：`min_ttl_ms = Math.min(3600000, ttl_ms)`，`max_ttl_ms = Math.max(ttl_ms, 30 * 86400000)`；默认配置（30 天）下范围为 1 小时至 30 天，保证满足客户端 `min_ttl_ms <= ttl_ms <= max_ttl_ms` 且包含 1 小时、1 天、7 天、30 天预设及默认 `ttl_ms`。
- 发布顺序与校验：
  - 准备请求：`schema_version` 不高于 1，`artifact_count` 不超过上限；可选 `ttl_ms` 须为正整数且落在 `[min_ttl_ms, max_ttl_ms]` 内（越界返回 400 / 3203）；可选 `source_session_id` 经首尾去白后长度 1–128 字符。`ttl_ms` 与 `source_session_id` 均参与同一 `client_request_id` 的幂等一致性比对，不一致返回 400 / 3204；若对应分享已确认且处于撤销状态，重放返回 410 / 3218。
  - 上传：若对应分享已被撤销，返回 410 / 3218（与制备、确认重放一致）；未确认的准备才允许上传，`descriptor` 的类型/扩展名/MIME 必须落在允许表内，字节数与 SHA-256 必须与描述一致，
    单个附件与总量不超过上限，同一附件 ID 重传视为覆盖；
  - 确认：请求体不含 `ttl_ms` 与 `source_session_id`；必须携带披露确认；已上传附件数必须等于声明数量；
    `payload_sha256`（对整个确认请求体做规范化 JSON 的 SHA-256）、`projection_sha256`、
    `artifact_set_sha256`（按附件 ID 排序后的描述集合）必须与实际内容一致；重复确认返回同一分享记录（若该分享已被撤销，返回 410 / 3218）。
- 设备自助分享管理（`/shares/mine*`）：
  - 所有管理接口均要求有效的设备 Bearer 令牌（缺少或格式非法返回 401 / 3201），所有者仍由令牌 SHA-256（`shares.owner_id`）判定；任何接口都不返回 `publisherIp`。
  - `GET /shares/mine`：查询参数 `limit`（整数 1–100，默认 20）与可选 `cursor`（不透明 base64url 键集游标，非法参数返回 400 / 3203）。仅返回当前设备已确认（`status = 'confirmed'`）且未过期（`expires_at > now`）的分享，含生效中与已撤销记录，按 `(confirmed_at DESC, id DESC)` 排序；响应为 `{ items, next_cursor? }`，无下一页时省略 `next_cursor`。每条返回 `share_id`、`share_code`、`share_url`、`title`、`access_mode`、`status`（`"active"` | `"revoked"`）、`created_at`（确认时间）、`expires_at`、`artifact_url_max_ttl_seconds`，以及可选 `source_session_id`（为空时不返回该键，绝不返回 `null`）。
  - `artifact_url_max_ttl_seconds` 是仍有效的附件下载地址最长剩余可用秒数，由真实签名 TTL 与分享剩余有效期共同计算：没有附件、分享已撤销或已过期时为 `0`；否则为 `ceil(min(预览地址签名 TTL, 导入地址签名 TTL, expires_at - now) / 1000)`，且不小于 `0`。`PATCH`、`revoke`、`restore` 返回的单条 `ConversationShareManagedItem` 使用同一投影与同一时刻。旧 Hub 不返回该字段时客户端省略具体分钟数并回退到通用确认文案。
  - `PATCH /shares/mine/{shareId}`：请求体严格只接受 `{ access_mode?, ttl_ms? }` 且至少含其中一个字段（空对象或未知字段返回 400 / 3203）；`ttl_ms` 须落在 `[min_ttl_ms, max_ttl_ms]` 内（非法返回 400 / 3203），以当前时刻重算 `expires_at = now + ttl_ms`（不改写创建时的 `shares.ttl_ms`，保证 `preparations` 幂等重放不变）。
  - `POST /shares/mine/{shareId}/revoke` 与 `POST /shares/mine/{shareId}/restore`：无请求体；`revoke` 幂等记录 `revoked_at`（保留行与附件）；`restore` 幂等清空 `revoked_at` 且不改变 `expires_at`。两者均返回更新后的 `ConversationShareManagedItem`。
  - `DELETE /shares/mine/{shareId}`：先删除磁盘附件目录再删除数据库记录（外键级联删除 `share_artifacts`），返回 `data: null`。
  - 单条管理接口（`PATCH`、`revoke`、`restore`、`DELETE`）对不存在、未确认或非当前设备所有的 `shareId` 返回 404 / 3211；对当前设备所有但已过期的分享返回 410 / 3212。
  - `source_session_id` 仅在 `/shares/mine*` 返回，绝不进入公开 `preview` 或 `continuation` 响应；永久删除或过期清理时随分享记录一并清除。
- 规范化 JSON：对象键按字典序、无空白、字符串与数字用 `JSON.stringify`，与客户端 `sha256ConversationShareJson` 逐字节一致。
- rows 与附件描述原样存储、原样回显：客户端导入时对服务端回显的原始值复核摘要，任何字段被增删都会导致校验失败。
- 允许的附件类型：`pdf`、`pptx`、`docx`、`xlsx`、`html`（`.html`/`.htm`）、`md`、`text`（`.txt`）、
  `image`（`.png`/`.jpg`/`.jpeg`/`.gif`/`.webp`）；不含 SVG，避免同源脚本执行。

**访问矩阵**

| 分享模式            | 预览                                                           | 导入                       |
| ------------------- | -------------------------------------------------------------- | -------------------------- |
| `private`           | 所有者；无令牌 401（3213），其他令牌 404（3211，不暴露存在性） | 同预览                     |
| `public_readonly`   | 任何人                                                         | 所有者；其他人 403（3214） |
| `public_importable` | 任何人                                                         | 任何人                     |

已过期的分享返回 410（3212），已被发布者软撤销但未过期的分享在预览、导入与下载附件时返回 410（3218）（`private` 分享对非所有者仍按上表先拒绝，不暴露过期或撤销状态）；删除后返回 404（3211）。

**错误码与 HTTP 状态**

| code | HTTP | 含义                                   |
| ---- | ---- | -------------------------------------- |
| 3201 | 401  | 发布侧缺少令牌                         |
| 3203 | 400  | 请求格式非法                           |
| 3204 | 400  | 载荷或完整性摘要不一致                 |
| 3205 | 400  | 投影内容非法                           |
| 3206 | 400  | 缺少披露确认                           |
| 3208 | 400  | 附件类型不被允许                       |
| 3209 | 413  | 超出数量/大小上限                      |
| 3210 | 400  | 附件未上传完整或与描述不一致           |
| 3211 | 404  | 分享或准备不存在（或无权访问私有分享） |
| 3212 | 410  | 分享已过期                             |
| 3213 | 401  | 私有分享需要令牌                       |
| 3214 | 403  | 该分享不允许导入                       |
| 3218 | 410  | 分享已被发布者撤销                     |

不使用的业务码：3002（Hub 不做限流）、3200（功能不可停用）、3207（Hub 不解析投影结构）、
3215（Hub 不做内容安全扫描，`safety_status` 恒为 `not_scanned`，确认同步完成）。

**请求 ID 与结构化拒绝**

- 分享接口（`/api/v1/shares/*`）读取合法的请求头 `x-request-id`（`^[A-Za-z0-9._:-]{1,128}$`），不合法或缺失时由 Hub 生成新的随机 UUID；每个响应都回写 `x-request-id`。业务错误信封额外携带 `logid`（与响应头一致）和可选 `data`，形状为 `{ code, success: false, msg, logid, data? }`。
- 可定位的业务拒绝在 `data` 中返回固定结构的 rejection（字段均省略无值项，不返回 `null`）：

| 字段               | 类型与范围                                                                                                      | 含义                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `rule`             | `^[a-z][a-z0-9_]*$`，1–64 字符                                                                                  | 机器可读的拒绝规则；客户端按规则映射为具体问题，不直接展示原文       |
| `path` / `field`   | `^[A-Za-z0-9_.[\]~-]+$`，1–65 字符                                                                              | 请求体或附件描述中的字段坐标（可用时）                               |
| `row_index`        | 非负整数                                                                                                        | `projection.rows` 下标（从 0 开始），客户端据此定位内容行与所属轮次  |
| `row_kind`         | `^[A-Za-z0-9_.[\]~-]+$`，1–65 字符                                                                              | 被拒绝内容行的 `kind`                                                |
| `artifact_id`      | `^[A-Za-z0-9_.[\]~-]+$`，1–129 字符                                                                             | 被拒绝的附件 ID；客户端据此反查文件名、扩展名与所属轮次              |
| `product_turn_id`  | `^[A-Za-z0-9_.[\]~-]+$`，1–65 字符                                                                              | 公开投影轮次 ID（如 `share-product-turn-1`），客户端换回本地轮次身份 |
| `actual` / `limit` | 非负整数                                                                                                        | 超限或大小不一致时的实际值与上限                                     |
| `next_step`        | `deselect_turn` / `adjust_selection` / `check_file` / `confirm_disclosure` / `update_client` / `retry` / `none` | 建议的下一步动作；未知值客户端忽略                                   |
| `retryable`        | 布尔值                                                                                                          | `true` 表示原样重试可能成功；`false` 表示需先调整选择、文件或客户端  |

- Hub 当前返回的规则：
  - 准备：`artifact_count_limit`（`actual`/`limit`，`adjust_selection`，不可重试）、`unsupported_schema_version`（`update_client`，不可重试）、`payload_mismatch`（`retry`，不可重试）。
  - 上传：`artifact_type_not_allowed`（`artifact_id`/`product_turn_id`/`field`，`deselect_turn`，不可重试）、`artifact_size_limit`（`artifact_id`/`product_turn_id`/`actual`/`limit`，`deselect_turn`，不可重试）、`artifact_total_size_limit`（`actual`/`limit`，`adjust_selection`，不可重试）、`artifact_count_limit`（`artifact_id`/`product_turn_id`/`actual`/`limit`，`adjust_selection`，不可重试）、`artifact_size_mismatch` / `artifact_upload_missing`（`artifact_id`/`actual`/`limit`，`check_file` 或 `retry`）、`artifact_sha256_mismatch`（`artifact_id`/`product_turn_id`，`check_file`，不可重试）。
  - 确认：`disclosure_required`（`confirm_disclosure`，不可重试）、`rows_limit`（`actual`/`limit`，`adjust_selection`，不可重试）、`artifact_upload_missing`（`actual`/`limit`，`retry`，可重试）、`artifact_count_limit`（`adjust_selection`，不可重试）、`content_blocks_limit`（`actual`/`limit`，`adjust_selection`，不可重试）、`integrity_mismatch`（`retry`，不可重试）、`upload_incomplete`（`check_file`，可重试）。
- 旧 Hub 或网关错误可能缺少 `logid`/`data`：客户端保留现有按 HTTP 状态与业务码的分类，不要求 rejection，也不因缺字段误判为服务故障。客户端遇到未知 `rule`、`next_step` 或新字段时忽略该字段并按错误码降级，不能整条信封解析失败。

**附件下载与签名**

- 下载地址为 `<对外地址>/api/v1/shares/<code>/artifacts/<附件ID>?exp=<毫秒时间戳>&sig=<签名>`，
  `sig` 是以 Hub 私有密钥对 `code`、附件 ID、`exp` 做 HMAC-SHA256 的 base64url；
  密钥首次使用时随机生成并保存在数据库 `settings` 中。预览地址有效期 1 小时，导入地址与 `import_grant_expires_at` 一致（导入授权有效期也为 1 小时）。
- 响应带精确的 `Content-Length`、与描述一致的 `Content-Type`、`X-Content-Type-Options: nosniff`、
  `Content-Security-Policy: sandbox`（阻止直接打开 HTML 附件时执行脚本）与 `Cache-Control: no-store`。
- 签名无效、过期返回 403；分享被删除后地址随之失效（404）。

**过期与清理**

- Hub 启动时及此后每小时清理一次：删除已过期的分享与超时未确认的准备，并删除其附件目录。
  某一轮清理整体失败（例如读取过期列表时数据库出错）只记录错误并等待下一轮，不终止进程。
- 附件按 `shares/<分享ID>/<附件ID 的 SHA-256>` 存放。
- 管理员可用 `share list` / `share revoke` / `share gc`（或网页管理台的对应功能）手工查看、撤销与清理。

## 管理界面与管理接口

网页管理台把原本只能在容器内用 CLI 完成的运维操作搬到浏览器里，并新增更新源文件的上传与删除。
它是可选功能，与 CLI 共用同一套存储与校验逻辑（发布插件、发布场景解析、分享撤销等只有一份实现），
两个入口的结果互相可见；管理台没有自己的业务数据。

**状态所有者**：业务数据仍归 SQLite（配置、场景、插件索引、分享元数据）与数据目录下的文件（更新源、插件包、
技能包）；管理会话摘要与使用统计同样归 Hub SQLite 持有，管理页不保存第二份服务端事实。

### 启用与访问控制

- 未设置 `HUB_ADMIN_TOKEN`（或去除首尾空白后为空）时功能关闭：`/admin` 与 `/admin/*` 的任何方法都返回 404，
  与不存在的路径无区别，Hub 行为与不带该功能时一致。
- 令牌去除首尾空白后至少 16 个字符，过短在启动时报错，不回退为关闭。建议用 `openssl rand -hex 24` 生成。
- `/admin/api/*`（登录接口除外）需要凭据。管理页的入口页与静态资源不含任何数据，无需凭据即可加载，
  以便显示登录界面。客户端可访问的接口不受影响。
- 凭据二选一：
  - 会话 Cookie：`POST /admin/api/session` 提交令牌，成功后签发随机会话标识，写入 `hub_admin_session`
    （`HttpOnly`、`SameSite=Strict`、`Path=/admin`，请求经 https 到达时加 `Secure`），浏览器有效期 400 天，认证访问时续写。
    会话摘要持久化，不设置服务端过期时间，重启 Hub 后仍有效；`DELETE /admin/api/session` 或更换管理令牌后失效，不因新登录淘汰已有会话。
  - `Authorization: Bearer <令牌>`：供脚本调用，逐请求校验，不产生会话。
- 令牌比较对两侧先做 SHA-256 再用 `timingSafeEqual`，比较耗时与内容无关。
- 防暴力破解：登录失败固定延迟 400 ms 再响应；所有来源合计 60 秒内失败达到 10 次后，登录接口返回 429
  并带 `Retry-After`，直到窗口滑出。Hub 不按来源地址区分（容器网络后的地址不可靠），因此持续的错误尝试会暂时拦住
  正常登录，但不影响客户端接口。
- 跨站防护：以 Cookie 为凭据的 `POST`/`PUT`/`DELETE` 必须带请求头 `X-Hub-Admin: 1`，且请求若带 `Origin`，
  其主机必须是请求自身的 `Host`、反向代理声明的 `X-Forwarded-Host` 或 `HUB_PUBLIC_URL` 的主机之一，
  否则返回 403；Bearer 凭据不受此限。
- `/admin/api/*` 响应一律 `Cache-Control: no-store`；管理页入口带 `Content-Security-Policy`
  （`default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'`）、
  `X-Content-Type-Options: nosniff` 与 `Referrer-Policy: no-referrer`。`style-src` 放开内联样式，
  因为管理页组件库在运行时向文档插入样式；脚本仍只允许同源，不放开 `unsafe-inline` 与 `unsafe-eval`。
- 令牌、会话标识与上传内容不进入日志；逐条记录的访问日志格式不变（方法、路径、状态码、耗时）。
- 传输安全：内网默认是 http，令牌与会话 Cookie 明文经过网络，同网段可被嗅探。需要防嗅探时在前面放 TLS 反向代理
  并设置 `HUB_PUBLIC_URL`，或只在受信任网络内使用。
- 提供内网模型使用统计；不提供访问审计、登录历史或操作日志接口。

### 管理页

- 位置：`HUB_ADMIN_WEB_DIR` 下的 React + Ant Design 单页应用（源码 `apps/tcode-hub/admin-web`，构建产物 `dist/admin`）。
  `GET|HEAD /admin` 与不带扩展名的 `/admin/*` 返回入口页（`no-cache`），`/admin/assets/*` 带哈希资源
  `immutable`；目录不存在时页面路由返回 404「管理页未部署」，`/admin/api/*` 不受影响。
- 管理页由 `build:admin` 构建并检查同源资源；入口禁止内联脚本与样式，脚本中的外部地址只允许
  `http://www.w3.org/`（SVG 命名空间）与 `https://react.dev/errors/`（错误说明字符串），其余地址使构建失败。
- 界面固定中文和亮色，忽略旧语言／主题偏好与系统深色设置，不提供语言／主题切换；视觉与交互规则见 `admin-web/admin-ux.spec.md`。
- 页面（侧栏分组）：概览；客户端（模型配置、客户端配置、场景模板）；内容分发（技能市场、插件市场、更新源、会话分享）；
  终端（终端管理、消息推送、使用统计）。页面只展示数据、操作、状态与必要的字段级说明，不放用途副标题；
  JSON 只用于文件导入／导出，具体规则见 `admin-web/admin-ux.spec.md`。
- 320px 起的窄屏不产生页面级横向滚动；960px 以下导航收入顶部菜单抽屉，页头操作按可用宽度换行，
  概览的系统信息键值面板标签和值纵向排列，长状态提示完整换行。
  表格名称或路径列至少保留 160px，长名称可正常换行，不能压成逐字纵排；表格短状态标签保持单行。
  表格可在自身容器内横向滚动。管理台不增加页脚，退出入口位于侧栏底部的账户区。

### 管理接口

前缀 `/admin/api`。成功信封与错误信封沿用通用约定，错误信封的 `code` 等于 HTTP 状态码。
除 `POST /session` 外都需要凭据；未携带或无效返回 401。

| 接口                            | 说明                                                                                                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /session`                 | 请求体 `{ "token": "..." }`，成功 200 并设置 Cookie；令牌错误 401；失败过多 429                                                                                                                                                |
| `GET /session`                  | 会话有效返回 `{ "authenticated": true }`，否则 401（管理页据此决定是否显示登录）                                                                                                                                               |
| `DELETE /session`               | 使当前会话失效                                                                                                                                                                                                                 |
| `GET /overview`                 | 数据目录与更新源目录、数据库路径与结构版本、Node 版本与运行时长、场景/模型配置/插件/分享/配置覆盖项数量状态、更新源根目录下的元数据文件名、分享落地页与管理页是否已部署、单次上传上限、`HUB_PUBLIC_URL`                        |
| `GET /config`                   | `{ "defaults": {...}, "overrides": {...} }`：Hub 内置默认值与管理员覆盖项                                                                                                                                                      |
| `PUT /config/{键}`              | 请求体 `{ "value": <任意 JSON> }`，写入覆盖项；键须匹配 `^[A-Za-z][A-Za-z0-9_.-]{0,127}$`，缺少 `value` 返回 400                                                                                                               |
| `DELETE /config/{键}`           | 移除覆盖项，恢复默认值                                                                                                                                                                                                         |
| `GET /scenes`                   | 场景模板列表（含创建/更新时间）                                                                                                                                                                                                |
| `PUT /scenes`                   | 请求体为场景数组或官方接口响应形状 `{ "data": [...] }`，整体替换；格式非法或 `namespace` + `scene` 重复返回 400 且原有场景不变                                                                                                 |
| `GET /provider-presets`         | 模型配置列表：`id`、`name`、`apiType`、`baseUrl`、`modelIds`、`defaultModelId`、`hasApiKey`、`apiKeyHint`、创建/更新时间；不含 Key 明文                                                                                        |
| `POST /provider-presets`        | 请求体 `{ name, apiType, baseUrl, modelIds, defaultModelId?, apiKey? }`，返回 `{ preset }`；字段非法 400，名称重复 409                                                                                                         |
| `PUT /provider-presets/{id}`    | 字段同上，整体替换；`apiKey` 缺省保持原值、`null` 清除、字符串设置新值；不存在 404，名称与其它配置重复 409                                                                                                                     |
| `DELETE /provider-presets/{id}` | 删除；不存在返回 404                                                                                                                                                                                                           |
| `POST /provider-presets/probe`  | 上游探测：向表单中的接口地址发一次模型列表 `GET`，返回连通结果与模型 ID，规则见「模型配置」                                                                                                                                    |
| `POST /terminals/delete`        | 请求体 `{ ids, dryRun? }`，删除所选离线终端及其用量明细与按日汇总；含在线终端返回 409，规则见「持续控制、终端管理与消息推送」                                                                                                  |
| `POST /terminals/cleanup`       | 请求体 `{ offlineDays, dryRun? }`，清理超过天数未连接的终端及其用量明细与按日汇总                                                                                                                                              |
| `GET /plugins`                  | 已发布插件：名称、版本、分类、大小、sha256、压缩包内目录、发布/更新时间、清单展示字段                                                                                                                                          |
| `POST /plugins?path=&category=` | 请求体为 zip 字节（`Content-Type: application/zip`），校验规则与 `plugin add` 一致；压缩包校验失败 400、Computer Use 与已登记状态冲突 409，均给出原因；Hub 数据故障 500，见「插件市场」                                        |
| `DELETE /plugins/{名称}`        | 下架并删除包文件；未发布返回 404                                                                                                                                                                                               |
| `GET /shares`                   | 已确认分享（含生效中、已撤销与未清理的过期记录）：分享码、标题、模式、附件数、创建与过期时间、撤销时间戳（`revokedAt`，未撤销为 `null`）、所有者摘要前缀（仅前 8 位）、发布时的连接 IP（`publisherIp`，升级前的分享为 `null`） |
| `DELETE /shares/{分享码}`       | 永久删除分享并删除附件；不存在返回 404                                                                                                                                                                                         |
| `POST /shares/gc`               | 清理已过期分享与超时未确认的准备，返回 `{ "purged": n }`                                                                                                                                                                       |
| `GET /static`                   | 更新源目录（`static/`）下的文件：相对路径、大小、修改时间；最多 2000 项，超出时 `truncated: true`                                                                                                                              |
| `PUT /static/{相对路径}`        | 请求体为文件字节，写入 `static/` 下的对应路径（已存在则替换），返回路径、大小与 `sha512`（base64）                                                                                                                             |
| `DELETE /static/{相对路径}`     | 删除文件并清理因此变空的子目录；不存在返回 404                                                                                                                                                                                 |

通用错误：请求体格式非法 400；不存在的 `/admin/api/*` 路径 404；上传或请求体超过上限 413。
`Content-Length` 已超限时不读取请求体即返回 413；不带 `Content-Length`（分块传输）的请求体在累计超限时中止接收，
此时连接会被中断，浏览器可能只看到网络错误而没有 413 响应，因此管理页在上传前按概览中的上限预检。

### 更新源文件规则

`static/` 是客户端自动更新与远程运行时资产的来源，写入必须保证客户端读到的始终是一致的更新源。

- 路径：`/` 分隔的相对路径，最多 8 段，总长不超过 512 个字符；每段只允许英文字母、数字与 `._+@()-` 及空格
  （非 ASCII 字符、控制字符、反斜杠、`*`、`:`、`%` 等一律 400），不得以 `.` 或空格开头或结尾，长度不超过 200；
  空段、`.`、`..` 一律 400。首段为 `admin`（不区分大小写）的路径保留给管理台，同样 400。
  路径按原始 `/` 切分后逐段做百分号解码再校验，因此 `%2F` 之类的编码分隔符无法绕过；`%2e%2e` 形式的 `..` 段
  在 URL 解析阶段就被折叠，到达处理器时已是规范化后的路径，结果要么落在 `static/` 内，要么匹配不到上传接口。
  写入前逐级检查已存在的目录组件：符号链接或非目录一律 400（防止越出 `static/`）。
- 上传先流式写入数据目录下 `uploads/` 的暂存文件（不在对外提供的根目录内，与 `static/` 同处一个文件系统，
  因此可用 `rename` 原子移入），边写边计算 SHA-512 并统计大小；超过 `HUB_ADMIN_MAX_UPLOAD_MB`
  立即中止并删除暂存文件（413）；校验通过后才移入目标，失败路径不留下部分文件。Hub 每次启动会清空 `uploads/`
  中上次异常退出遗留的暂存文件。
- **元数据文件校验**：文件名匹配 `^(latest|preview)[A-Za-z0-9._-]*\.yml$`（`latest.yml`、`latest-mac.yml`、
  `latest-linux.yml`、`preview.yml` 等）的文件会被当作 electron-updater 的更新元数据，上传前校验：
  - 大小不超过 1 MB，是合法 YAML 映射，含 `version`；
  - 含非空 `files` 数组（每项有 `url` 与 `sha512`），或退化格式的顶层 `path` 与 `sha512`；
  - 每个 `url`/`path` 必须是相对路径（不允许带协议的地址），相对于元数据文件所在目录解析后，
    对应文件必须已存在于 `static/` 且是普通文件；若声明了 `size` 必须与实际大小一致；
    其 SHA-512（base64）必须等于声明的 `sha512`。
  - 任一项不满足返回 422，`msg` 列出前 5 个问题（如「引用的安装包不存在，请先上传」「sha512 与已上传文件不一致」）。
    因此发版顺序是先传安装包与 `.blockmap`，最后传元数据；与 Hub 既有的上传顺序约定一致。
    `.blockmap` 不参与校验（Hub 不实现 `Range`，差分下载会退回整包）。
- 删除不做引用检查：删除被元数据引用的安装包会让客户端更新失败，界面在删除前二次确认并提示。
- 列表递归遍历 `static/`，只列普通文件，跳过符号链接。

### 验收场景

| 场景                                                                           | 期望                                                                 |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 未设置 `HUB_ADMIN_TOKEN`，访问 `/admin`、`/admin/api/overview`（任意方法）     | 404；客户端接口与更新源不受影响                                      |
| `HUB_ADMIN_TOKEN` 短于 16 个字符                                               | `loadHubConfig` 抛出错误，Hub 不启动                                 |
| 令牌错误登录                                                                   | 401 且延迟约 400 ms；连续 10 次后 429 带 `Retry-After`               |
| 令牌正确登录                                                                   | 200，`Set-Cookie` 含 `HttpOnly`、`SameSite=Strict`、`Path=/admin`    |
| 无凭据访问受保护接口                                                           | 401                                                                  |
| Cookie 凭据的写请求缺少 `X-Hub-Admin` 或 `Origin` 主机不符                     | 403                                                                  |
| Bearer 凭据的写请求（不带 `X-Hub-Admin`）                                      | 正常执行                                                             |
| 登出后再用旧 Cookie 访问                                                       | 401                                                                  |
| 写入配置覆盖项 / 移除                                                          | `GET /api/v1/client/configs` 立即体现 / 恢复默认值                   |
| 导入非法场景                                                                   | 400，原有场景不变；合法数组整体替换                                  |
| 创建合法的模型配置                                                             | 客户端接口立即返回（含 Key 明文）；管理列表不含 Key 明文             |
| 协议非法、地址带密码或非 http(s)、模型为空或重复、默认模型不在列表、Key 含空白 | 400，未入库                                                          |
| 同名（不区分英文字母大小写）创建或改名                                         | 409，原有配置不变                                                    |
| 更新时 `apiKey` 缺省 / `null`                                                  | 保持原 Key / 清除 Key                                                |
| 删除模型配置                                                                   | 客户端接口不再返回；重复删除 404                                     |
| 未登记任何模型配置                                                             | 客户端接口 `presets` 为空数组                                        |
| 上传合法插件 zip / 非法 zip                                                    | 出现在插件列表与市场清单 / 400 带原因；下架后市场清单不再包含        |
| 无 0.6.5 时上传 Computer Use 0.6.7 或 0.6.8；同版本不同字节；非原字节 0.6.5    | 409 带原因，插件列表与包文件不变；先登记 0.6.5 后同一请求成功        |
| Windows x64、Electron 44.7.0 的 0.0.22 客户端                                  | 选择 0.6.7；不选择 0.6.8，响应保留 Vary                              |
| Windows x64、Electron 44.7.0 的 0.0.23 客户端                                  | 0.6.8 未登记选 0.6.7，已登记选 0.6.8                                 |
| 无满足门槛的现代包；缺头或畸形头；非 Win x64                                   | 0.0.18–0.0.23 回退 0.6.5；缺头回退 0.6.5；非 Win x64 不列出          |
| 发布新版 Computer Use 时，已登记 0.6.5 的包文件损坏                            | 500 通用错误，原因写入日志；已登记版本与包文件不变                   |
| 撤销分享 / 清理过期                                                            | 分享消失且附件目录删除 / 返回清理数量                                |
| 经回环连接发布分享，请求带 `X-Forwarded-For: 10.9.9.9`                         | 管理接口的 `publisherIp` 是实际连接地址，转发头不生效                |
| 发布请求的连接来源是 `::ffff:10.1.2.3`；来源取不到或不是合法 IP                | `publisherIp` 为 `10.1.2.3`；后者为 `null`                           |
| 同一 `client_request_id` 重放准备请求                                          | 沿用首次记录的 IP，不覆盖                                            |
| 在迁移前的库（分享表没有 `publisher_ip`）上启动 Hub，并再启动一次              | 迁移成功，原有分享其余字段不变，`publisherIp` 为 `null`；重启不报错  |
| 分享预览、导入与发布响应                                                       | 不含 `publisherIp`                                                   |
| 上传安装包后上传引用它的 `latest.yml`                                          | 200；`GET /latest.yml` 与 `GET /<安装包>` 可取回且字节一致           |
| 上传引用不存在安装包或 sha512 不符的 `latest.yml`                              | 422，`static/` 下无该文件（也无暂存残留）                            |
| 路径含 `..`、编码后的 `..`、反斜杠、隐藏段、超长                               | 400，未写入任何文件                                                  |
| 上传超过 `HUB_ADMIN_MAX_UPLOAD_MB`                                             | 413，无残留文件                                                      |
| 管理页目录存在 / 不存在                                                        | `/admin` 返回入口页与安全头 / 404，接口仍可用                        |
| 终端删除先 `dryRun` 再执行                                                     | 预览与实际计数一致；终端、用量明细、按日汇总、送达记录消失，消息保留 |
| 删除列表含在线终端                                                             | 409，所有终端与用量保持不变                                          |
| 清理超过阈值天数未连接的终端（含 `dryRun`）                                    | 只删早于阈值者；`dryRun` 不写库；天数越界 400                        |
| 已删除的终端再次同步                                                           | 重新登记为新终端，首次登记时间为此刻                                 |
| 探测可用的模拟上游                                                             | `ok`，返回模型 ID 与上下文长度；请求只有一次 `GET` 且头符合约定      |
| 探测遇到 401、404、3xx、超时、拒绝连接、超大响应、非 JSON                      | 依次归为 `auth`、`not-found`、`redirect`、`timeout`、`network`……     |
| 探测使用已保存 Key 但地址与已保存地址不同 / `presetId` 不存在                  | 400 / 404，不发出任何请求                                            |

## 管理命令

CLI 是始终可用的管理入口（不依赖 `HUB_ADMIN_TOKEN`）；网页管理台覆盖其中的配置、场景、插件、分享，
并额外提供更新源文件管理与模型配置（后两项没有 CLI 命令）。

| 命令                                                                 | 说明                                                                   |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `serve`                                                              | 启动 HTTP 服务（默认命令），收到 SIGINT/SIGTERM 后有序关闭并关闭数据库 |
| `config get [键]` / `config set <键> <JSON值>` / `config unset <键>` | 管理下发给客户端的配置覆盖项                                           |
| `scenes import <文件>` / `scenes export [文件]`                      | 导入（整体替换）/导出场景模板；导入接受数组或官方接口响应              |
| `plugin add <zip> [--path <压缩包内插件目录>] [--category <分类>]`   | 校验并发布插件包；同名替换                                             |
| `plugin list` / `plugin remove <名称>`                               | 列出已发布插件 / 下架插件并删除包文件                                  |
| `share list`                                                         | 列出有效分享：分享码、标题、模式、附件数、过期时间、所有者摘要前缀     |
| `share revoke <分享码>`                                              | 立即撤销分享并删除其附件                                               |
| `share gc`                                                           | 立即清理已过期的分享与超时未确认的准备                                 |
| `doctor`                                                             | 输出数据目录、数据库版本与各类内容发布状态                             |
| `help`                                                               | 用法说明                                                               |

命令失败时进程退出码为 1，已有数据保持原样。参数缺失或用法错误输出原因并附用法；其余失败（包括场景文件、插件包校验不通过）
默认只输出一行 `[错误] 执行失败：<原因>`，不附带内部调用堆栈：堆栈对管理员没有可操作信息，还会盖住真正的原因。
排查内部错误时设置 `HUB_DEBUG=1`，在同一行原因之后追加调用堆栈。

## 服务端镜像包

内网服务器通常没有互联网，也没有源码与构建环境，无法执行 `docker compose up --build`
（需要拉取基础镜像并下载依赖）。因此 Hub 提供离线镜像包：在有互联网的构建机上产出，
拷贝到服务器后 `docker load` 即可运行。镜像包只承载 Hub 服务端，与桌面安装包互不影响。

### 命名与内容

- 包名 `tcode-hub-<版本>-<平台>.tar.gz`，平台写作 `linux-arm64` 或 `linux-amd64`，默认 `linux/arm64`；
  旁边附 `<包名>.tar.gz.sha256`（`sha256sum -c` 兼容格式）。版本取 Hub 自身 `package.json` 的 `version`。当前版本 `0.3.3` 增加分享附件访问时限和分阶段错误信息，沿用 `0.3.2` 的数据库结构版本 15。升级时保留原数据目录，验证存量分享、配置及静态资源可读。
  Hub 的版本号与桌面端分别管理：Hub 的行为、接口或数据库结构变化时单独提升 Hub 版本号，不随桌面端版本联动。
  镜像带标签 `tcode-hub:<版本>`，同一个版本号不得对应内容不同的镜像：升级时 `docker load` 会让同名标签指向新镜像，
  内容变了却沿用旧版本号，会让服务器上的旧镜像与新镜像无法按版本号区分，回退时也无从指认。
- 解压得到同名的单一顶层目录，包含：

| 文件            | 说明                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------- |
| `image.tar`     | 镜像归档，仅含目标平台，带标签 `tcode-hub:<版本>` 与 `tcode-hub:latest`                      |
| `compose.yaml`  | 与仓库中的 `compose.yaml` 相同：只引用镜像，不含 `build`                                     |
| `load-image.sh` | 先按 `SHA256SUMS` 校验包内文件，再 `docker load`；用 `sh load-image.sh` 执行，不依赖可执行位 |
| `README.txt`    | 服务器上的部署、升级、备份步骤（纯文本，服务器上不需要其它文档）                             |
| `SHA256SUMS`    | 除自身外各文件的 SHA-256，`sha256sum -c` 格式                                                |

- 包内文本文件一律 LF 换行：在 Windows 构建机上产出的脚本若带 `\r`，在 Linux 上会直接执行失败。
- `compose.yaml` 把 `HUB_ADMIN_TOKEN`（缺省为空，即关闭管理台）与 `HUB_PUBLIC_URL` 从宿主环境或同目录 `.env` 传入容器。
- `compose.yaml` 的镜像取自 `TCODE_HUB_IMAGE`，缺省为 `tcode-hub:latest`；仓库另有 `compose.build.yaml`，
  叠加 `build: .` 供有互联网的机器从源码构建：`docker compose -f compose.yaml -f compose.build.yaml up -d --build`。

### 镜像与构建

离线镜像打包与运行时冒烟共用 `withImageBuildContext`：在指定运行目录中建立唯一临时构建上下文，
将 `Dockerfile` 和 `dist` 的实际分发文件解引用复制进去，Docker 完成后清理该上下文。
不能直接把 Windows 的 `dist` 目录链接交给 WSL Docker；此前打包入口已展开链接而冒烟入口没有，
导致冒烟在 `COPY dist/skills` 阶段失败。两条入口必须使用同一准备路径，镜像内容与校验规则保持不变。

- 基础镜像为 `node:24-alpine`（官方多架构镜像）。`Dockerfile` 只有 `WORKDIR`、`COPY` 与元数据指令，没有 `RUN`，
  跨架构构建不需要执行目标架构的二进制，因此构建机不需要 QEMU 或 binfmt。
- 构建命令如下。标签必须用两个 `-t`：`--output` 里重复的 `name=` 只有最后一个生效。
  归档直接写到目标文件，不经过构建机的本地镜像库，不改动构建机上已有的镜像与标签。

  ```bash
  docker buildx build --platform <平台> --provenance=false --sbom=false \
    -t tcode-hub:<版本> -t tcode-hub:latest \
    --output type=docker,dest=<image.tar> <构建上下文>
  ```

- 构建机要求：Docker Engine（含 buildx）与可访问基础镜像仓库（首次构建需要拉取 `node:24-alpine`）。
  Windows 上若没有原生 docker，脚本改用 `wsl.exe -e docker`，并用 `wslpath` 转换构建上下文与输出路径；
  两种方式都不可用时直接报错，不静默降级。
- 默认先执行 `pnpm --dir apps/tcode-hub bundle` 保证 `dist` 与源码一致；`--skip-bundle` 仅用于刚构建完的重复打包。
- `dist/skills` 由环境变量 `TCODE_HUB_SKILLS_DIR` 指向的目录生成（`scripts/stage-skill-bundles.mjs`）：目录须含
  `archify.tcode-skill`、`ui-ux-pro-max.tcode-skill` 与 `verification.json`，后者对每个技能记录与包文件一致的
  `sha256`，且 `offlineExecution`、`originalFilesUnchanged` 均为 `true`，否则在接触 Docker 之前就报错停止。
  脚本只核对摘要与这两个布尔值，不核对证据本身，因此它们只能由真实验证结果得出；生成与验证流程见
  `docs/offline-skills.md`。

### 静态自检

镜像归档写出后立刻做静态校验（只读归档文件本身，不依赖 docker 守护进程，也不执行镜像内的任何程序），
任何一项失败都不产出压缩包：

1. `manifest.json` 的 `RepoTags` 恰好是约定的两个标签；
2. 镜像配置的 `architecture` 与 `os` 和目标平台一致，`Entrypoint` 为 `["node","hub.mjs"]`、`Cmd` 为 `["serve"]`、
   `WorkingDir` 为 `/app`，环境变量含 `HUB_HOST=0.0.0.0`、`HUB_PORT=51234`、`HUB_DATA_DIR=/data`；
3. 层内 `usr/local/bin/node` 与 `bin/busybox` 的 ELF 头 `e_machine` 与目标平台一致（arm64 为 183，amd64 为 62）；
4. 层内 `app/hub.mjs`、`app/web/**`、`app/admin/**` 与 `app/skills/**` 逐文件的 SHA-256 与构建机 `dist/` 完全一致，无缺失也无多余文件。

层按魔数区分 gzip 与未压缩 tar（实测 Docker 29.8.0 的 `buildx --output type=docker` 产出的层全部是 gzip），
自检按流式解压后遍历，同一路径在后出现的层里覆盖先出现的层；tar 头支持 ustar 前缀、PAX 与 GNU 长文件名。
自检面向「基础镜像 + COPY」的结构：层内出现会删除或隐藏被检路径（`app/`、`usr/local/bin/node`、`bin/busybox`
及其父目录）的 whiteout 时，直接报告问题，不猜测最终内容。

### 运行时冒烟

`pnpm --dir apps/tcode-hub smoke:image` 在构建机**原生架构**上构建并运行镜像（构建机架构与 `--platform`
不一致时直接拒绝，不假装验证过）。它使用带时间戳的独立标签、容器名与隔离目录，只清理自己创建的容器与镜像。
冒烟另建同名的专用 `--internal` 网络，测试结束后回收，不使用或修复宿主机默认 `docker0`，
避免默认桥接不可用时中断验收，也避免改动已有服务的网络。容器不发布宿主机端口，所有探测由 `docker exec` 执行。
测试数据默认绑定到仓库根 `.agent-runtime/hub-smoke/<时间戳>/`，不创建命名卷；可用 `--data-dir <目录>` 指定
同一根目录下的其它隔离位置。脚本不删除数据目录，便于检查失败证据与统一清理，目录必须位于 `.agent-runtime/` 内。
检查逻辑由 `scripts/image-package/smokeChecks.mjs` 经 `docker cp` 放进容器，再用 `docker exec` 执行，
不依赖宿主机的端口转发，也避免了 Windows 与 WSL 之间的命令行转义问题：

1. 经容器**非回环地址**访问 `/healthz`，确认 `HUB_HOST=0.0.0.0` 生效（只绑定回环时该检查会失败）；
2. `doctor` 退出码为 0；
3. 放入 `static/latest.yml` 后经 `/latest.yml` 取回，内容一致；
4. `/marketplace/marketplace.json` 的 `name` 为 `tcode-hub`，`/api/v1/client/configs` 含 `desktopContextPrompt`；
5. `/cn/share/<任意码>` 返回落地页 HTML；
6. `config set` 写入后经 `/api/v1/client/configs` 立即可见；
7. `HEALTHCHECK` 在 60 秒内进入 `healthy`（Dockerfile 的探测间隔为 30 秒，首次探测在启动后约 30 秒）；
8. 重启容器后，配置项与静态文件仍在（数据卷与 SQLite 持久化有效）；
9. 未设置 `HUB_ADMIN_TOKEN` 时，`/admin` 与 `/admin/api/overview` 返回 404（管理台默认关闭）。
10. 启用管理台后检查入口、CSP、脚本、未登录 401、令牌登录、概览与更新文件上传/下载/删除。
11. 登记模型配置后，客户端响应含 Key 且禁止缓存，管理响应只含脱敏提示；修改名称时保留 Key，
    设置 `apiKey: null` 清除，重新设置后持久化；容器重启后配置与管理会话仍在，可继续管理。

首次启动要先登记随包技能再开始监听（amd64 容器实测约 10 秒，耗时在校验与解码，与数据卷的磁盘无关；
重启时摘要已处理过，约 1 秒），所以检查脚本先等待 Hub 开始监听，最长 120 秒；等待窗口短于首次启动耗时，
首个检查就会在较慢的机器上误判失败（限制容器为 0.4 核可稳定复现）。

冒烟状态顺序：管理接口写入 → SQLite 持久化 → 客户端读取 → 容器重启 → 原会话读取/删除 → 主动注销后拒绝 → 新会话可登录。
SQLite 是推荐配置与管理会话摘要的唯一所有者；测试只经 HTTP 契约操作，不增加第二份业务状态。

### 验证口径

| 层级             | 覆盖内容                                           | 对 arm64 包 |
| ---------------- | -------------------------------------------------- | ----------- |
| 单元测试         | 打包纯逻辑、归档遍历与自检判定                     | 适用        |
| 静态自检         | 上文四项                                           | 适用        |
| amd64 运行时冒烟 | 上文场景：Dockerfile、卷、管理台、推荐配置与持久化 | 间接推断    |
| amd64 包部署演练 | 按 `README.txt` 逐条执行整套部署与升级步骤         | 间接推断    |
| arm64 运行时     | 在 arm64 环境启动容器                              | 未验证      |

部署演练用 `--platform linux/amd64` 打出同结构的包，在构建机 WSL 中照 `README.txt` 走完：解压到部署目录、
`sh load-image.sh`、`docker compose up -d`、`/healthz`、`doctor`、放入静态文件后取回、市场清单与客户端配置、
用新包镜像升级（镜像变化时 `up -d` 输出 `Recreate`，同一镜像则保持 `Running`）、`down` 后再 `up` 数据仍在。
arm64 包在构建机上只完成了外层 SHA-256 校验、`sh load-image.sh`（含包内 `SHA256SUMS` 校验）与 `docker compose config`。

arm64 包在构建机上无法运行（本项目不要求也不注册 QEMU）。它的运行时行为由「amd64 冒烟与部署演练通过 + 静态自检通过」推断：
应用是与架构无关的单个 JS 文件，基础镜像是官方多架构镜像，二者的 Dockerfile 步骤完全相同。
这只是推断，不是实测；首次在 arm64 服务器部署后，按 `README.txt` 的 `/healthz` 与 `doctor` 步骤确认。

### 服务器要求与升级

- 服务器需要 Docker Engine 与 Docker Compose v2（`docker compose version` 可用）。已实测的加载环境仅为构建机 WSL 中的
  Docker 29.8.0（包的外层校验、`sh load-image.sh`、`docker compose config`），其它版本未验证。
- 首次部署：把包解压到长期使用的部署目录（如 `/opt/tcode-hub`，用 `tar --strip-components=1 -C` 去掉包内的版本目录），
  再依次 `sh load-image.sh`、`mkdir -p data/static`、`docker compose up -d`。`data/` 位于部署目录内。
- 升级：新包解压到临时目录并 `sh load-image.sh`（`latest` 标签随之指向新镜像），回到**部署目录**执行
  `docker compose up -d`，容器以新镜像重建，`./data` 保持不变。数据库迁移只增不减，因此不能降级到更低版本的镜像。
- `compose.yaml` 使用固定容器名 `tcode-hub`。在另一个目录再执行 `docker compose up` 时，Docker 因容器名已被占用而拒绝创建
  （实测退出码 1），避免误把数据目录切换到另一处。

## 性能与资源预算

Hub 是单进程，`node:sqlite` 的调用是同步的：一次耗时很长的查询会同时拖住所有终端的控制同步长轮询、用量上报和其他管理请求。
因此管理接口的单次同步工作量必须与「库内明细总行数」脱钩，只随「请求范围内的汇总行数」增长。

### 用量统计查询

- 汇总、分组与趋势只读取所选日期范围内的 `usage_daily` 行，不读取明细表 `client_usage`，也不连接 `terminals`。
  汇总表的一行是「北京自然日、终端、平台、版本、供应商、模型」这六个维度的一个组合在当天的累计：请求数，成功、失败、取消数，
  输入、输出、推理、缓存读取、缓存写入、总 Token，耗时与重试次数的合计，以及首 Token 耗时的合计与有值的条数。
  平均耗时、首 Token 平均耗时与失败率在查询时由这些合计算出，口径与逐条累计相同：平均耗时以请求数为分母，
  首 Token 平均只对有值的记录取平均，范围内没有记录时平均耗时与失败率为 0、首 Token 平均为空。
- 表以 `(day, terminal_id, platform, app_version, provider_id, model_id)` 为主键并按主键存放（`WITHOUT ROWID`），
  `day` 是 `YYYY-MM-DD` 文本，日期范围查询就是主键上的范围扫描。范围按北京自然日闭区间取整日：
  包含 `from` 所在日到 `to` 前一毫秒所在日。管理接口传入的日期本来就按自然日对齐，所以结果与按毫秒的逐条累计一致。
- 除主键外有三个索引：`usage_daily_terminal(terminal_id)` 供终端筛选与删除终端使用；`usage_daily_provider_model` 与
  `usage_daily_version` 只供下面的清单做松散索引扫描。统计语句只允许终端筛选使用索引，其余四个筛选条件
  （供应商、模型、平台、版本）在 SQL 里写成一元加号形式（`+u.provider_id = ?`）。库里没有 `ANALYZE` 统计，
  规划器会把等值筛选当成「只命中约 10 行」，改走供应商或版本索引并放弃日期范围：本机实测，带这类筛选的一年范围查询因此慢约一倍，
  而带供应商筛选的短范围查询会读完该供应商的全部历史。测试用 `EXPLAIN QUERY PLAN` 固定这一约束。
- 分组语句一次取回全部分组并在内存中分页，`total` 取分组总数，不再单独执行计数语句。分组数受维度取值个数限制
  （日不超过 366，其余是终端、模型、平台、版本的取值个数）。排序规则不变：所选指标按所选方向排序，并以分组键升序决定并列顺序。
- `models` 与 `versions` 清单读取整张汇总表，由两个独立索引上的松散索引扫描完成（每次直接跳到下一个不同取值）：
  `usage_daily_provider_model` 先跳到下一个不同的供应商，再在该供应商内跳到下一个不同的模型，对任意字符串的供应商与模型都能准确还原，
  不靠拼接分隔符；`usage_daily_version` 索引 `app_version`。耗时只与不同取值的个数相关，与行数无关。
  清单是汇总表里仍存在的取值：终端被删除后，只有它用过的模型或版本也随之从清单消失。
- **耗时预算**：一次统计查询（汇总、分组、趋势三条语句加两个清单）的耗时与「所选范围内的汇总行数」成正比，
  与库内明细总行数、范围之外的历史无关。汇总行数约等于「范围内有请求的（终端、日、模型）组合数」。
  本机 Windows 实测（Hub 停止后单进程调用 `queryUsage`，每组取 5 次的中位数）：库内 40 万行明细合并为 31.7 万个汇总行，27 个模型、300 台终端、
  200 天。这份合成数据把请求均匀撒在终端、日期与模型上，明细只合并掉约 21%，是汇总表压缩效果最差的情形；
  同一终端同一天同一模型的请求越多，汇总行越少，耗时越低。

  | 范围   | 范围内汇总行 | 按终端分组 | 按模型分组 | 按日分组 |
  | ------ | -----------: | ---------: | ---------: | -------: |
  | 1 天   |        2 828 |     6.2 ms |     6.4 ms |   3.7 ms |
  | 7 天   |       19 801 |    39.7 ms |    54.8 ms |  29.0 ms |
  | 30 天  |       80 933 |   179.8 ms |   220.4 ms | 115.1 ms |
  | 90 天  |      211 521 |   490.3 ms |   601.2 ms | 304.7 ms |
  | 366 天 |      316 613 |   731.5 ms |   943.5 ms | 449.9 ms |

  带终端、供应商、模型、平台或版本筛选的 7 天与 30 天查询为 1.1 到 65.6 毫秒。折算约每百万个汇总行 2.3 秒（按终端分组）到 3 秒（按模型分组），
  与上表的行数相乘即可估算别的规模；终端数、范围与每天用到的模型数都放大时，一次查询仍会同步占用事件循环这么久，
  默认的终端数上限 1 万台、一年范围的组合没有实测，需要时再评估。

### 用量汇总与明细保留

- **写入**：`POST /api/v1/client/usage` 的一个批次在一个事务里完成终端登记、明细写入与汇总累加，任何一步失败整批回滚。
  明细表按 `(终端, 事件标识)` 去重，按事件的 `revision` 决定是否覆盖：
  - 新事件：写入明细，并把它的贡献累加到所属汇总行，汇总行不存在则新建。
  - 更高的 `revision`：覆盖明细（其平台与版本沿用首次写入时的值），汇总里扣掉旧值、加上新值。事件的日期、供应商或模型变化使它换了汇总行时，
    旧汇总行扣减后请求数归零就删除，保证统计里不会出现请求数为零的分组。
  - 相同或更低的 `revision`：忽略，汇总不变。

  汇总行上的平台与版本，是该事件首次入库时所属终端的平台与版本，与分组、筛选原有的口径一致。

- **一致性**：汇总行的数值等于它对应的明细逐条累计的结果。保留期清理只删明细，汇总不变；删除终端分批进行，先删明细、后删汇总，
  中途失败时该终端的两处暂时不一致，重新执行同一删除即可补齐；其余写入都在同一事务里同时改两处。
  更新时找不到旧值所在的汇总行，说明汇总表被外部改动，此时写入以带有终端、事件标识与汇总键的错误失败并整批回滚，不静默补写。
- **明细保留期**：`HUB_USAGE_RETENTION_DAYS` 缺省为 `0`，不清理明细。设置为不小于 31 的整数后：
  - Hub 启动时立即清理一次，之后每小时一次：每批至多 500 行，删除 `started_at` 早于「当前时间减保留天数」的明细，批间让出事件循环；
    有删除时写一行信息日志（删除条数、截止时间、耗时），失败写错误日志并等下一轮重试。
  - 清理只删明细，不改汇总，统计结果不变。已清理的明细无法恢复；释放的页留给后续写入复用，数据库文件不会因此变小。
  - 保留期之外的事件不再接纳：上报里 `startedAt` 早于该截止时间的事件被忽略，响应仍然成功，客户端照常确认，
    并按终端合并写警告（同一终端 60 秒一条）。这类事件的明细可能已被清理，无法去重，接纳会让汇总重复累计。
- **删除终端**同时删除该终端的汇总行（规则见「持续控制、终端管理与消息推送」）。
- **迁移**：追加迁移创建 `usage_daily` 与它的三个索引，用一条语句从现有明细按同样的日界与六个维度汇总回填。
  明细表上原有的 `client_usage_started(started_at, terminal_id)` 保留，保留期清理按它定位过期明细；明细表不为统计另建索引，
  每次写入因此少维护几棵 B 树。回填读取并解析全部明细，耗时随明细行数线性增长，升级后的首次启动相应变慢（实测见「数据库」）。

### 概览与分享列表

- `GET /admin/api/overview` 的分享数量只做计数查询，不读取分享的 `rows_json` 与内容块（单条最大 32 MB）。
- 分享列表（`GET /admin/api/shares` 与 `share list`）只读取列表展示需要的列，同样不读取这两个大字段。
- 分享列表新增发布者 IP（`publisher_ip`）一列：它是 `shares` 行内的短文本列，列表仍是对 `status = 'confirmed'` 的单次查询加按确认时间排序，
  不增加语句，也不新建索引。耗时预算：100 条分享（正文与内容块合计约 74 MB）、40 万行用量的库上，单次 `listConfirmed()` 不超过 150 ms。
  超出预算时先查原因，不靠放宽预算通过。
- 实测（Windows 本机，`node:sqlite`；40 万行用量明细、100 条分享且每条都有发布者 IP，库约 412 MB；新旧语句在同一进程、同一数据上轮流执行 12 轮，整组重复 2 次）：

  | 项目                                             | 稳态中位数      | 稳态最大          |
  | ------------------------------------------------ | --------------- | ----------------- |
  | 旧语句（不含 `publisher_ip`）                    | 86.6 ～ 87.2 ms | 90.5 ～ 101.3 ms  |
  | 新语句（含 `publisher_ip`）                      | 85.3 ～ 87.5 ms | 92.7 ～ 100.9 ms  |
  | 对照：只读大字段之前的列，仍按确认时间排序       | 74.1 ～ 76.7 ms | 80.4 ～ 89.5 ms   |
  | `GET /admin/api/shares`（24 次，含路由与序列化） | 87.2 ～ 87.8 ms | 109.1 ～ 110.0 ms |

  执行计划为 `SCAN shares`、关联子查询走 `share_artifacts` 的覆盖索引、`USE TEMP B-TREE FOR ORDER BY`；事件循环延迟最大 110.5 ms，即单次同步查询的阻塞时间。
  基础耗时来自排序键 `confirmed_at` 排在 `rows_json` 之后，SQLite 要沿该字段的溢出页读到它，与本次新增列无关；`publisher_ip` 紧跟在已被读取的 `content_blocks_sha256` 之后，没有增加页读取，新增前后的差异在测量波动之内。

- **设备自助分享列表（`GET /api/v1/shares/mine`）**：用户请求可能高频翻页，不能每次扫描全表或读取 `rows_json` 溢出页。迁移 15 创建覆盖索引
  `shares_owner_mine(owner_id, status, confirmed_at DESC, id DESC, expires_at, code, title, access_mode, revoked_at, source_session_id)`；
  查询以 `(owner_id = ?, status = 'confirmed')` 等值匹配、`expires_at > ?` 过滤、按键集游标 `confirmed_at <= ? AND (confirmed_at < ? OR id < ?)` 按索引倒序取 `limit + 1` 行。
  `EXPLAIN QUERY PLAN` 必须命中 `SEARCH shares USING COVERING INDEX shares_owner_mine`，不得回表、不得扫描 `client_usage`、不得使用 `USE TEMP B-TREE FOR ORDER BY`。
  耗时预算：在 40 万行用量明细与 100 条大载荷分享（含 32 MB 级或大 `rows_json`）的库上，单次 `listByOwner()` 与 `GET /api/v1/shares/mine` 响应均不超过 10 ms，`listConfirmed()` 保持不超过 150 ms。
  管理列表、`PATCH`、`revoke`、`restore` 还需投影 `artifact_url_max_ttl_seconds`：列表在取到当前页后按页内 `share_id` 执行一次
  `SELECT DISTINCT share_id FROM share_artifacts WHERE share_id IN (...)` 批量查询附件存在性（命中 `share_artifacts(share_id, artifact_id)`
  主键覆盖索引，不做逐条 N+1 查询），单项响应复用同一投影；不读取附件描述和文件内容，不改变列表主查询的索引与耗时预算。
- 实测（Windows 本机，`node:sqlite`；300 台终端、40 万行 `client_usage` 与对应 `usage_daily`、100 条每条约 740 KB / 合计约 74 MB 的已确认分享，目标设备持有 50 条，库大小 186.4 MB）：
  - `EXPLAIN QUERY PLAN`（第 1 页）：`SEARCH shares USING COVERING INDEX shares_owner_mine (owner_id=? AND status=?)`；
    游标第 2 页：`SEARCH shares USING COVERING INDEX shares_owner_mine (owner_id=? AND status=? AND confirmed_at<?)`；均无 `USE TEMP B-TREE FOR ORDER BY` 或表扫描。

  | 项目                                       | 轮次 | 中位数    | p99       | 最大      |
  | ------------------------------------------ | ---- | --------- | --------- | --------- |
  | `ShareStore.listByOwner`（第 1 页）        | 24   | 0.119 ms  | 0.212 ms  | 0.212 ms  |
  | `ShareStore.listByOwner`（游标第 2 页）    | 24   | 0.124 ms  | 0.253 ms  | 0.253 ms  |
  | `GET /api/v1/shares/mine`（第 1 页）       | 24   | 0.927 ms  | 1.552 ms  | 1.552 ms  |
  | `GET /api/v1/shares/mine`（游标第 2 页）   | 24   | 0.969 ms  | 1.660 ms  | 1.660 ms  |
  | `PATCH /api/v1/shares/mine/:shareId`       | 24   | 2.376 ms  | 3.087 ms  | 3.087 ms  |
  | `POST /api/v1/shares/mine/:shareId/revoke` | 24   | 1.844 ms  | 2.403 ms  | 2.403 ms  |
  | `POST /api/v1/client/control/sync`         | 24   | 1.055 ms  | 1.897 ms  | 1.897 ms  |
  | `ShareStore.countConfirmed`                | 24   | 0.033 ms  | 0.239 ms  | 0.239 ms  |
  | `queryUsage`（近 7 天按终端）              | 12   | 0.665 ms  | 0.718 ms  | 0.718 ms  |
  | `ShareStore.listConfirmed`（100 条大分享） | 12   | 49.984 ms | 54.354 ms | 54.354 ms |
  | `GET /admin/api/shares`                    | 12   | 54.547 ms | 59.822 ms | 59.822 ms |

  同组 HTTP 压测窗口的事件循环延迟为均值 18.78 ms、p99 67.437 ms、最大 178.389 ms（峰值主要来自同窗内的 `GET /admin/api/shares` 同步列表查询）；`/shares/mine*` 全程在 1～3 ms 内返回。

### 管理页轮询

- 自动刷新的间隔不变。每个数据块只有在页面可见、且上一次请求已返回（成功或失败）时才发起下一次自动请求；
  页面隐藏期间不自动刷新，隐藏期间错过了刷新的，重新可见时立即补一次。手动刷新、单块重试与写入后的刷新不受此限制。
- 这样 Hub 变慢时请求不会按固定间隔继续叠加，后台标签页也不占用 Hub。

### 客户端写接口的限速与终端总数上限

- `POST /api/v1/client/control/sync` 与 `POST /api/v1/client/usage` 免登录（内网信任模型），任何一个异常客户端都能以任意速率登记终端、
  写入用量。因此对这两个接口按来源地址限速，并限制终端登记总数；其余接口不受影响。
- 限速使用令牌桶：每个来源地址一只桶，容量 `HUB_CLIENT_RATE_BURST`（默认 300），按 `HUB_CLIENT_RATE_PER_SECOND`（默认 100）每秒补充。
  来源地址取实际连接地址，与终端 IP 展示一致，不信任转发头；IPv4 映射的 IPv6 地址归一为 IPv4；取不到地址的请求共用一只桶。
  桶只保存在内存里，最多保留 10000 个来源，超出时先清理已回满的桶，仍超出则淘汰最久未访问的。
- 一个终端约每 10.3 秒一次控制同步、每 30 秒至多一次用量上报，合计约 0.13 次/秒，默认值可容纳约 700 台终端共用一个来源地址。
  经反向代理部署时所有终端的来源都是代理地址，应调高限额或设为 `0` 关闭限速。
- 超限返回 HTTP 429（错误信封 `code: 429`）并带 `Retry-After`（秒）；请求体不读取，也不写库。客户端把任何非 2xx 响应都当作失败：
  控制同步 10 秒后重试，用量上报在下一轮（30 秒后）重试，本地未确认的用量照常保留，所以限速只造成延迟，不丢数据，客户端无需改动。
- 终端总数上限：库内终端数达到 `HUB_MAX_TERMINALS`（默认 10000）后，拒绝**新**安装标识的登记（控制同步与用量上报都会登记终端），
  返回 HTTP 503（`code: 503`）；已登记终端的心跳与用量上报不受影响，管理员清理离线终端后自动恢复。
- 两类拒绝都不逐条写访问日志（异常客户端可能每秒重试几十次，逐条记录会冲掉其他日志），只计入运行状态里的非 2xx 数；
  同一来源（限速）或同一原因（总数上限）每 60 秒最多写一条警告，并附上这段时间被合并的次数。
- 本机 Windows 实测（压测客户端与 Hub 同机，Hub 为独立子进程、回环地址、临时数据目录）：
  - 正常车队：300 台终端共用一个来源地址、按真实节奏请求 30 秒，1171 到 1177 次请求全部 2xx，默认限速没有误伤。
  - 异常客户端（64 并发，每次请求都换新的安装标识）持续 10 秒：不保护时 13891 次全部成功，库内多出 13891 个终端，
    Hub 约占满一个核（CPU 10.1 秒），`/healthz` 探测 p50 40.5 ms、p99 83.8 ms；
    默认限速下 1298 次成功、29325 次返回 429，库内只多出 1298 个终端，写警告日志 1 行；
    只设终端总数上限 1000 时，库内终端数恰为 1000，24040 次返回 503，写警告日志 1 行。
  - 被拒绝的请求仍要经过 HTTP 处理，Hub 仍可被压到接近满核：限速下每个请求的平均 CPU 约从 0.73 ms 降到 0.28 ms，
    `/healthz` p50 降到 17.2 ms，但 p99 仍有 69.5 ms。这里的保护目标是限制写入量与日志量，防止数据库被垃圾终端撑大，
    不能替代网络层的限流；令牌桶单次判定约 0.1 到 0.2 微秒，可以忽略。

### 终端清理

- 删除或清理终端时，用量明细与按日汇总行各按每批 500 行分批删除、批间让出事件循环（规则见「持续控制、终端管理与消息推送」）。
- 分批的依据（本机 Windows 实测，当时还没有汇总表）：库内 13.7 万行用量，其中目标终端 1.67 万行，明细与其他终端按时间交错存放
  （与真实数据的分布一致），重复 6 轮：单事务一次删除，事件循环被占用 1.4 到 2.4 秒（另有一轮 5.1 秒）；分批删除总耗时 2.3 到 2.7 秒，
  事件循环单次停顿最长 0.21 到 0.46 秒，常规批次约 10 到 17 毫秒，约每两批出现一次 0.1 秒量级的停顿，来自 WAL 自动检查点的同步写入。
- 汇总行同样分批的依据：库内 40 万行明细、31.7 万个汇总行，数据库文件 540 MB；目标终端 1.70 万行明细与 4520 行汇总，两类行都与其他终端交错存放。
  测前对复制出的文件做一次检查点落盘：刚复制的文件还有大量脏页在系统缓存里，第一次 `fsync` 会把整份文件刷盘，使第一批多出 1 秒以上。
  汇总行留在删除终端行的最后一个事务里一次删除时，那次提交（含 WAL 检查点）占用事件循环约 1.0 到 1.2 秒（逐语句追踪两次），是整个清理里最长的一次，
  而删除这 4520 行本身只要 0.1 到 0.2 秒；改为分批后总耗时 8.8 到 9.2 秒（明细 34 批、汇总 10 批，最后一个事务约 10 毫秒），
  事件循环单次停顿最长 0.44 到 0.47 秒。库越大、行越分散，每批提交时的检查点越重：这个库上每批 0.22 到 0.49 秒，
  其中删除本身约 30 到 80 毫秒（在会回滚的事务里单独测得），其余来自检查点。
- 分批删除清理单个终端的总耗时比一次性删除长（库越大，每批提交时的检查点越重，总耗时增加越多），管理接口在全部删除完成后才返回；
  清理期间其他终端的心跳、用量上报和管理页请求不再被整体阻塞。检查点的停顿不随批大小减小而消失（实测每批 100、200、500 行的最长停顿相近），因此批大小固定为 500 行。
  另有一次独立测试出现过 1.6 秒的单次停顿，原因未查明，未能复现。

### 访问日志与运行状态

- 成功（2xx）的 `GET /healthz`、`POST /api/v1/client/control/sync` 与 `POST /api/v1/client/usage` 是终端按固定间隔发起的
  高频请求，不逐条写访问日志。其余请求，以及这三类请求的非 2xx 响应，仍逐条记录；唯一的例外是控制同步与用量上报被限速（429）
  或因终端数量上限被拒绝（503）的响应，只计数、不逐条记录，原因见「客户端写接口的限速与终端总数上限」。
- Hub 每 60 秒写一行运行状态：窗口内三类高频请求的成功数与非 2xx 数、其他请求数、正在等待的控制同步数、
  事件循环延迟（p99 与最大值，毫秒）、进程内存（RSS）、数据库文件与 WAL 文件大小。窗口内没有请求时也写一行，用来确认进程存活。
  事件循环延迟按 20 ms 采样并已扣除采样间隔；Windows 的系统时钟粒度约 15.6 ms，空闲进程在 Windows 上也会显示约 15 ms 的 p99
  （本机实测 15.7 ms），这是时钟底噪，不代表事件循环被阻塞。Linux 容器内的数值可直接用于判断。
- `compose.yaml` 为容器日志配置 `json-file` 驱动的轮转（单文件 20 MB，保留 5 个文件），日志不会无限增长占满磁盘。
- 用量批次校验失败返回 400 时，日志记录终端标识（请求体里能取到时）与校验失败原因，不记录事件内容，用于排查客户端用量不显示。

## 数据库

- `PRAGMA user_version` 记录结构版本，迁移只允许追加；数据库版本高于程序支持版本时拒绝启动。
- 迁移在事务内执行，失败回滚并关闭连接。
- 连接固定使用 `journal_mode=WAL`、`synchronous=NORMAL`、`foreign_keys=ON`、`busy_timeout=5000`。
  `synchronous=NORMAL` 下每次提交只追加 WAL，不再逐次 `fsync`，WAL 在检查点时才同步。Hub 的写入以终端心跳、
  用量上报为主，提交频繁，逐次 `fsync` 是单进程里最大的同步等待（本机 Windows 实测 3000 次心跳提交：
  均值由约 1.49 毫秒降到约 0.19 毫秒，中位数由 1.36 毫秒降到 0.12 毫秒；Linux 容器的 `fsync` 开销因磁盘而异）。
  代价限于整机断电或操作系统崩溃：尚未被系统写回磁盘的最近几次提交可能丢失（心跳、用量与管理改动），数据库本身保持一致，
  不会损坏。Hub 进程崩溃、被终止或容器重启时，已提交的数据不会丢失（本机强杀进程 12 轮、共 2.58 万次已报告提交，
  重开后无一丢失，完整性检查均为 ok；整机断电无法在本机复现，未实测）。
- 按日汇总表由追加迁移创建并回填，回填要读取并解析全部用量明细，升级后的首次启动随明细行数相应变慢（启动完成前不监听端口，
  终端与管理页的请求在这段时间内失败，下一轮自动重试）。本机 40 万行明细的实测（把同一份迁移前的库复制两份各测一次）：
  迁移 8.1 与 8.4 秒，进程内存峰值约 102 MB；数据库文件由 393 MB 增大到 540 MB（汇总表 47 MB，三个索引各约 33 MB），
  迁移期间 WAL 约 148 MB；共生成 31.7 万个汇总行，与「逐条解析明细、用另一套日界实现独立累计」的结果逐行一致，`PRAGMA quick_check` 为 ok。
  汇总表以完整主键存放，三个索引各再存一份主键列，体积与汇总表接近；能合并的明细越多，汇总行越少，体积与耗时越低。
  升级前按这个数据量需要预留约 300 MB 磁盘空间（文件增量约 147 MB，WAL 峰值约 148 MB），并先备份；数据库不能降级。
- Computer Use 兼容版本表只存已登记版本的记录，版本白名单与最低客户端/Electron 门槛由发布兼容表单一持有；表结构不再用 CHECK 重复枚举版本，新增版本不需要再改结构。升级迁移保留既有 0.6.5、0.6.6 记录。
- 数据库结构版本 15（只追加，不改写 1–14 历史迁移）：为 `shares` 表追加 `ttl_ms INTEGER`、`source_session_id TEXT`、`revoked_at INTEGER` 三列，并创建覆盖索引 `shares_owner_mine` 以支撑 `/api/v1/shares/mine` 键集分页查询；既有历史分享的这三列保持 `NULL`，不回填。

## 持续控制、终端管理与消息推送

用户明确要求内网终端管理。该能力仅登记安装 ID、连接 IP、OS/版本/架构、TCode 版本、上线/最后在线时间、
模型同步版本与必要的消息投递确认；不收集用户、工作区、会话、文件、提示词、模型内容或使用事件，遥测仍固定关闭。

- Hub 是配置、终端与消息事实的唯一所有者，状态存 SQLite；追加迁移，保留已有数据与接口。
- 模型配置变更与单调 revision 在同一事务提交。持久 Hub 实例 ID 区分新数据库；失败写入不递增 revision。
- `GET /api/v1/client/model-configs` 返回成功信封中的 `instanceId`、`revision` 与 `presets` 完整快照，
  使用 `Cache-Control: no-store`。旧 `GET /api/v1/client/provider-presets` 保留原响应形状供旧客户端使用。
- 终端只经同源控制接口同步自己的最小元信息、模型版本与消息确认；稳定安装 ID 本地保存，窗口复用同一安装身份。
- 控制同步与用量上报按来源地址限速，终端登记总数有上限，超限分别返回 429 与 503，规则与默认值见「性能与资源预算」。
- `POST /api/v1/client/control/sync` 返回 Hub 身份、模型版本/完整受管快照、应收消息与必要的登记信息。
  首轮立即返回；随后请求允许最多 10 秒有界等待，模型提交或消息发送会唤醒等待请求；后台失败最多 10 秒静默重试。
  请求包含 `terminal` 元信息、`acknowledgedMessageIds`（最多 100 个）及 `waitMs`（0–10000，默认 0）。
  响应为成功信封中的 `modelVersion`、`models`、`messages`、`terminalId` 与 `serverTime`：
  客户端确认的实例/版本与 Hub 相同时 `models` 为 `null`，否则为完整版本快照，空数组也须下发以表达删除。
  所有响应禁止缓存；请求体最多 32 KiB。非法输入不登记终端也不确认消息；凭据不匹配返回 403。
  没有变化时等待至有界截止时间；只为消息实际收件人提前结束等待。请求取消或 Hub 停止时清理等待资源。
- 在线指近期成功连接的客户端；管理页显示最后在线时间与模型同步版本。IP 采用实际连接地址，默认不信任转发头。
- 在线窗口为最近 45 秒成功同步；首次连接时间不随重启或重复心跳改写。每个安装保存随机 ID 与随机能力凭据，
  Hub 只保存凭据摘要；既有终端的元信息和消息确认只接受匹配凭据，管理列表永不返回该摘要或凭据。
- 消息由管理员填写标题、纯文本正文、有效期和指定/全部收件人；发送时冻结当前登记的收件人，支持离线补收。
  稳定消息 ID、投递序号、客户端持久确认保证重试、重连与窗口变化不重复呈现；过期后不补收。
  客户端收件箱保留已经收到的消息，有效期过后（到期时刻本身视为已过期）在列表与正文处标注“已过期”，
  不删除，也不改变已读状态与未读计数。
- 发布请求携带稳定请求 ID；同一请求重试返回同一消息及原收件人集合，内容变化返回 409。
  标题最多 120 字符，正文最多 4000 字符，有效期不超过 30 天；空收件人和不存在的指定终端不能发布。
  收件人确认只更新自己的投递记录，重复确认幂等，不能确认其他终端的消息。
- 消息不执行任意命令、脚本或链接，不改变 task/session admission、owner/lease 或运行时队列。
- 管理接口继续受已有令牌与 CSRF 守卫保护；消息/终端信息不成为新的审计或互联网数据上报通道。
  `GET /admin/api/terminals` 返回最小终端列表与当前模型版本；`GET /admin/api/messages` 返回最近 200 条发布记录与确认计数；
  `POST /admin/api/messages` 发布上述纯文本消息。同样适用未登录拒绝、管理台关闭 404 和 Cookie 写请求守卫。
- **终端删除与清理**：`POST /admin/api/terminals/delete` 请求体 `{ ids, dryRun? }`（1–200 个安装标识）；
  `POST /admin/api/terminals/cleanup` 请求体 `{ offlineDays, dryRun? }`（整数 1–3650），选中 `last_seen_at`
  早于「当前时间减去天数」的终端。两者都在成功信封里返回 `{ dryRun, terminals, usageRecords, deliveries }`：
  将要（`dryRun: true`）或实际删除的终端数、其用量明细条数与消息送达记录条数；`dryRun` 只统计，不写库。
  - 删除按终端逐个进行：先分批删除该终端的用量明细，再分批删除它的按日汇总行，每批至多 500 行，一批一个事务，批与批之间让出事件循环，
    心跳、用量上报与管理页请求可以在批间得到处理，不会因为清理一个有几万行用量的终端而同步阻塞数秒
    （清理前后的实测见「性能与资源预算」）。终端行最后删除：两类行删完后，在一个事务里删除批间新到的残留明细、残留汇总行和终端行，
    因此中途失败或进程退出只会留下「明细或汇总变少的终端」，不会留下没有终端的明细与汇总；重新执行同一删除或清理即可继续，不需要其他修复。
  - 先删明细、后删汇总：中途退出时，汇总至多多出已删明细对应的历史，不会出现「明细还在、汇总已被删」的状态
    （该状态下同一事件的更高 revision 会因找不到汇总行而写入失败）。进程在两步之间退出后，若该终端恢复上线并更新了已被删明细的事件，
    这些事件会被当作新事件在汇总里再累加一次；终端重新离线后执行同一删除，会连同这部分一起清除。
  - 消息送达记录由外键级联删除，消息本身保留，其「已确认 x / y」随收件人减少而变化。
  - 同一时刻只执行一个删除或清理，后到的请求排队等待，避免两次清理交错；接口在全部删除完成后才返回，
    返回的数量取开始时的统计。选中的终端在开始时一次确定，批间恢复心跳的终端仍会被删除，并在下一次心跳重新登记为新终端。
  - 在线终端（最近 45 秒有心跳）不能删除：`delete` 的 `ids` 含在线终端时返回 409 且不删除任何数据，
    该检查只在开始时做一次；`cleanup` 的阈值天然排除在线终端。`ids` 里不存在的标识跳过，不报错。
  - 删除不可恢复。仍在运行的客户端会在下一次心跳重新登记为新终端，并补传本地仍保留的用量；
    因重装或多个配置目录而遗留、不会再连接的旧安装标识，删除后其用量明细与按日汇总同时消失，统计里不再包含这些终端的历史。
  - 终端表中同一安装标识始终只有一行（主键加 upsert）；同一台机器出现多行，是因为它持有多个安装标识
    （各配置目录各有一份标识文件），Hub 不按 IP 合并，也不据此删除。

## 官方插件镜像与可视化管理

管理台的交互与布局以 `admin-web/admin-ux.spec.md` 为准：固定中文、亮色，以业务选择表单代替通用配置树。
历史英文／深色偏好忽略；全部管理页、弹窗和真实客户端流程重新验收。接口和存储兼容约定保留。

- Hub 增加管理员可开启的官方插件镜像，默认关闭；关闭时不得请求官方目录、zip 或媒体。
- 开启后仅从已核实的官方 HTTPS 源获取目录和制品；限制主机/路径、重定向、大小、并发与超时，拒绝任意代理 URL。
- zip 下载验证官方 sha256，并复用既有解压路径、条目数、大小、清单校验；成功后原子发布本地缓存。
- 客户端目录、下载与图片 URL 全部指向 Hub；客户端不直接访问官方 CDN/GitHub。不恢复官方账号、OAuth、套餐或官方 MCP。
- 上游失联沿用最后校验通过的缓存，Hub 失联沿用客户端缓存；不能把下载代理当作远端插件服务或账号权益代理。
- 镜像唯一所有者为 Hub 的 `OfficialPluginMirror`；开关、最后成功目录和刷新时间保存在 SettingsStore，包与媒体按哈希存于数据目录。
  `GET/PUT /admin/api/plugin-mirror` 查询或设置显式布尔开关；`POST /admin/api/plugin-mirror/refresh` 手动刷新，管理鉴权与 CSRF 规则不变。
  启用只登记开关，不隐式刷新；管理员显式刷新后目录立即可用。目录源固定为
  `https://cdn-zcode.z.ai/zcode/official-plugin/marketplace.json`，仅接受同源 `/zcode/official-plugin/plugins/<name>/<version>/plugin.zip` 的 SHA-256 制品。
  目录最大 2 MiB、最多 1000 条；付费账号专属条目不发布，因为镜像不代理账号权益。无法镜像的外部图片省略，不能原样交给客户端。
- 本地发布插件优先，同名官方条目不覆盖本地记录。官方条目独立缓存，管理页分别标注来源；下架官方条目只改变本地可见状态，刷新不能自动恢复被管理员下架的条目。
  下载只接受已登记的名称和哈希，通过 Hub 固定路径获取；并发请求同制品只下载一次，全局下载最多 2 个。没有任意 URL 代理接口。
  关闭开关取消正在进行的请求、阻止提交与新外联，但保留已有文件；已校验包可按原哈希取回，目录不再列出官方条目。
- zip 最大 100 MiB、媒体最大 5 MiB；联网至完整响应体的预算分别为 60 秒、10 秒，目录 10 秒；禁跟随重定向。
  校验 SHA-256、清单名称/版本、解压路径与大小后原子发布。失败不替换缓存、不生成可安装的未校验包。
  官方包允许其原有 `.zcode-plugin` 清单标记，仅作为 ZCode 来源兼容，不恢复账号或官方网络调用。
  媒体只允许同源官方 assets 的 PNG/JPEG/WebP/ICO，不代理 SVG/HTML；客户端所有媒体与包路径都指向 Hub，媒体故障退回文字展示。
  客户端从宿主注入端口读取当前 Hub 端点；HTTP 图片仅接受同源的规范哈希缓存路径，不据任意私有 IP 放宽图片策略。
- 配置页列出当前客户端确实消费的键、用途、默认值及生效时机；已下线/不消费的键不得伪装为有效开关。
- 场景页使用 `draft-suggestion`、`scheduled-task` 的实际消费结构，提供可视化条目、语言内容、调度/默认引用与预览。
- 模型配置页展示连接凭据、模型能力参数和受管同步规则。
- 配置、场景默认通过真实业务表单编辑；JSON 只用于文件导入/导出，不要求管理员手写。
- 所有管理页固定中文和亮色，适配桌面与手机；旧语言／主题偏好不再生效。详细规则见 `admin-web/admin-ux.spec.md`。
- 当前客户端确实消费的配置为 `desktopContextPrompt`（`enabled` 开关与可选 `config_version`，桌面端按最长一小时缓存刷新）
  与 `pluginStoreOrder`（公共市场目录顺序，客户端在打开市场或手动刷新时读取，见 `client-configuration-scope.spec.md`）。配置页展示用途、默认值和生效时机。
  历史其他键保留导入/导出兼容但明确标为“当前客户端未消费”；不能将账号或闲时配置描述为可用功能。
  `desktopContextPrompt` 写入必须包含布尔 enabled，config_version 如存在须为有限长度文本，校验先于写入；既有错误值仍可删除恢复默认。
- 导入文件校验对象保留键、有限数字和嵌套深度，失败保留未保存草稿。配置导入走 `PUT /admin/api/config`，
  请求体 `{ overrides }`；复用 ClientConfigStore 校验所有字段后原子合并，不删除未包含项。
  单项与批量配置写入均为最后接受的写入生效，没有版本锁。
- 场景提供“首页建议提示词”和“定时任务”两种有效模板的快捷创建，用户只填写中文标题／提示词、选择图标和调度。
  namespace、scene、条目 ID 和 cn/en 协议结构自动维护，复杂旧调度和其它语言内容保留。
  首页预览不发送消息；定时模板仅预填创建表单，不自动创建或执行任务。已下线闲时动作不可通过编辑器重新配置。
  已知场景的条目 ID 必须唯一、默认引用必须存在；定时任务每个提示词必须引用同一五段可视化 cron 表达式，两种语言不能给出不同调度。
  客户端对 scene 名取首项，因此管理写入拒绝跨 namespace 重复的这两种已知 scene，避免保存后效果不确定；未知历史场景保持兼容并说明未被当前客户端消费。
  可视化单条保存使用 `POST /admin/api/scenes/item`，携带目标 scene、原身份（新建为 null）与已读 updated_at（新建为 null）；
  ScenesStore 在事务内核对原版本、目标身份冲突与当前场景的有效引用，只修改该条，updated_at 单调递增。
  冲突返回 409 并保留草稿；结构校验返回 400，存储等未预期故障返回通用 500，不把内部故障误报为草稿错误；删除使用 `DELETE /admin/api/scenes/:namespace/:scene` 与已读版本核对。
  文件整体导入仍走原 replaceAll，并明确预览与确认整体替换，不将单条编辑变成旧列表的整体覆盖。
- 终端页使用可搜索、可按在线状态、系统与架构筛选的多选表格，列出 IP、系统/架构、TCode 版本、安装 ID、首次/最后在线和同步状态；
  不要求手写筛选条件。消息页用选项切换指定/全部终端、勾选收件人、选择有效期、输入标题和纯文本正文。
  发布前预览实际内容、收件人数和到期时间；网络失败时保留同一发布请求便于幂等重试，内容变化才使用新请求 ID。
  等待发布响应期间禁用发送与关闭，包括原生 Esc 关闭，避免隐藏预览后无法继续重试；响应结束后恢复取消/重试。
  未填写内容或未选收件人时不能发布。页面以接收确认计数呈现投递状态，不把接收确认描述为用户已阅读。

# 0.0.10 功能变更

模型目录发布功能退役：移除管理页、管理接口、CLI 命令、概览计数与自动下发的远端目录地址；客户端改为只用客户端内置规则及受管模型参数。旧数据不自动删除但不再参与运行。思考深度、输出限制、图片上限等继续在具体受管模型配置。

新增独立技能市场，协议与验收见 `offline-skills.spec.md`，分阶段计划见 `../../docs/release-010-plan.md`。个人模型密钥不进入 Hub。

## 工作流分享内容兼容

分享能力新增可选 content_block_versions，当前支持 workflow 2 与 tool-presentation 1；版本 1 工作流仍可读取。确认请求的 projection 可包含至多 200 个经过共享公开 schema 校验的 content_blocks；块引用的 resource_ids 必须属于已上传附件，fallback_row_id 必须指向本次 rows，并保留可由旧客户端显示的文字摘要。

有块时 integrity.content_blocks_sha256 必填且与原始数组一致；无块时不写该字段。Hub 使用追加 SQLite 迁移保存块原文和摘要，旧行默认空，不改既有 rows、附件集合与整包摘要规则。预览与导入原样回显块和摘要。Hub 不执行工作流、不签发运行授权，不读取块中的宿主路径或外部地址。非法结构、悬空引用、预算超限和摘要不符均拒绝确认；不得丢弃字段后计算出看似正确的摘要。
