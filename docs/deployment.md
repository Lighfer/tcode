# TCode 部署手册（管理员）

已有 Hub 的管理员可直接按 [0.0.23 内网更新步骤](./upgrade-0.0.23.md) 升级到 Hub 0.3.3、发布 Computer Use 0.6.8 与远端组件，最后开放 Windows 更新。旧数据目录和配置保留在原部署位置。

面向负责在内网部署与维护 TCode 的管理员。顺序是：构建机准备交付物 → 服务器部署 Hub → 发布安装包与更新 →
分发并验证客户端 → 日常运维。接口与行为细节见 [Hub README](../apps/tcode-hub/README.md) 与
[hub.spec.md](../apps/tcode-hub/hub.spec.md)，打包细节见 [development.md](./development.md)，
客户端使用见 [user-guide.md](./user-guide.md)。

## 1. 架构与前置条件

```text
桌面 TCode ──HTTP──▶ TCode Hub（默认 192.168.9.164:51234）
    │                 客户端配置 / 场景模板 / 更新源 / 插件市场 / 会话分享 / 技能市场
    └──HTTP──▶ 内网模型服务、MCP 服务（由使用者自行配置）
```

- Hub 是唯一必须部署的服务端：单进程、SQLite，客户端接口与更新源免登录；可选管理页由管理令牌保护，只应开放给受信内网。
  `static/` 目录里的文件任何能访问 Hub 的人都可以下载，不要放敏感文件。
- **服务器**：Linux（ARM64 或 AMD64），装有 Docker Engine 与 Compose v2（`docker compose version` 可用），
  放行 TCP 51234，不需要互联网。
- 用 `docker version` 核对服务端 runc，要求不低于 1.1；版本过旧时先升级宿主机容器运行时。
- **构建机**：能联网，装有 Node 24、pnpm、Docker（Windows 上可以是 WSL2 里的 Docker Engine）。
  桌面安装包必须在各目标系统的机器上分别构建。

## 2. 构建机：准备交付物

### 2.1 Hub 镜像包

```bash
pnpm install --frozen-lockfile
pnpm --dir apps/tcode-hub package:image                          # Linux ARM64（默认）
pnpm --dir apps/tcode-hub package:image --platform linux/amd64   # 服务器是 AMD64 时
```

打包默认使用 Git 固定的 `apps/tcode-cli/dependencies/hub-skills` 中两份真实技能包及验证记录，不需要复制其他机器的运行目录。显式指定 `TCODE_HUB_SKILLS_DIR` 时仍校验该目录中的包与 `verification.json`，缺件或校验失败会在构建镜像前停止，见 [offline-skills.md](./offline-skills.md)。构建 arm64 包时，Docker 要准备 `node:24-alpine` 的 arm64 变体；可预先准备并转运构建缓存。

产物在 `apps/tcode-hub/dist/release/`：`tcode-hub-<版本>-linux-<arm64|amd64>.tar.gz` 与同名 `.sha256`。
脚本会做静态自检，通过才生成压缩包。**arm64 包没有在 arm64 环境运行过**，首次部署后请按第 3 节的
`/healthz` 与 `doctor` 步骤确认。

### 2.2 桌面安装包

在每个目标系统上执行（Windows x64 示例，其余见 [development.md](./development.md) 第 5 节）：

```powershell
$env:TCODE_ENV = "production"            # 必须，否则打出的是不会自动更新的 Preview 测试包
$env:TCODE_SKIP_REMOTE_ASSETS = "1"      # 桌面包与下面的远端组件分别准备和交付
pnpm bundle:desktop -- --os win --arch x64
```

产物在 `packages/desktop/dist`：安装包、`.blockmap`、`latest.yml`。多个系统的产物用
`collect-release-assets.mjs` 汇总成一个发布目录。

### 2.3 Windows 客户端使用的远端组件

