# TCode Hub 行为规格

TCode Hub 是部署在内网的单进程服务，向 TCode 客户端提供原本由官方云端承担的能力。
客户端只需把服务端点指向 Hub，官方账号、套餐、额度、闲时任务等商业能力不在范围内。

## 运行形态

- 单进程 HTTP 服务（Hono + `@hono/node-server`），数据库为 `node:sqlite`（WAL），运行时要求 Node 24。
- 发行物是 `dist/hub.mjs` 单文件 bundle，依赖全部内联，镜像内不需要 `node_modules`。
- 管理操作有两个入口：容器内 CLI（`node hub.mjs <命令>`），以及默认关闭的网页管理台
  （设置 `HUB_ADMIN_TOKEN` 后启用，见「管理界面与管理接口」）。二者共用同一套存储与校验逻辑。
- 客户端可访问的接口（配置、场景、推荐模型配置、更新源、插件市场、模型目录、分享）全部免登录（内网信任模型）；
  只有 `/admin` 与 `/admin/api/*` 需要管理令牌。

### 环境变量

| 变量                              | 默认值                     | 说明                                                                         |
| --------------------------------- | -------------------------- | ---------------------------------------------------------------------------- |
| `HUB_HOST`                        | `0.0.0.0`                  | 监听地址                                                                     |
| `HUB_PORT`                        | `51234`                    | 监听端口                                                                     |
| `HUB_DATA_DIR`                    | `./data`（镜像内 `/data`） | 唯一数据根目录                                                               |
| `HUB_PUBLIC_URL`                  | 空                         | 对外地址（反向代理/域名场景）；为空时按请求 Host 与 `X-Forwarded-Proto` 推导 |
| `HUB_WEB_DIR`                     | `<hub.mjs 所在目录>/web`   | 分享落地页构建产物目录                                                       |
| `HUB_SHARE_TTL_DAYS`              | `30`                       | 分享有效期（天）                                                             |
| `HUB_SHARE_MAX_ROWS`              | `20000`                    | 单次分享最大 rows 数                                                         |
| `HUB_SHARE_MAX_PAYLOAD_MB`        | `32`                       | rows 载荷上限                                                                |
| `HUB_SHARE_MAX_ARTIFACTS`         | `50`                       | 单次分享最大附件数                                                           |
| `HUB_SHARE_MAX_ARTIFACT_MB`       | `32`                       | 单个附件上限                                                                 |
| `HUB_SHARE_MAX_TOTAL_ARTIFACT_MB` | `128`                      | 附件总大小上限                                                               |
| `HUB_ADMIN_TOKEN`                 | 空                         | 管理令牌；为空时关闭网页管理台与管理接口，设置后至少 16 个字符               |
| `HUB_ADMIN_WEB_DIR`               | `<hub.mjs 所在目录>/admin` | 管理页构建产物目录                                                           |
| `HUB_ADMIN_MAX_UPLOAD_MB`         | `2048`                     | 管理界面单次上传（更新源文件、插件包）的大小上限                             |

非法取值（非正数、非法 URL、过短的管理令牌）在启动时直接报错，不回退默认值。

### 数据目录布局

