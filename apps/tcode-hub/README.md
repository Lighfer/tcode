# TCode Hub

TCode Hub 是部署在内网的轻量级单进程服务（Hono + `node:sqlite`），承担 TCode 客户端原本依赖云端提供的能力：
客户端配置与场景模板、模型配置、自动更新源、插件市场、会话分享、技能市场与远程运行时资产。
接口与行为的完整约定见 [hub.spec.md](./hub.spec.md)；从零到可用的整体顺序（含客户端安装包发布与验证）见
[部署手册](../../docs/deployment.md)。

客户端接口与更新源免登录（内网信任模型）；管理操作可通过 CLI 或令牌保护的可视化管理页完成。请只在受信任的内网中开放端口。

模型配置页可逐模型选择思考档位与请求写法、上下文容量、最大输出长度、图片数量及输入/工具能力，
并能由 Hub 向填写的地址取回上游模型列表、测试连通性（点击时只发一次模型列表请求，不消耗 Token）。
管理页识别模型并预填客户端的默认值，只保存与默认值不同的项，可逐项或整体「恢复默认」；常见系列（Qwen3.x、DeepSeek、GLM、Kimi 等）可用「快速配置」一键套用思考方式与能力，特殊服务可选择高级自定义映射，无需手写配置 JSON。
完整参数由 TCode 0.0.9 起消费，0.0.6 和 0.0.8 保持原契约并可继续升级；规则见[逐模型参数规格](model-parameters.spec.md)。

## 构建

在有源码和依赖的机器上执行（要求 Node 24、pnpm）：

```bash
pnpm install --frozen-lockfile
pnpm --dir apps/tcode-hub bundle
```

产物位于 `apps/tcode-hub/dist`：`hub.mjs`（依赖全部内联的单文件）、`web/`（分享落地页）与 `admin/`（管理页）。
`bundle` 包含 `build:admin`。运行时只需要这三项和 Node 24，服务器上不需要源码与 `node_modules`。

## 部署

以下命令中的服务器地址均以 `192.168.9.164` 为例，端口默认 `51234`，请确保防火墙放行该 TCP 端口。

### Docker Compose（从源码构建，需要互联网）

`compose.yaml` 只引用镜像；从源码构建时叠加 `compose.build.yaml`（先按上文完成 `bundle`）：

```bash
cd apps/tcode-hub
mkdir -p data/static            # 先手工创建，避免 Docker 以 root 身份创建导致无法直接拷贝文件
docker compose -f compose.yaml -f compose.build.yaml up -d --build
curl http://192.168.9.164:51234/healthz
```

没有互联网的内网服务器请使用下一节的离线镜像包。

数据全部保存在 `./data`（对应容器内 `/data`）。管理命令在容器内执行：

```bash
docker compose exec tcode-hub node hub.mjs doctor
```

需要传入文件的命令（插件包、离线技能包等）先把文件放进 `./data/incoming/`，再用容器内路径 `/data/incoming/<文件>` 调用。
反向代理或域名访问时，用环境变量 `HUB_PUBLIC_URL` 指定对外地址（必须与客户端服务端点同源）。

### 离线镜像包（Linux ARM64 / AMD64）

在有互联网和 Docker 的构建机上产出，拷贝到服务器后 `docker load` 即可运行，服务器不需要互联网、源码或 Node：

```bash
pnpm --dir apps/tcode-hub package:image                          # 默认 linux/arm64
pnpm --dir apps/tcode-hub package:image --platform linux/amd64
```

打包前要设置环境变量 `TCODE_HUB_SKILLS_DIR`，指向已完成离线验证的技能包目录（含 `verification.json`、`archify.tcode-skill`、`ui-ux-pro-max.tcode-skill`；生成与验证方法见 `docs/offline-skills.md`）；缺少时脚本在构建镜像之前就会报错停止。

产物在 `apps/tcode-hub/dist/release/`：`tcode-hub-<版本>-linux-arm64.tar.gz` 与同名 `.sha256`。
包内 `README.txt` 给出服务器上的完整步骤，核心是：