WSL、Docker 与 SSH 的 server/Agent 不由 Hub 镜像自动生成，也不能只交付桌面安装包。使用同一份正式源码和锁文件设置 `TCODE_ENV=production`，执行 `pnpm prepare:remote-assets`，由原构建脚本生成 `packages/desktop/mock-cdn/releases/<版本>/manifest-<platform>.json`（`<版本>` 与桌面安装包版本一致）及 `packages/desktop/mock-cdn/components/` 中被引用的内容寻址归档。现有目标为 `linux-x64`、`linux-arm64`、`darwin-x64`、`darwin-arm64`；这些是远端组件，不是其他系统的桌面安装包。

Node 固定为 24.14.0，官方归档来源、长度和摘要在 `third-party/runtime/remote-node-distributions.json`，通过 `scripts/source-assets.mjs` 统一验证；构建下载使用普通缓存或明确设置的 `TCODE_NODE_DIST_MIRROR`，镜像不能改变校验字节。当前采用官方 tar.gz，不需要额外安装 xz。glm 包包含当前 CJS Agent、适用插件、完整 npm 11.9.0、内置模型规则与声明；资产存在不改变远端 Browser/Computer Use 准入条件。

交付时将 `components/` 放到 Hub 数据目录的 `static/zcode/electron/releases/components/`，再将四份 manifest 放到 `static/zcode/electron/releases/<版本>/`。必须先放完整组件、最后放清单，不要误放到 `static/zcode/electron/components/`。取回公开 manifest 并按其中 `artifactPath` 下载核对 SHA-256，再用原客户端部署入口验证。保留旧内容寻址归档和旧版本清单供回退；未验证的平台不能以 Linux x64 结果代替。

## 3. 服务器：部署 Hub

把 `tcode-hub-<版本>-linux-arm64.tar.gz` 和 `.sha256` 拷到服务器（U 盘、`scp` 均可），先核对压缩包：

```bash
sha256sum -c tcode-hub-<版本>-linux-arm64.tar.gz.sha256
```

选定一个长期使用的**部署目录**（数据目录 `data/` 也在其中，之后升级、运维都回到这里）：

```bash
mkdir -p /opt/tcode-hub
tar xzf tcode-hub-<版本>-linux-arm64.tar.gz --strip-components=1 -C /opt/tcode-hub
cd /opt/tcode-hub
sh load-image.sh                     # 校验包内文件后 docker load
mkdir -p data/static                 # 手工创建，保证目录属于当前管理员，之后可直接往里拷贝更新包
docker compose up -d
curl http://127.0.0.1:51234/healthz
docker compose exec tcode-hub node hub.mjs doctor
```

- 首次启动时 Hub 先登记随包的两个技能包再开始监听：amd64 容器里实测约 10 秒，期间 `curl /healthz` 会被拒绝连接，稍等再试；之后的重启约 1 秒（已处理过的包不再登记）。ARM 机器没有实测，可能更慢。
- `compose.yaml` 使用固定容器名 `tcode-hub` 和 `restart: unless-stopped`：服务器重启后，Docker 服务启动即自动拉起 Hub。
- 容器以 root 运行，它创建的 `hub.sqlite`、`plugins/`、`shares/` 属主是 root；`static/` 由你创建，可直接写入。
- 不要在别的目录执行 `docker compose up -d`：固定容器名会导致冲突失败，这是有意的保护。
- 不用 Docker 的直接运行方式（Node + systemd / NSSM）见 [Hub README](../apps/tcode-hub/README.md) 的「直接运行」。
- 换端口或域名访问：改 `compose.yaml` 的端口映射，并把环境变量 `HUB_PUBLIC_URL` 设为客户端实际访问的地址；
  客户端也要同步，见第 7 节。

## 4. 首次发布内容

以下命令在部署目录执行，`node hub.mjs` 前面加 `docker compose exec tcode-hub`。需要传入文件的命令
（插件包、离线技能包等）先把文件放进 `data/incoming/`，再用容器内路径 `/data/incoming/<文件>`。

