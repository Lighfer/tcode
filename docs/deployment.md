# TCode 部署手册（管理员）

面向负责在内网部署与维护 TCode 的管理员。顺序是：构建机准备交付物 → 服务器部署 Hub → 发布安装包与更新 →
分发并验证客户端 → 日常运维。接口与行为细节见 [Hub README](../apps/tcode-hub/README.md) 与
[hub.spec.md](../apps/tcode-hub/hub.spec.md)，打包细节见 [development.md](./development.md)，
客户端使用见 [user-guide.md](./user-guide.md)。

## 1. 架构与前置条件

```text
桌面 TCode ──HTTP──▶ TCode Hub（默认 192.168.9.164:51234）
    │                 客户端配置 / 场景模板 / 更新源 / 插件市场 / 会话分享 / 内置模型目录
    └──HTTP──▶ 内网模型服务、MCP 服务（由使用者自行配置）
```

- Hub 是唯一必须部署的服务端：单进程、SQLite、没有登录鉴权，只应开放给受信内网。
  `static/` 目录里的文件任何能访问 Hub 的人都可以下载，不要放敏感文件。
- **服务器**：Linux（ARM64 或 AMD64），装有 Docker Engine 与 Compose v2（`docker compose version` 可用），
  放行 TCP 51234，不需要互联网。
- **构建机**：能联网，装有 Node 24、pnpm、Docker（Windows 上可以是 WSL2 里的 Docker Engine）。
  桌面安装包必须在各目标系统的机器上分别构建。

## 2. 构建机：准备交付物

### 2.1 Hub 镜像包

```bash
pnpm install --frozen-lockfile
pnpm --dir apps/tcode-hub package:image                          # Linux ARM64（默认）
pnpm --dir apps/tcode-hub package:image --platform linux/amd64   # 服务器是 AMD64 时
```

产物在 `apps/tcode-hub/dist/release/`：`tcode-hub-<版本>-linux-<arm64|amd64>.tar.gz` 与同名 `.sha256`。
脚本会做静态自检，通过才生成压缩包。**arm64 包没有在 arm64 环境运行过**，首次部署后请按第 3 节的
`/healthz` 与 `doctor` 步骤确认。

### 2.2 桌面安装包

在每个目标系统上执行（Windows x64 示例，其余见 [development.md](./development.md) 第 5 节）：

```powershell
$env:TCODE_ENV = "production"            # 必须，否则打出的是不会自动更新的 Preview 测试包
$env:TCODE_SKIP_REMOTE_ASSETS = "1"      # 没有外网或没有 xz 时必须
pnpm bundle:desktop -- --os win --arch x64
```

产物在 `packages/desktop/dist`：安装包、`.blockmap`、`latest.yml`。多个系统的产物用
`collect-release-assets.mjs` 汇总成一个发布目录。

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

- `compose.yaml` 使用固定容器名 `tcode-hub` 和 `restart: unless-stopped`：服务器重启后，Docker 服务启动即自动拉起 Hub。
- 容器以 root 运行，它创建的 `hub.sqlite`、`plugins/`、`shares/` 属主是 root；`static/` 由你创建，可直接写入。
- 不要在别的目录执行 `docker compose up -d`：固定容器名会导致冲突失败，这是有意的保护。
- 不用 Docker 的直接运行方式（Node + systemd / NSSM）见 [Hub README](../apps/tcode-hub/README.md) 的「直接运行」。
- 换端口或域名访问：改 `compose.yaml` 的端口映射，并把环境变量 `HUB_PUBLIC_URL` 设为客户端实际访问的地址；
  客户端也要同步，见第 7 节。

## 4. 首次发布内容

以下命令在部署目录执行，`node hub.mjs` 前面加 `docker compose exec tcode-hub`。需要传入文件的命令
（插件包、模型目录等）先把文件放进 `data/incoming/`，再用容器内路径 `/data/incoming/<文件>`。

| 内容               | 命令 / 操作                                                                                        | 不做的后果                             |
| ------------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 客户端安装包与更新 | 见第 5 节                                                                                          | 客户端检查不到更新                     |
| 场景模板           | `node hub.mjs scenes import <场景文件.json>`                                                       | 新会话页没有推荐提示词与自动化任务模板 |
| 插件               | `node hub.mjs plugin add <插件.zip>`；`plugin list` / `plugin remove <名称>`                       | 插件商店里的 `tcode-hub` 市场是空的    |
| 内置模型目录       | `node hub.mjs catalog publish <目录文件.json>`；`catalog show`（首次发布 `revision` 用 32 及以上） | 客户端继续使用安装包内置的供应商模板   |
| 客户端配置         | `node hub.mjs config set <键> <JSON值>`                                                            | 使用默认下发值                         |