```bash
mkdir -p /opt/tcode-hub                    # 长期使用的部署目录，data/ 也在其中，升级时回到这里
tar xzf tcode-hub-<版本>-linux-arm64.tar.gz --strip-components=1 -C /opt/tcode-hub
cd /opt/tcode-hub
sh load-image.sh                           # 校验包内文件后 docker load
mkdir -p data/static
docker compose up -d
```

升级时把新包解压到临时目录执行 `sh load-image.sh`，再回到 `/opt/tcode-hub` 执行 `docker compose up -d`。
`compose.yaml` 使用固定容器名，在别的目录执行 `up` 会因容器名冲突而失败，这是有意的保护。

Windows 构建机没有原生 docker 时，脚本会自动改用 WSL 中的 docker（`wsl.exe -e docker`）。构建不需要 QEMU；
打包后会对镜像归档做静态自检（标签、镜像配置、二进制的 ELF 架构、应用文件逐文件哈希），不通过则不生成压缩包。
构建机原生架构上的运行时冒烟：`pnpm --dir apps/tcode-hub smoke:image`。
arm64 包在 amd64 构建机上无法运行，其运行时行为只由「amd64 冒烟 + 静态自检」推断，
详见 [hub.spec.md](./hub.spec.md) 的「服务端镜像包」。

### 直接运行

把 `hub.mjs`、`web/` 与 `admin/` 放在同一目录（例如 `/opt/tcode-hub`），数据目录独立存放：

```bash
HUB_DATA_DIR=/var/lib/tcode-hub node /opt/tcode-hub/hub.mjs serve
```

Linux 使用 systemd 常驻（`/etc/systemd/system/tcode-hub.service`）：

```ini
[Unit]
Description=TCode Hub
After=network.target

[Service]
Environment=HUB_DATA_DIR=/var/lib/tcode-hub
WorkingDirectory=/opt/tcode-hub
ExecStart=/usr/bin/node /opt/tcode-hub/hub.mjs serve
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
mkdir -p /var/lib/tcode-hub/static
systemctl daemon-reload && systemctl enable --now tcode-hub
```