| 内容               | 命令 / 操作                                                                  | 不做的后果                             |
| ------------------ | ---------------------------------------------------------------------------- | -------------------------------------- |
| 客户端安装包与更新 | 见第 5 节                                                                    | 客户端检查不到更新                     |
| 场景模板           | `node hub.mjs scenes import <场景文件.json>`                                 | 新会话页没有推荐提示词与自动化任务模板 |
| 插件               | `node hub.mjs plugin add <插件.zip>`；`plugin list` / `plugin remove <名称>` | 插件商店里的 `tcode-hub` 市场是空的    |
| 客户端配置         | `node hub.mjs config set <键> <JSON值>`                                      | 使用默认下发值                         |

分享数据由客户端发布到 Hub，无需预置；客户端可在「设置 → 分享管理」或 Web `/share/manage` 页分页查看、调整权限与有效期、撤销、恢复或永久删除本设备发布的分享（`0.3.2` 新增 `/api/v1/shares/mine*` 设备自助管理接口，默认保留天数由 `HUB_SHARE_TTL_DAYS` 控制，允许范围覆盖 1 小时至该上限且不少于 30 天；被发布者撤销的分享在预览时返回 `410` 与业务码 `3218`）。管理员仍可用 `share list`、`share revoke <分享码>`、`share gc` 查看和清理，或在管理后台「分享」页统一管理。
`node hub.mjs doctor` 会列出场景模板、已发布插件、有效分享与技能市场的状态。

### 4.1 可视化管理页

安装包自带的 `compose.yaml` 已经把 `HUB_ADMIN_TOKEN` 与 `HUB_PUBLIC_URL` 从宿主环境或同目录 `.env` 传入容器，
不要再往 `environment` 里重复添加这一行（重复的键会使 Compose 报错 `mapping key "HUB_ADMIN_TOKEN" already defined`）。
在部署目录的 `.env` 设置至少 16 个字符的随机令牌，再执行 `docker compose up -d`。浏览器访问
`http://<Hub 地址>:51234/admin`，用该令牌登录。未设置令牌时 `/admin` 与 `/admin/api/*` 均返回 404；
客户端接口、更新源与分享页仍免登录。

管理页固定中文、亮色，可管理概览、客户端配置、场景模板、模型配置、技能市场、插件市场、终端、消息、使用统计、分享和更新文件。
开关、勾选、模板和业务选项优先，JSON 只用于导入导出；旧主题与语言偏好不再生效。`bundle` 已包含 `build:admin`。
使用统计页的汇总表默认显示核心指标列，诊断类列可在「列设置」里增减，选择只保存在当前浏览器。
`HUB_ADMIN_WEB_DIR` 默认是 `hub.mjs` 旁的 `admin/`；`HUB_ADMIN_MAX_UPLOAD_MB` 默认 2048，限制单次上传大小。
容器内使用默认发行目录即可，无需额外挂载管理页。

客户端配置页管理已有服务数据与公共市场目录顺序。个人应用、显示、通知及个人资源继续在各自客户端设置。
市场排序按编程/办公目录选择分类和插件顺序，只作用于公开目录；打开市场或手动刷新时读取，成功结果缓存三十秒。
帮助链接等已下线入口仅保留历史协议兼容，不作为当前可配置功能展示。

令牌通过环境变量提供，避免写入源码或日志。管理会话摘要持久保存在 Hub SQLite 中；Cookie 写请求需要
`x-hub-admin: 1`（管理页自动携带）。HTTP 会明文传输令牌与会话，需保密时配置 TLS 反向代理和 `HUB_PUBLIC_URL`。
反向代理必须从域名根路径转发，不支持 `/tcode/admin` 等子路径部署。Hub 提供内网模型使用统计，不提供访问审计或登录历史接口。管理会话长期保存，正常重启无需重新登录，主动退出、清空浏览器数据或更换管理令牌后失效。首次从旧版内存会话升级需要重新登录一次。