```
<HUB_DATA_DIR>/
  hub.sqlite     配置、场景模板、推荐模型配置、插件索引、分享元数据
  static/        静态根目录：更新源、远程运行时资产、内置模型目录发布文件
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

## HTTP 接口

### `GET /healthz`

返回 `{ "status": "ok", "service": "tcode-hub" }`。

### `GET /api/v1/client/configs`

查询参数 `app_version`、`platform` 被接受但不参与决策。响应 `data.configs`：

- `desktopContextPrompt`：默认 `{ "enabled": true, "config_version": "hub" }`。
- 管理员经 `config set` 写入的任意键，覆盖同名默认值。
- 已发布内置模型目录时追加 `builtin_provider_config_json`，值为 `<对外地址>/zcode/builtin/release.json`。
- 不下发 `rendererActionTrace`（客户端据此视为未启用）。

### `GET /api/v1/client/scenes`

返回 `scenes import` 导入的场景模板数组，按 `namespace`、`scene` 排序；未导入时为空数组。

### `GET /api/v1/client/provider-presets`

返回管理员登记的推荐模型配置，见「推荐模型配置」。响应 `data.presets` 为数组，按创建先后排序，未登记时为空数组；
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

Hub 托管管理员发布的插件包，客户端把它当作默认登记的第二个市场（id 固定为 `tcode-hub`），
用户无需手工添加市场源即可在插件商店的「公开」分段看到并安装这些插件。

- `GET /marketplace/marketplace.json`：Claude 兼容的市场清单，`name` 固定为 `tcode-hub`，
  `Cache-Control: no-cache`。每个插件条目由发布时读取的插件清单生成：
  `name`、`version`、`description`、`author`、`homepage`、`tags`（来自 `keywords`）、`category`，
  以及 `source`：`{ "source": "url", "type": "zip", "url": "<对外地址>/marketplace/plugins/<名称>/<sha256>.zip", "sha256": "<64 位十六进制>" }`；
  发布时指定了压缩包内子目录则追加 `path`。清单不含 `icon`（内网站点为 http，客户端只加载 https 图标），
  商店使用默认图标。
- `GET|HEAD /marketplace/plugins/<名称>/<sha256>.zip`：只提供数据库中登记的当前版本；
  文件内容按 sha256 寻址，因此 `Cache-Control: public, max-age=31536000, immutable`。
  名称或哈希格式非法返回 400，未登记返回 404。
- 客户端下载 zip 后按清单中的 `sha256` 校验；Hub 侧发布时计算该值，客户端拒绝任何不匹配的包。
- 客户端打开商店时按需刷新清单（缓存超过 1 分钟才请求）。同名插件被替换或下架后，旧包地址立即失效，
  仍持有旧清单的客户端在下一次刷新前安装会得到 404，刷新后恢复；这是内容寻址下有意的取舍，不保留历史版本。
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
- 插件名以清单中的 `name` 为准，同名再次发布即替换为新包并删除旧包文件。

### 内置模型目录

客户端安装包自带内置模型目录（模型厂商模板与模型能力规则）。管理员可经 Hub 下发新的目录，
客户端后台刷新时下载并在本机生效，无需重装；典型用途是加入内网自建模型的服务模板。

- 发布（`catalog publish`）：文件必须是客户端目录格式（`schemaVersion: 1`，含 `revision` 与
  `config.providerConfigRules` / `config.modelConfigRules`）。发布时使用与客户端相同的解码器校验，
  客户端会拒绝的内容（格式错误、字段缺失、已下线的内置 Provider 等）在发布时同样被拒绝，并指出出错的字段路径。
- 存放：规范化后写入 `static/zcode/builtin/release.json`（先写临时文件再重命名），
  `GET|HEAD /zcode/builtin/release.json` 按静态文件规则提供。
- 下发：已发布时 `GET /api/v1/client/configs` 追加 `builtin_provider_config_json`；
  取消发布后不再下发，客户端继续使用自身已有目录。
- revision 规则：客户端只应用 revision 高于自身已有目录（安装包内置或此前已应用）的版本，
  因此发布的 revision 必须高于客户端内置版本并逐次递增。Hub 拒绝低于已发布版本的目录，
  也拒绝 revision 相同但内容不同的目录；revision 与内容都相同视为无变化。
  已被客户端应用的 revision 无法靠回退撤销，只能发布更高的 revision 覆盖。
- 客户端下载约束：目录地址必须是 HTTPS，或与客户端服务端点同源（端点即 Hub 自身，允许 http）；
  带用户名或密码的地址、与端点不同源的 http 地址一律拒绝。下载不带凭据、不跟随重定向，
  响应体上限 10 MB，两次请求合计限时 20 秒。因此 `HUB_PUBLIC_URL` 必须与客户端配置的服务端点同源，
  否则客户端拒绝下载。
- 已发布文件被手工改坏时，`catalog show` 与 `doctor` 标记为「已发布但无法解析」，重新发布直接覆盖。

### 推荐模型配置

管理员登记内网模型服务（接口地址、协议、模型、可选 Key），客户端在**首次运行且本机没有任何供应商**时
读取并为本机创建对应供应商，新装机器无需手工填写即可使用。与「内置模型目录」的区别：目录是供用户在下拉里选择的
供应商模板，不含 Key，也不会自动创建；推荐模型配置只服务于首次运行的自动配置。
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

- 排序：按创建先后。第一项是客户端首次自动配置时验证连通性的供应商，其默认模型成为客户端的默认模型。
- 数据库结构版本 4 新增 `provider_presets` 表，`name` 上有不区分英文字母大小写的唯一索引。
- **API Key 明文下发的风险**：客户端接口免登录，知道 Hub 地址的任何内网主机都能读到下发的 Key，Key 也以明文存放在
  SQLite 中，备份 `data/` 即带走 Key。因此只应填写允许内网全体使用者共用的 Key（建议专用、限额、可随时吊销），
  不要填写个人或高权限 Key；模型服务无需鉴权时留空即可。管理接口与管理页不回显 Key：列表只返回 `hasApiKey` 与
  `apiKeyHint`（Key 不少于 12 个字符时为 `••••` 加末 4 位，否则只有 `••••`）；编辑时 `apiKey` 缺省表示保持原值。
  管理页在 Key 输入处给出同样的警告。
- 客户端处理约定（详见客户端的欢迎页规格）：3 秒内没有得到合法响应即视为不可用并回到手工配置；
  旧版 Hub 没有该接口（404）视为未登记；响应格式由 `test/providerPresetsClientContract.test.ts` 用真实客户端代码固定。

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

**接口**（错误信封的 `code` 沿用客户端已知业务码，HTTP 状态见下表）

| 接口                                                | 令牌 | 说明                                                                                      |
| --------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------- |
| `GET /shares/capabilities`                          | 必需 | 返回 `ttl_ms`、各项上限、`schema_version: 1`、三种 `access_modes` 与允许的附件类型        |
| `POST /shares/preparations`                         | 必需 | 以 `client_request_id` 幂等创建发布准备；同请求重放返回同一准备，已确认则直接返回分享记录 |
| `POST /shares/preparations/{id}/artifacts`          | 必需 | `multipart/form-data`（`descriptor` JSON + `file`）上传单个附件                           |
| `POST /shares/preparations/{id}/confirm`            | 必需 | 提交投影并完成发布，返回 `share_code`、`share_url`、`access_mode`、`expires_at`           |
| `GET /shares/{code}/preview`                        | 可选 | 预览：`rows`、附件描述（含限时下载地址）、完整性摘要                                      |
| `POST /shares/{code}/continuation`                  | 可选 | 导入：与预览同形，另含 `import_grant_id`，附件下载地址与导入授权同寿命                    |
| `GET /shares/{code}/artifacts/{artifactId}?exp&sig` | 无   | 凭签名下载附件字节                                                                        |

- `share_url` 形如 `<对外地址>/cn/share/<code>`，分享码为 128 位随机数的 base64url。
- 准备阶段 24 小时内未确认即过期清理；确认后有效期为 `ttl_ms`。
- 发布顺序与校验：
  - 准备请求：`schema_version` 不高于 1，`artifact_count` 不超过上限；
  - 上传：`descriptor` 的类型/扩展名/MIME 必须落在允许表内，字节数与 SHA-256 必须与描述一致，
    单个附件与总量不超过上限，同一附件 ID 重传视为覆盖；
  - 确认：必须携带披露确认；已上传附件数必须等于声明数量；
    `payload_sha256`（对整个确认请求体做规范化 JSON 的 SHA-256）、`projection_sha256`、
    `artifact_set_sha256`（按附件 ID 排序后的描述集合）必须与实际内容一致；重复确认返回同一分享记录。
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

已过期的分享返回 410（3212），删除后返回 404（3211）。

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

不使用的业务码：3002（Hub 不做限流）、3200（功能不可停用）、3207（Hub 不解析投影结构）、
3215（Hub 不做内容安全扫描，`safety_status` 恒为 `not_scanned`，确认同步完成）。

**附件下载与签名**

- 下载地址为 `<对外地址>/api/v1/shares/<code>/artifacts/<附件ID>?exp=<毫秒时间戳>&sig=<签名>`，
  `sig` 是以 Hub 私有密钥对 `code`、附件 ID、`exp` 做 HMAC-SHA256 的 base64url；
  密钥首次使用时随机生成并保存在数据库 `settings` 中。预览地址有效期 1 小时，导入地址与 `import_grant_expires_at` 一致。
- 响应带精确的 `Content-Length`、与描述一致的 `Content-Type`、`X-Content-Type-Options: nosniff`、
  `Content-Security-Policy: sandbox`（阻止直接打开 HTML 附件时执行脚本）与 `Cache-Control: no-store`。
- 签名无效、过期返回 403；分享被删除后地址随之失效（404）。

**过期与清理**

- Hub 启动时及此后每小时清理一次：删除已过期的分享与超时未确认的准备，并删除其附件目录。
- 附件按 `shares/<分享ID>/<附件ID 的 SHA-256>` 存放。
- 管理员可用 `share list` / `share revoke` / `share gc`（或网页管理台的对应功能）手工查看、撤销与清理。

## 管理界面与管理接口

网页管理台把原本只能在容器内用 CLI 完成的运维操作搬到浏览器里，并新增更新源文件的上传与删除。
它是可选功能，与 CLI 共用同一套存储与校验逻辑（发布插件、发布模型目录、场景解析、分享撤销等只有一份实现），
两个入口的结果互相可见；管理台没有自己的业务数据。

**状态所有者**：业务数据仍归 SQLite（配置、场景、插件索引、分享元数据）与数据目录下的文件（更新源、插件包、
模型目录发布文件）；管理会话只存在于 Hub 进程内存，是管理台唯一新增的状态。

### 启用与访问控制

- 未设置 `HUB_ADMIN_TOKEN`（或去除首尾空白后为空）时功能关闭：`/admin` 与 `/admin/*` 的任何方法都返回 404，
  与不存在的路径无区别，Hub 行为与不带该功能时一致。
- 令牌去除首尾空白后至少 16 个字符，过短在启动时报错，不回退为关闭。建议用 `openssl rand -hex 24` 生成。
- `/admin/api/*`（登录接口除外）需要凭据。管理页的入口页与静态资源不含任何数据，无需凭据即可加载，
  以便显示登录界面。客户端可访问的接口不受影响。
- 凭据二选一：
  - 会话 Cookie：`POST /admin/api/session` 提交令牌，成功后签发随机会话标识，写入 `hub_admin_session`
    （`HttpOnly`、`SameSite=Strict`、`Path=/admin`，请求经 https 到达时加 `Secure`），有效期 8 小时。
    会话只在内存中，重启 Hub 或 `DELETE /admin/api/session` 后失效；最多保留 32 个会话，超出时淘汰最早的。
  - `Authorization: Bearer <令牌>`：供脚本调用，逐请求校验，不产生会话。
- 令牌比较对两侧先做 SHA-256 再用 `timingSafeEqual`，比较耗时与内容无关。
- 防暴力破解：登录失败固定延迟 400 ms 再响应；所有来源合计 60 秒内失败达到 10 次后，登录接口返回 429
  并带 `Retry-After`，直到窗口滑出。Hub 不按来源地址区分（容器网络后的地址不可靠），因此持续的错误尝试会暂时拦住
  正常登录，但不影响客户端接口。
- 跨站防护：以 Cookie 为凭据的 `POST`/`PUT`/`DELETE` 必须带请求头 `X-Hub-Admin: 1`，且请求若带 `Origin`，
  其主机必须是请求自身的 `Host`、反向代理声明的 `X-Forwarded-Host` 或 `HUB_PUBLIC_URL` 的主机之一，
  否则返回 403；Bearer 凭据不受此限。
- `/admin/api/*` 响应一律 `Cache-Control: no-store`；管理页入口带 `Content-Security-Policy`
  （`default-src 'self'; img-src 'self' data:; frame-ancestors 'none'`）、`X-Content-Type-Options: nosniff`
  与 `Referrer-Policy: no-referrer`。
- 令牌、会话标识与上传内容不进入日志；访问日志格式不变（方法、路径、状态码、耗时）。
- 传输安全：内网默认是 http，令牌与会话 Cookie 明文经过网络，同网段可被嗅探。需要防嗅探时在前面放 TLS 反向代理
  并设置 `HUB_PUBLIC_URL`，或只在受信任网络内使用。
- 不提供使用统计、访问审计、登录历史或操作日志接口。

### 管理页

- 位置：`HUB_ADMIN_WEB_DIR` 下的 React 单页应用（源码 `apps/tcode-hub/admin-web`，构建产物 `dist/admin`）。
  `GET|HEAD /admin` 与不带扩展名的 `/admin/*` 返回入口页（`no-cache`），`/admin/assets/*` 带哈希资源
  `immutable`；目录不存在时页面路由返回 404「管理页未部署」，`/admin/api/*` 不受影响。
- 构建产物只引用同源资源：`build:web` 的外部主机资源扫描同时覆盖 `dist/admin`，发现引用即构建失败。
- 界面语言为中文与英文，默认中文，可在界面切换并记住；支持明暗主题；视觉遵循仓库 `DESIGN.md`。
- 页面：概览、客户端配置、场景模板、推荐模型、插件、模型目录、分享、更新源文件。

### 管理接口

前缀 `/admin/api`。成功信封与错误信封沿用通用约定，错误信封的 `code` 等于 HTTP 状态码。
除 `POST /session` 外都需要凭据；未携带或无效返回 401。

| 接口                            | 说明                                                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /session`                 | 请求体 `{ "token": "..." }`，成功 200 并设置 Cookie；令牌错误 401；失败过多 429                                                                                                                                       |
| `GET /session`                  | 会话有效返回 `{ "authenticated": true }`，否则 401（管理页据此决定是否显示登录）                                                                                                                                      |
| `DELETE /session`               | 使当前会话失效                                                                                                                                                                                                        |
| `GET /overview`                 | 数据目录与更新源目录、数据库路径与结构版本、Node 版本与运行时长、场景/推荐模型配置/插件/分享/配置覆盖项数量、模型目录状态、更新源根目录下的元数据文件名、分享落地页与管理页是否已部署、单次上传上限、`HUB_PUBLIC_URL` |
| `GET /config`                   | `{ "defaults": {...}, "overrides": {...} }`：Hub 内置默认值与管理员覆盖项                                                                                                                                             |
| `PUT /config/{键}`              | 请求体 `{ "value": <任意 JSON> }`，写入覆盖项；键须匹配 `^[A-Za-z][A-Za-z0-9_.-]{0,127}$`，缺少 `value` 返回 400                                                                                                      |
| `DELETE /config/{键}`           | 移除覆盖项，恢复默认值                                                                                                                                                                                                |
| `GET /scenes`                   | 场景模板列表（含创建/更新时间）                                                                                                                                                                                       |
| `PUT /scenes`                   | 请求体为场景数组或官方接口响应形状 `{ "data": [...] }`，整体替换；格式非法或 `namespace` + `scene` 重复返回 400 且原有场景不变                                                                                        |
| `GET /provider-presets`         | 推荐模型配置列表：`id`、`name`、`apiType`、`baseUrl`、`modelIds`、`defaultModelId`、`hasApiKey`、`apiKeyHint`、创建/更新时间；不含 Key 明文                                                                           |
| `POST /provider-presets`        | 请求体 `{ name, apiType, baseUrl, modelIds, defaultModelId?, apiKey? }`，返回 `{ preset }`；字段非法 400，名称重复 409                                                                                                |
| `PUT /provider-presets/{id}`    | 字段同上，整体替换；`apiKey` 缺省保持原值、`null` 清除、字符串设置新值；不存在 404，名称与其它配置重复 409                                                                                                            |
| `DELETE /provider-presets/{id}` | 删除；不存在返回 404                                                                                                                                                                                                  |
| `GET /plugins`                  | 已发布插件：名称、版本、分类、大小、sha256、压缩包内目录、发布/更新时间、清单展示字段                                                                                                                                 |
| `POST /plugins?path=&category=` | 请求体为 zip 字节（`Content-Type: application/zip`），校验规则与 `plugin add` 一致；校验失败 400 并给出原因                                                                                                           |
| `DELETE /plugins/{名称}`        | 下架并删除包文件；未发布返回 404                                                                                                                                                                                      |
| `GET /catalog`                  | 模型目录状态 `data.kind`：`missing`、`invalid`（附 `reason`）或 `published`（附 `catalog`：revision、模板、供应商、模型规则数、大小、更新时间）                                                                       |
| `PUT /catalog`                  | 请求体为目录 JSON 文本（≤10 MB），规则与 `catalog publish` 一致；格式错误 400，revision 回退或同 revision 内容不同 409                                                                                                |
| `DELETE /catalog`               | 取消发布；未发布返回 404                                                                                                                                                                                              |
| `GET /shares`                   | 有效分享：分享码、标题、模式、附件数、创建与过期时间、所有者摘要前缀（仅前 8 位）                                                                                                                                     |
| `DELETE /shares/{分享码}`       | 撤销分享并删除附件；不存在返回 404                                                                                                                                                                                    |
| `POST /shares/gc`               | 清理已过期分享与超时未确认的准备，返回 `{ "purged": n }`                                                                                                                                                              |
| `GET /static`                   | 更新源目录（`static/`）下的文件：相对路径、大小、修改时间；最多 2000 项，超出时 `truncated: true`                                                                                                                     |
| `PUT /static/{相对路径}`        | 请求体为文件字节，写入 `static/` 下的对应路径（已存在则替换），返回路径、大小与 `sha512`（base64）                                                                                                                    |
| `DELETE /static/{相对路径}`     | 删除文件并清理因此变空的子目录；不存在返回 404                                                                                                                                                                        |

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
- `zcode/builtin/release.json` 归模型目录发布管理，上传或删除该路径返回 409，并提示改用「模型目录」。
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
- 列表递归遍历 `static/`，只列普通文件，跳过符号链接；`zcode/builtin/release.json` 标记 `managedBy: "catalog"`。

### 验收场景

| 场景                                                                           | 期望                                                              |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| 未设置 `HUB_ADMIN_TOKEN`，访问 `/admin`、`/admin/api/overview`（任意方法）     | 404；客户端接口与更新源不受影响                                   |
| `HUB_ADMIN_TOKEN` 短于 16 个字符                                               | `loadHubConfig` 抛出错误，Hub 不启动                              |
| 令牌错误登录                                                                   | 401 且延迟约 400 ms；连续 10 次后 429 带 `Retry-After`            |
| 令牌正确登录                                                                   | 200，`Set-Cookie` 含 `HttpOnly`、`SameSite=Strict`、`Path=/admin` |
| 无凭据访问受保护接口                                                           | 401                                                               |
| Cookie 凭据的写请求缺少 `X-Hub-Admin` 或 `Origin` 主机不符                     | 403                                                               |
| Bearer 凭据的写请求（不带 `X-Hub-Admin`）                                      | 正常执行                                                          |
| 登出后再用旧 Cookie 访问                                                       | 401                                                               |
| 写入配置覆盖项 / 移除                                                          | `GET /api/v1/client/configs` 立即体现 / 恢复默认值                |
| 导入非法场景                                                                   | 400，原有场景不变；合法数组整体替换                               |
| 创建合法的推荐模型配置                                                         | 客户端接口立即返回（含 Key 明文）；管理列表不含 Key 明文          |
| 协议非法、地址带密码或非 http(s)、模型为空或重复、默认模型不在列表、Key 含空白 | 400，未入库                                                       |
| 同名（不区分英文字母大小写）创建或改名                                         | 409，原有配置不变                                                 |
| 更新时 `apiKey` 缺省 / `null`                                                  | 保持原 Key / 清除 Key                                             |
| 删除推荐模型配置                                                               | 客户端接口不再返回；重复删除 404                                  |
| 未登记任何推荐模型配置                                                         | 客户端接口 `presets` 为空数组                                     |
| 上传合法插件 zip / 非法 zip                                                    | 出现在插件列表与市场清单 / 400 带原因；下架后市场清单不再包含     |
| 发布模型目录 / revision 回退 / 同 revision 不同内容 / 取消发布                 | 200 且 configs 下发地址 / 409 / 409 / 200 且不再下发              |
| 撤销分享 / 清理过期                                                            | 分享消失且附件目录删除 / 返回清理数量                             |
| 上传安装包后上传引用它的 `latest.yml`                                          | 200；`GET /latest.yml` 与 `GET /<安装包>` 可取回且字节一致        |
| 上传引用不存在安装包或 sha512 不符的 `latest.yml`                              | 422，`static/` 下无该文件（也无暂存残留）                         |
| 路径含 `..`、编码后的 `..`、反斜杠、隐藏段、超长                               | 400，未写入任何文件                                               |
| 上传超过 `HUB_ADMIN_MAX_UPLOAD_MB`                                             | 413，无残留文件                                                   |
| 上传 / 删除 `zcode/builtin/release.json`                                       | 409                                                               |
| 管理页目录存在 / 不存在                                                        | `/admin` 返回入口页与安全头 / 404，接口仍可用                     |

## 管理命令

CLI 是始终可用的管理入口（不依赖 `HUB_ADMIN_TOKEN`）；网页管理台覆盖其中的配置、场景、插件、模型目录、分享，
并额外提供更新源文件管理与推荐模型配置（后两项没有 CLI 命令）。

| 命令                                                                 | 说明                                                                   |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `serve`                                                              | 启动 HTTP 服务（默认命令），收到 SIGINT/SIGTERM 后有序关闭并关闭数据库 |
| `config get [键]` / `config set <键> <JSON值>` / `config unset <键>` | 管理下发给客户端的配置覆盖项                                           |
| `scenes import <文件>` / `scenes export [文件]`                      | 导入（整体替换）/导出场景模板；导入接受数组或官方接口响应              |
| `plugin add <zip> [--path <压缩包内插件目录>] [--category <分类>]`   | 校验并发布插件包；同名替换                                             |
| `plugin list` / `plugin remove <名称>`                               | 列出已发布插件 / 下架插件并删除包文件                                  |
| `catalog publish <文件>`                                             | 校验并发布内置模型目录；revision 不得低于已发布版本                    |
| `catalog show`                                                       | 显示已发布目录的 revision、大小、模板列表与模型规则数量                |
| `catalog remove`                                                     | 取消发布内置模型目录                                                   |
| `share list`                                                         | 列出有效分享：分享码、标题、模式、附件数、过期时间、所有者摘要前缀     |
| `share revoke <分享码>`                                              | 立即撤销分享并删除其附件                                               |
| `share gc`                                                           | 立即清理已过期的分享与超时未确认的准备                                 |
| `doctor`                                                             | 输出数据目录、数据库版本与各类内容发布状态                             |
| `help`                                                               | 用法说明                                                               |

## 服务端镜像包

内网服务器通常没有互联网，也没有源码与构建环境，无法执行 `docker compose up --build`
（需要拉取基础镜像并下载依赖）。因此 Hub 提供离线镜像包：在有互联网的构建机上产出，
拷贝到服务器后 `docker load` 即可运行。镜像包只承载 Hub 服务端，与桌面安装包互不影响。

### 命名与内容

- 包名 `tcode-hub-<版本>-<平台>.tar.gz`，平台写作 `linux-arm64` 或 `linux-amd64`，默认 `linux/arm64`；
  旁边附 `<包名>.tar.gz.sha256`（`sha256sum -c` 兼容格式）。版本取仓库根 `package.json` 的 `version`
  （Hub 自身没有独立版本号，与桌面端同步发布）。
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

### 静态自检

镜像归档写出后立刻做静态校验（只读归档文件本身，不依赖 docker 守护进程，也不执行镜像内的任何程序），
任何一项失败都不产出压缩包：

1. `manifest.json` 的 `RepoTags` 恰好是约定的两个标签；
2. 镜像配置的 `architecture` 与 `os` 和目标平台一致，`Entrypoint` 为 `["node","hub.mjs"]`、`Cmd` 为 `["serve"]`、
   `WorkingDir` 为 `/app`，环境变量含 `HUB_HOST=0.0.0.0`、`HUB_PORT=51234`、`HUB_DATA_DIR=/data`；
3. 层内 `usr/local/bin/node` 与 `bin/busybox` 的 ELF 头 `e_machine` 与目标平台一致（arm64 为 183，amd64 为 62）；
4. 层内 `app/hub.mjs`、`app/web/**` 与 `app/admin/**` 逐文件的 SHA-256 与构建机 `dist/` 完全一致，无缺失也无多余文件。

层按魔数区分 gzip 与未压缩 tar（实测 Docker 29.8.0 的 `buildx --output type=docker` 产出的层全部是 gzip），
自检按流式解压后遍历，同一路径在后出现的层里覆盖先出现的层；tar 头支持 ustar 前缀、PAX 与 GNU 长文件名。
自检面向「基础镜像 + COPY」的结构：层内出现会删除或隐藏被检路径（`app/`、`usr/local/bin/node`、`bin/busybox`
及其父目录）的 whiteout 时，直接报告问题，不猜测最终内容。

### 运行时冒烟

`pnpm --dir apps/tcode-hub smoke:image` 在构建机**原生架构**上构建并运行镜像（构建机架构与 `--platform`
不一致时直接拒绝，不假装验证过）。它使用带时间戳的独立标签、容器名与命名卷，只清理自己创建的资源。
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

### 验证口径

| 层级             | 覆盖内容                                   | 对 arm64 包 |
| ---------------- | ------------------------------------------ | ----------- |
| 单元测试         | 打包纯逻辑、归档遍历与自检判定             | 适用        |
| 静态自检         | 上文四项                                   | 适用        |
| amd64 运行时冒烟 | 上文九项：Dockerfile、卷、监听地址与持久化 | 间接推断    |
| amd64 包部署演练 | 按 `README.txt` 逐条执行整套部署与升级步骤 | 间接推断    |
| arm64 运行时     | 在 arm64 环境启动容器                      | 未验证      |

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

## 数据库

- `PRAGMA user_version` 记录结构版本，迁移只允许追加；数据库版本高于程序支持版本时拒绝启动。
- 迁移在事务内执行，失败回滚并关闭连接。