Windows 可用 [NSSM](https://nssm.cc/) 注册为服务：

```bat
nssm install TCodeHub "C:\Program Files\nodejs\node.exe" "D:\tcode-hub\hub.mjs" serve
nssm set TCodeHub AppEnvironmentExtra HUB_DATA_DIR=D:\tcode-hub\data
nssm start TCodeHub
netsh advfirewall firewall add rule name="TCode Hub" dir=in action=allow protocol=TCP localport=51234
```

环境变量与数据目录布局见 [hub.spec.md](./hub.spec.md) 的「运行形态」。

### 可视化管理页与模型配置

设置 `HUB_ADMIN_TOKEN`（至少 16 个字符）后访问 `/admin` 登录；未设置时管理页与管理接口返回 404。
Compose 的启用示例与安全说明见 [部署手册](../../docs/deployment.md) 第 4.1 节。会话摘要持久保存在 SQLite 中，服务端不自动过期，重启后仍有效；旧版内存会话首次升级需要重新登录一次。
HTTP 明文传输令牌，反向代理不支持子路径。`HUB_ADMIN_WEB_DIR` 默认指向发行目录的 `admin/`，
`HUB_ADMIN_MAX_UPLOAD_MB` 默认 2048。Cookie 写请求须带 `x-hub-admin: 1`，管理页自动添加。

管理页固定中文与亮色，提供概览、客户端配置、场景模板、模型配置、技能市场、插件市场、终端管理、使用统计、消息推送、会话分享和更新源。
客户端自动向当前内网 Hub 上报模型、次数、Token、耗时和结果；使用统计页支持日期、终端、供应商、模型、平台与版本分析、排序和分页。终端 IP 旁显示当前人员标签，Hub 每次查询人员接口，不保存姓名映射。
普通配置使用开关、勾选和用途明确的业务表单；JSON 仅用于文件导入导出，旧浏览器语言和主题偏好不再生效。
「模型配置」支持三种协议、复用连接模板、选择模型和默认项，可由 Hub 测试连接并取回上游模型列表；Key 可保留、清除或替换。
模型配置持续下发到所有客户端，在线客户端在变更后 30 秒内同步。受管配置在客户端只读，个人模型独立保留。
Hub 暂时不可达时客户端使用最近成功结果继续工作，不阻断正常会话。
客户端接口 `/api/v1/client/provider-presets` 免登录并明文下发 Key，管理接口只返回脱敏提示；
只登记可在受信内网共享的 Key，详细同步与管理规则见 [hub.spec.md](./hub.spec.md)。

## 客户端如何连接

客户端安装包默认指向 `http://192.168.9.164:51234`，部署在该地址时无需任何客户端配置。
Hub 部署在其它地址时：

- 客户端配置、场景、插件市场、分享等接口：在启动 TCode 前设置环境变量 `TCODE_BASE_URL`（例如 `http://hub.internal:8080`）。
- 自动更新源在打包时固定，取值为 `packages/desktop/scripts/update-feed.mjs` 中的 `TCODE_RELEASES_URL`，
  变更地址需要同时修改它与 `packages/shared/src/tcodeEndpoint.ts` 中的 `DEFAULT_TCODE_ENDPOINT_ORIGIN` 后重新打包。

## 发布内容

以下命令省略了 `node hub.mjs` 前缀（Docker 部署时使用 `docker compose exec tcode-hub node hub.mjs ...`）。

### 自动更新

自动更新源就是 Hub 的静态目录 `<数据目录>/static/`。发布新版本时，把 `packages/desktop/dist` 中的三个文件放进去：

1. 安装包（如 `TCode-0.0.6-win-x64.exe`）与 `.blockmap` 文件；
2. **最后**放 `latest.yml`。客户端以 `latest.yml` 为发现依据，先放清单会让客户端在安装包就绪前开始下载。

Hub 不实现 `Range` 请求，差分更新会自动退回整包下载。多平台产物可先用
`node packages/desktop/scripts/collect-release-assets.mjs <产物根目录> <输出目录>` 合并清单，再整体拷贝到 `static/`。

### 技能市场

参见 [离线技能发布与安装](../../docs/offline-skills.md)。管理页可准备两项原始官方技能、上传自定义离线包、验证后发布和下架；终端从 Hub 获取完整依赖。

### 客户端配置与场景模板

```bash
node hub.mjs config set <键> <JSON值>      # 覆盖下发给客户端的配置项
node hub.mjs scenes import <场景文件.json>  # 整体替换场景模板
```

场景模板是新会话页的推荐提示词与自动化任务模板的数据来源，未导入时这两处为空。

客户端配置页只提供已有桌面上下文开关、公共市场目录顺序。
公共市场分类和插件顺序从现有选项中选择，编程与办公目录分别配置；客户端打开市场或手动刷新时读取，成功结果缓存三十秒。
个人应用设置、外观与通知、Agent参数以及个人MCP、角色、证书、终端、备份、技能、命令和Hook由各自客户端管理。
历史兼容字段可以导入导出；当前已下线的帮助菜单、强制升级和动态工作流没有编辑控件，保留字段不代表存在可用入口。

消息推送可以选择所有已登记终端或勾选指定终端；“已确认”表示安装已接收，不等于用户已阅读。
普通工作区侧栏的“查看 Hub 消息”显示未读数量，收起侧栏后顶部仍有入口；用户打开所选正文后才保存已读。
Hub失联时使用本机收件箱与最近有效配置继续运行。

### 插件

```bash
node hub.mjs plugin add <插件.zip> [--path <压缩包内插件目录>] [--category <分类>]
node hub.mjs plugin list
node hub.mjs plugin remove <名称>
```

发布后，客户端的插件商店「公开」分段会出现来自 `tcode-hub` 市场的插件，用户无需手工添加市场源。
GitHub 下载的仓库压缩包可直接发布；同名插件再次发布即替换。

### 会话分享

分享数据由客户端发布到 Hub，管理员可以查看和清理：

```bash
node hub.mjs share list
node hub.mjs share revoke <分享码>
node hub.mjs share gc
```

分享的所有者是持有同一设备令牌的客户端：更换设备或重装丢失令牌后，无法再访问自己的私有分享，
也无法导入自己发布的「公开只读」分享；「公开可导入」分享不受影响。

## 运维

- 健康检查：`GET /healthz`；`node hub.mjs doctor` 输出数据目录、数据库版本与各类内容的发布状态。
- 备份：停止服务后复制整个数据目录。数据库使用 WAL，服务运行时只复制 `hub.sqlite` 会漏掉尚未合并的数据。
  Docker 部署的数据目录是部署目录下的 `data/`：`docker compose stop`，复制 `data/`，再 `docker compose start`。
  恢复时同样先停止服务，用备份覆盖数据目录后再启动。
- 升级：直接运行时同步替换 `hub.mjs`、`web/` 与 `admin/` 后重启；Docker 部署按「离线镜像包」一节的升级步骤。
  数据库迁移只增不减，数据库版本高于程序支持的版本时拒绝启动，因此不能降级。
  含按日汇总表的版本在首次启动时要读取并汇总全部用量明细，耗时随明细行数增长（本机 40 万行约 8 秒，数据库文件增大约 150 MB，
  迁移期间 WAL 另占约 150 MB）；这段时间 Hub 尚未监听端口，终端与管理页的请求会失败并在下一轮自动重试。
  升级前先备份并确认磁盘剩余空间（按此数据量约 300 MB）。
- 用量明细默认永久保留。设置 `HUB_USAGE_RETENTION_DAYS`（整数，不小于 31；缺省 `0` 为不清理）后，Hub 启动时和之后每小时清理早于该天数的明细；
  统计只读按日汇总表，清理不改变统计结果，已清理的明细不可恢复。
- 控制同步与用量上报按来源地址限速，终端登记总数有上限：`HUB_CLIENT_RATE_PER_SECOND`（缺省 100，`0` 关闭）、`HUB_CLIENT_RATE_BURST`（缺省 300）、
  `HUB_MAX_TERMINALS`（缺省 10000，`0` 不限制）。经反向代理访问时所有终端来源地址相同，应调高限速或关闭。
- 日志记录方法、路径、状态码与耗时。健康检查、控制同步与用量上报成功时不逐条记录，改为每分钟一行「运行状态」
  （这三类请求的成功与失败数、等待中的控制同步数、事件循环延迟、内存、数据库与 WAL 大小）；它们失败时仍逐条记录。
  直接运行时输出到标准输出，Docker 部署用 `docker compose logs -f tcode-hub` 查看；`compose.yaml` 已把容器日志限制为
  单文件 20 MB、最多 5 个文件。

### 常见问题

- **客户端连不上 Hub**：先在服务器上执行 `curl http://127.0.0.1:51234/healthz`，通过后再从客户端所在机器访问
  `http://<服务器地址>:51234/healthz`；后者不通时检查服务器防火墙与网络策略。
- **地址或端口要换**：Hub 侧改 `compose.yaml` 的端口映射（或 `HUB_PORT`），并把 `HUB_PUBLIC_URL` 设为客户端实际访问的地址。
  客户端需要同步：接口地址用环境变量 `TCODE_BASE_URL`，自动更新源在打包时固定，见上文「客户端如何连接」。
- **无法直接操作 `data/` 里的文件**：容器以 root 运行，它创建的 `hub.sqlite`、`plugins/`、`shares/` 属主为 root；
  `static/` 由管理员在部署时手工创建，可以直接往里放更新包。备份或清理其它内容时使用 `sudo`。
- **想确认某项内容是否已发布**：`doctor` 会列出场景模板、已发布插件、有效分享与技能市场的状态。