客户端自动向当前 Hub 上报模型、次数、Token、耗时与结果，不上报对话内容、文件路径和密钥。统计页支持时间筛选、分组、排序与分页。统计查询只读按日汇总表（按日、终端、平台、版本、供应商、模型预先累计），耗时与所选范围内的汇总行数成正比，与库内明细总数无关；明细默认永久保留，设置 `HUB_USAGE_RETENTION_DAYS`（整数，不小于 31，缺省 `0` 为不清理）后，Hub 启动时和之后每小时清理早于该天数的明细，统计结果不变，已清理的明细不可恢复，设置前先备份 `data/`。终端、消息收件人、统计页和分享列表通过管理接口实时查询内网 IP 人员对照；Hub 不缓存人名映射。固定内网人员接口按项目所有者授权允许私有证书；该例外仅作用于这一 HTTPS 连接，不改变其他请求的证书校验。

终端管理以安装标识为唯一键，同一标识始终只有一条记录；重装或多个配置目录会各登记一个标识，同一 IP 下有多台时 IP 旁标注「同 IP × N」。
在线终端（45 秒内有心跳）不能删除；删除离线终端会同时删除它的用量明细与按日汇总，不可恢复，仍在运行的客户端会重新登记。「清理长期离线终端」按未连接天数（默认 30 天）预览后批量删除。删除分批进行，管理页要等全部删完才返回（本机实测约 2 万行用量的终端需要 2 到 9 秒，库越大越慢），期间其他请求照常处理。

会话分享在创建时记录发布设备的连接 IP（只存 IP，不存人名；不读取转发头，经反向代理访问时记录的是代理地址），随分享一并删除。管理后台分享列表在发布者标识旁按该 IP 实时查询人名标签，人名只代表该 IP 当前的使用人；升级前创建的分享没有 IP，不显示人名，也不会补录。预览、导入、发布与设备自助管理接口的响应均不含该字段。

控制同步与用量上报是免登录接口，Hub 按来源地址对它们限速，并限制终端登记总数：`HUB_CLIENT_RATE_PER_SECOND`（缺省 100 次/秒，`0` 关闭限速）、`HUB_CLIENT_RATE_BURST`（缺省 300，须为正整数）、`HUB_MAX_TERMINALS`（缺省 10000，`0` 不限制）。缺省值可容纳约 700 台终端共用一个来源地址；经反向代理访问时所有终端的来源地址都是代理地址，应调高限速或关闭。超限时分别返回 429 与 503，客户端按原有节奏重试，不丢用量。这些变量在 `compose.yaml` 的 `environment` 里添加即可，随安装包提供的 `compose.yaml` 没有预置它们。

### 4.2 模型配置

在管理页「模型配置」添加模型服务。可复用已有配置，选择协议、可用模型和默认模型。
名称可自动生成，接口地址由模型服务提供。支持 Chat Completions、Responses、Anthropic Messages；Key 选择保留、更新或清除。
列表只显示 Key 是否存在与脱敏提示，客户端可单独设置自己的个人密钥，首个配置可作为默认模型。

管理页会识别模型是否命中客户端内置规则，并显示各字段的默认值，只保存与默认值不同的项，也可以用「快速配置」按系列套用思考方式与能力。
每个模型可设置上下文容量、最大输出、思考档位与请求写法、图片能力及「图片数量上限」（常用数量或自定义 1～1000）。数量属于该模型，修改某个模型不会改写同一供应商的其他模型。未修改的字段使用客户端内置值。
「测试连接并获取模型列表」由 Hub 在点击时向填写的地址发一次模型列表请求（不消耗 Token），结果反映 Hub 所在网络，可据此添加上游模型。