分享数据由客户端发布到 Hub，无需预置；管理员可用 `share list`、`share revoke <分享码>`、`share gc` 查看和清理。
`node hub.mjs doctor` 会列出场景模板、已发布插件、有效分享与内置模型目录的状态。

## 5. 发布安装包与自动更新

自动更新源就是 Hub 的静态目录 `data/static/`。**上传顺序决定客户端看到的一致性**：

1. 先放安装包（如 `TCode-0.0.6-win-x64.exe`）与 `.blockmap`；
2. 最后放 `latest.yml`（预览通道另有 `preview*.yml`；Linux ARM64 是 `latest-linux-arm64.yml`）。

客户端以 `latest*.yml` 为发现依据，先放清单会让客户端在安装包就绪前开始下载。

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
2. 各平台打包并汇总（第 2.2 节）；
3. 如果新客户端依赖新的 Hub 接口，先升级 Hub（下文），再发布客户端；
4. 按第 5 节上传，先安装包后清单；
5. 用一台旧版本客户端验证更新。

**升级 Hub**：

```bash
cd /opt/tcode-hub
docker compose stop
sudo cp -a data data.bak-$(date +%Y%m%d)   # 停机后备份，root 属主的文件需要 sudo 才能完整复制
mkdir -p /tmp/hub-new && tar xzf tcode-hub-<新版本>-linux-arm64.tar.gz --strip-components=1 -C /tmp/hub-new
(cd /tmp/hub-new && sh load-image.sh)      # latest 标签随之指向新镜像
docker compose up -d                       # 在部署目录执行，容器以新镜像重建，data 保持不变
```

新包里的 `compose.yaml` 与部署目录中的不同时，先比对再决定是否替换。数据库迁移只增不减，
数据库版本高于程序支持的版本时 Hub 拒绝启动，所以**不能降级**：需要回退时，恢复备份的 `data/` 并加载旧版本的镜像包。

**备份与恢复**：停止服务后复制整个 `data/`（数据库使用 WAL，运行中只复制 `hub.sqlite` 会漏数据）；恢复时先停止服务，
用备份覆盖 `data/` 再启动。

**日志**：`docker compose logs -f tcode-hub`，只记录方法、路径、状态码与耗时。

**换 Hub 地址或端口**：

- Hub 侧：改 `compose.yaml` 的端口映射，设置 `HUB_PUBLIC_URL`；
- 客户端接口地址：启动 TCode 前设置环境变量 `TCODE_BASE_URL`（打包时设置也可以内置进安装包，见
  [development.md](./development.md) 第 5 节）；
- 自动更新源在打包时固定：需要同时修改 `packages/desktop/scripts/update-feed.mjs` 的 `TCODE_RELEASES_URL`、
  `packages/desktop/dev-app-update.yml` 与 `packages/shared/src/tcodeEndpoint.ts` 的 `DEFAULT_TCODE_ENDPOINT_ORIGIN`，
  并重新打包。已安装的旧客户端仍会请求旧地址。

## 8. 故障排查

| 现象                                                                          | 排查                                                                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 客户端连不上 Hub                                                              | 服务器上 `curl http://127.0.0.1:51234/healthz`；通过后从客户端机器访问 `http://<服务器>:51234/healthz`，不通查防火墙与网络策略 |
| `docker compose up -d` 报容器名冲突                                           | 你不在部署目录，或已有同名容器；回到部署目录执行                                                                               |
| `data/` 里的文件无法直接修改                                                  | 容器创建的文件属主是 root，用 `sudo`；`static/` 是你创建的，可直接写                                                           |
| 客户端一直没有更新                                                            | `curl -I http://<Hub>/latest.yml`；确认版本号高于客户端、客户端不是 `TCode Preview` 测试包、预览版用户开启了预览更新选项       |
| 插件商店里没有 `tcode-hub` 的插件                                             | `node hub.mjs plugin list` 确认已发布，`doctor` 看发布状态；客户端点商店顶栏的刷新按钮                                         |
| 分享提示无法连接分享服务                                                      | Hub 未启动或客户端指向了错误的地址；查 `docker compose ps` 与客户端的 `TCODE_BASE_URL`                                         |
| Hub 启动后退出，日志出现「数据库版本 X 高于当前程序支持的版本 Y，请升级 Hub」 | 用较旧的镜像启动了已被新版本迁移过的数据；换回新镜像，或恢复备份的 `data/`                                                     |