图片数量字段由客户端能力协商下发：0.0.6 的原有响应结构保持兼容，0.0.8 才执行数量检查。旧管理请求未提交逐模型设置时保留原设置；删除模型时同步清理该模型的设置。应用设置、显示与通知、个人 Agent 参数和个人资源仍由每位使用者配置。

模型配置持续下发给所有连接此 Hub 的客户端，不受是否已有个人供应商限制。
在线客户端在管理变更后的 30 秒内同步，并确认已持久化的版本；受管配置不允许客户端编辑、删除或改变启用和顺序。
客户端个人模型独立保留。Hub 不可达、超时或暂时返回无效结果时，使用最近成功的缓存继续工作，不显示故障警告或阻断会话。
客户端接口免登录并明文下发 Key（`Cache-Control: no-store`），受信内网里的其他机器也能读取，故只登记可按该范围共享的 Key。
Hub 还能指定模型出口地址，应限制 Hub 写权限并保护网络，避免客户端向非预期模型发送对话。

模型网关如何识别请求归属：客户端向 Hub 受管模型（供应商 ID 以 `hub:` 开头）发请求时带两个请求头，个人配置的供应商不带。

| 请求头               | 含义                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| `X-TCode-Session-Id` | 用户看到的会话 ID；子代理与工作流子会话沿用根会话 ID                                               |
| `X-TCode-Project`    | 会话所属项目名，经 `encodeURIComponent` 编码，网关须 `decodeURIComponent` 还原；会话没有项目时不带 |

项目名最多 200 个字符。项目改名或会话移动后，从该会话的下一条用户命令起生效。Hub 自己不接收这两个头。

## 5. 发布安装包与自动更新

自动更新源就是 Hub 的静态目录 `data/static/`。**上传顺序决定客户端看到的一致性**：

1. 先放安装包（如 `TCode-0.0.8-win-x64.exe`）与 `.blockmap`；
2. 最后放 `latest.yml`（预览通道另有 `preview*.yml`；Linux ARM64 是 `latest-linux-arm64.yml`）。

客户端以 `latest*.yml` 为发现依据，先放清单会让客户端在安装包就绪前开始下载。

在管理页「更新源」可以一次选择（或拖入）安装包、`.blockmap` 与 `latest*.yml` / `preview*.yml` 全部文件批量上传：
队列无论选择顺序，都按「安装包 → `.blockmap` → 其他 → 更新索引」排序后串行上传，更新索引总在最后，Hub 接收索引时会校验它引用的安装包已存在且摘要一致。
某个文件失败即停止后续文件，修正后可「继续上传」，已成功的文件不会重复上传；覆盖已有的非索引文件前会先确认。

兼容 0.0.6 时保留原地址 `http://192.168.9.164:51234` 与静态更新路径，先更新 Hub，保留其原有 `data/`，再发布 0.0.8。无需为旧客户端新增登录或改变更新协议。正式版使用 `latest.yml`；需要预览通道时同时发布对应 `preview*.yml`。旧版本的 `.blockmap` 可以保留以供差分尝试，Hub 不支持 Range 时客户端退回整包下载。

```bash
cd <发布目录>
find . -maxdepth 1 -type f ! -name 'latest*.yml' ! -name 'preview*.yml' -exec cp {} /opt/tcode-hub/data/static/ \;
cp latest*.yml preview*.yml /opt/tcode-hub/data/static/
curl -I http://127.0.0.1:51234/latest.yml
```

- 历史安装包与 `.blockmap` 保留，只增不删；清理旧版本由你手动完成。
- Hub 不实现 `Range` 请求，差分更新会自动退回整包下载。
- 更新源是明文 HTTP，`latest.yml` 里的 sha512 只校验下载完整性，不证明来源。只让管理员能写 `data/static/`。
- 静态文件也是安装包的下载入口：`http://<Hub 地址>/TCode-<版本>-win-x64.exe`，不列目录，需要告诉用户完整文件名。
- 已升级的客户端不会自动回退（自动更新不允许降级）：发现问题时发布更高版本号的修复版，而不是替换回旧版 `latest.yml`。

## 6. 分发并验证客户端

1. 把安装包地址或文件发给使用者。安装包未签名，放行方式见 [user-guide.md](./user-guide.md) 第 2 节。
2. 在一台干净的机器上按下表验证一遍：

| 检查项   | 操作                                         | 期望                                            |
| -------- | -------------------------------------------- | ----------------------------------------------- |
| 启动     | 安装并启动                                   | 正常进入主界面                                  |
| 模型     | 设置 → 模型设置，添加内网模型并对话          | 能获取模型列表，对话正常                        |
| 插件商店 | 设置 → 插件                                  | 「公开」分段出现 `tcode-hub` 市场里已发布的插件 |
| 分享     | 对话顶栏「分享」，发布后用「打开分享页」查看 | 生成链接并能预览；Hub 不可达时提示明确原因      |
| 更新     | 在旧版本上 帮助 → 检查更新                   | 发现新版本，下载并重启后版本号变化              |

## 7. 日常运维

**每次发版的顺序**：

1. 修改仓库根与 `packages/desktop` 的 `package.json` 版本号；
   Hub 版本单独修改 `apps/tcode-hub/package.json`，Hub 镜像与离线包只读取该版本，不跟随客户端发布。插件版本由插件清单独立声明。
2. 各平台打包并汇总（第 2.2 节）；
3. 如果新客户端依赖新的 Hub 接口，先升级 Hub（下文），再发布客户端；
4. 按第 5 节上传，先安装包后清单；
5. 用一台旧版本客户端验证更新。

**升级 Hub**：

```bash
cd /opt/tcode-hub
sha256sum -c tcode-hub-<新版本>-linux-arm64.tar.gz.sha256   # 压缩包与 .sha256 放在部署目录，先核对再停机
docker compose stop
sudo cp -a data data.bak-$(date +%Y%m%d)   # 停机后备份，root 属主的文件需要 sudo 才能完整复制
mkdir -p /tmp/hub-new && tar xzf tcode-hub-<新版本>-linux-arm64.tar.gz --strip-components=1 -C /tmp/hub-new
(cd /tmp/hub-new && sh load-image.sh)      # latest 标签随之指向新镜像
docker compose up -d                       # 在部署目录执行，容器以新镜像重建，data 保持不变
```

含按日汇总表的版本在首次启动时要读取并汇总全部用量明细，耗时随明细行数增长（本机 40 万行约 8 秒，数据库文件增大约 150 MB，迁移期间 WAL 另占约 150 MB，升级前预留约 300 MB 空间）；
这段时间 Hub 尚未监听端口，终端与管理页的请求会失败并在下一轮自动重试，不要因为暂时连不上而重复重启容器。
新包里的 `compose.yaml` 与部署目录中的不同时，先比对再决定是否替换。数据库迁移只增不减，
数据库版本高于程序支持的版本时 Hub 拒绝启动，所以**不能降级**：需要回退时，恢复备份的 `data/` 并加载旧版本的镜像包。

**备份与恢复**：停止服务后复制整个 `data/`（数据库使用 WAL，运行中只复制 `hub.sqlite` 会漏数据）；恢复时先停止服务，
用备份覆盖 `data/` 再启动。

**日志**：`docker compose logs -f tcode-hub`，记录方法、路径、状态码与耗时。健康检查、控制同步与用量上报成功时不逐条记录，
改为每分钟一行「运行状态」（这三类请求的成功与失败数、等待中的控制同步数、事件循环延迟、内存、数据库与 WAL 大小）；
它们失败时仍逐条记录。`compose.yaml` 把容器日志限制为单文件 20 MB、最多 5 个文件，部署目录中的旧 `compose.yaml`
不会自动获得这项限制，升级时按上文比对后更新。

**换 Hub 地址或端口**：

- Hub 侧：改 `compose.yaml` 的端口映射，设置 `HUB_PUBLIC_URL`；
- 客户端接口地址：启动 TCode 前设置环境变量 `TCODE_BASE_URL`（打包时设置也可以内置进安装包，见
  [development.md](./development.md) 第 5 节）；
- 自动更新源在打包时固定：需要同时修改 `packages/desktop/scripts/update-feed.mjs` 的 `TCODE_RELEASES_URL`、
  `packages/desktop/dev-app-update.yml` 与 `packages/shared/src/tcodeEndpoint.ts` 的 `DEFAULT_TCODE_ENDPOINT_ORIGIN`，
  并重新打包。已安装的旧客户端仍会请求旧地址。

## 8. 故障排查

| 现象                                                                          | 排查                                                                                                                                |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 客户端连不上 Hub                                                              | 服务器上 `curl http://127.0.0.1:51234/healthz`；通过后从客户端机器访问 `http://<服务器>:51234/healthz`，不通查防火墙与网络策略      |
| `docker compose up -d` 报容器名冲突                                           | 你不在部署目录，或已有同名容器；回到部署目录执行                                                                                    |
| `OCI runtime create failed … permission denied`                               | 先用 `docker version` 查看 runc，低于 1.1 时升级宿主运行时并重启 Docker；仍失败时检查宿主权限与安全策略，不能仅凭报错认定是版本问题 |
| `data/` 里的文件无法直接修改                                                  | 容器创建的文件属主是 root，用 `sudo`；`static/` 是你创建的，可直接写                                                                |
| 客户端一直没有更新                                                            | `curl -I http://<Hub>/latest.yml`；确认版本号高于客户端、客户端不是 `TCode Preview` 测试包、预览版用户开启了预览更新选项            |
| 插件商店里没有 `tcode-hub` 的插件                                             | `node hub.mjs plugin list` 确认已发布，`doctor` 看发布状态；客户端点商店顶栏的刷新按钮                                              |
| 分享提示无法连接分享服务                                                      | Hub 未启动或客户端指向了错误的地址；查 `docker compose ps` 与客户端的 `TCODE_BASE_URL`                                              |
| Hub 启动后退出，日志出现「数据库版本 X 高于当前程序支持的版本 Y，请升级 Hub」 | 用较旧的镜像启动了已被新版本迁移过的数据；换回新镜像，或恢复备份的 `data/`                                                          |

<!-- upstream-sync-aac475 -->

## 上游同步后客户端资源检查

本轮仍使用仓库当前版本与 Electron 41.0.3。生产候选必须设置 TCODE_ENV=production 并使用当前 Agent bundle；MCP 沙箱的独立 preload、shell、alias，Gen UI 专用 runtime，以及 Visualize 的固定脚本、样式和许可必须进入最终包。缺失资源按失败处理，不增加运行时下载源。

document-skills 继续聚合四类 0.1.8 内容，插件 ID、启停与 suppression 不拆分。升级验证须检查已有配置、会话、队列、风格选择、插件引用和文档技能加载，并检查重启后仍可打开页面。安装包与 blockmap 在前、更新清单在后的上传顺序及 Hub 更新源规则保持。

新增插件页面额外联网由用户个人设置控制，默认关闭。允许源配置可包含明确的内网 HTTP/WS；服务管理员不需要仅为此功能把内网 MCP 服务改造为 HTTPS。客户端请求仍必须满足页面资源 CSP 和允许列表，使用已有代理设置。发布前按 [外联验证](./egress-verification.md) 检查实际打包产物。

<!-- aac475-final-notes -->

升级验收使用实际 0.0.10 安装与生成的历史会话，再覆盖到 0.0.11；验证需打开旧会话、继续发送、退出重启后再继续，并核对旧消息片段与配置。Windows Sandbox 中的 SQLite 数据库必须位于 VM 本地测试目录，Host 共享输出目录只存结果，避免共享文件系统的 WAL 限制被误判为产品问题。
