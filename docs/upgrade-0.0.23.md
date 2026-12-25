# TCode 0.0.23 内网更新步骤

**先升级 Hub 0.3.3，再发布 Computer Use 和远端组件，最后发布 Windows 客户端。** 旧版桌面可继续使用。更新清单一旦上传，客户端下次检查更新就能看到新版本。

适用于现有 Linux Docker Compose 部署，服务名为 `tcode-hub`，使用 `./data:/data`、端口 `51234`。下列命令在服务器同一 Bash 会话逐段执行。按现场修改前两行。需要能读取完整数据目录、写入静态目录、运行 Docker 的账号。若实际使用命名卷或其他挂载，先按实际挂载调整备份和静态目录路径。

## 1. 检查交付物和现有服务

把整个交付目录复制到服务器，放在公开的 `data/static` 之外。保留原来的 Compose 配置、令牌、地址和数据目录。此安装包的自动更新地址已固定为 `http://192.168.9.164:51234/`。请确认客户端能通过这个地址访问待升级的 Hub。修改运行时的 `TCODE_BASE_URL` 不会更改安装包中的更新地址。

```bash
PKG=/srv/releases/0.0.23
APP=/opt/tcode-hub
set -euo pipefail
case "$(uname -m)" in
  x86_64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) echo "没有对应的 Hub 镜像" >&2; exit 1 ;;
esac
(cd "$PKG" && sha256sum -c SHA256SUMS)
cd "$APP"
docker compose ps
ID=$(docker compose ps -q tcode-hub)
test -n "$ID"
docker inspect -f '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}' "$ID"
test -f data/hub.sqlite
curl -fsS http://127.0.0.1:51234/healthz
```

确认输出指向这个部署目录下的 `data`。本次已在 amd64 环境执行升级，arm64 只核验了包内容和目标架构。Windows 安装包未签名，严格许可检查仍有 13 项材料待补。按本单位发布要求确认后再继续。

## 2. 备份并升级 Hub

保留旧镜像，用交付包中的加载脚本验证并导入新镜像。新建的私有备份目录内会包含数据库和可能带有令牌的配置文件。

```bash
BACKUP="$APP/backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$APP/backups"
mkdir -m 700 "$BACKUP"
OLD=$(docker inspect -f '{{.Image}}' "$ID")
docker image tag "$OLD" "tcode-hub:before-$(basename "$BACKUP")"
printf '%s\n' "$OLD" > "$BACKUP/previous-image-id"
STAGE=$(mktemp -d)
IMAGE="tcode-hub-0.3.3-linux-$ARCH"
tar -xzf "$PKG/hub/$IMAGE.tar.gz" -C "$STAGE"
sh "$STAGE/$IMAGE/load-image.sh"
docker image inspect tcode-hub:0.3.3 --format '{{.Architecture}}'
```

确认架构一致。进入维护窗口后暂停写入并备份。若备份或校验失败，在原目录用 `docker compose start tcode-hub` 恢复原容器，停止后续步骤。

```bash
cfg=(compose.yaml)
if test -f .env; then cfg+=(.env); fi
docker compose stop tcode-hub
tar -czf "$BACKUP/before.tar.gz" "${cfg[@]}" data
tar -tzf "$BACKUP/before.tar.gz" | grep -Fx data/hub.sqlite
tar -dzf "$BACKUP/before.tar.gz"
```

如果原来在 `.env` 固定了镜像，更新其中的 `TCODE_HUB_IMAGE=tcode-hub:0.3.3`。若 Compose 直接写死镜像名，修改原服务的 `image`。保留其他配置。以下命令使用标准模板。

```bash
export TCODE_HUB_IMAGE=tcode-hub:0.3.3
docker compose config --images | grep -Fx "$TCODE_HUB_IMAGE"
docker compose up -d --no-deps --force-recreate --pull never tcode-hub
curl -fsS --retry 15 --retry-connrefused --retry-delay 2 http://127.0.0.1:51234/healthz
docker compose exec -T tcode-hub node hub.mjs doctor
```

检查数据库结构版本为 **15**，原有模型配置、插件和分享仍可用。若启动失败，在原目录查看 `docker compose logs --tail 100 tcode-hub`，先不要发布客户端。

## 3. 更新插件和远端组件

1. 用原管理令牌进入 Hub 的 `/admin`，在插件管理中上传 `plugins/` 下的原始 ZIP。已有 0.6.5 和 0.6.7 时只上传 **0.6.8**。缺少旧包时依次补齐 **0.6.5 → 0.6.7 → 0.6.8**。保留已登记的其他版本。同版本内容冲突时停止并核对原包。
2. Windows x64 搭配 Electron 44.7.0 时，0.0.18 至 0.0.22 仍取 0.6.7，0.0.23 取 0.6.8。未提供版本信息的客户端取 0.6.5。Computer Use 首次安装默认关闭。Windows Helper 目前未校验连接进程身份，仅在可信机器上按组织策略启用。其余 15 个内置包随客户端和远端 Agent 交付。
3. 发布远端组件。保留原有版本，先复制组件再放四份清单。即使只发布 Windows 桌面，WSL、Docker 和 SSH 工作区也会用到这些文件。

```bash
REMOTE="$STAGE/remote"
mkdir "$REMOTE"
tar -xzf "$PKG/remote/TCode-0.0.23-remote.tar.gz" -C "$REMOTE"
(cd "$REMOTE" && sha256sum -c SHA256SUMS)
DEST="$APP/data/static/zcode/electron/releases"
mkdir -p "$DEST"
cp -R "$REMOTE/components" "$DEST/"
cp -R "$REMOTE/0.0.23" "$DEST/"
for platform in linux-x64 linux-arm64 darwin-x64 darwin-arm64; do
  manifest="0.0.23/manifest-$platform.json"
  curl -fsS "http://127.0.0.1:51234/zcode/electron/releases/$manifest" | cmp - "$REMOTE/$manifest"
done
```

## 4. 发布 Windows x64 更新

1. 进入管理页 **更新源**，先上传 `client/TCode-0.0.23-win-x64.exe` 和同名 `.exe.blockmap`。保留旧安装包和旧差分文件。
2. 确认两份文件上传成功。用预览通道时上传 `preview.yml`，**最后上传正式通道的 `latest.yml`**。只用正式通道可跳过预览清单。
3. 从 Hub 取回正式清单和安装包核对。用一台旧版 Windows x64 客户端打开 **帮助 → 检查更新**，下载并重启，确认版本为 **0.0.23**，原会话、插件启停状态及工作区仍在。Hub 不支持 Range，回退到整包下载属于预期行为。

```bash
for file in latest.yml TCode-0.0.23-win-x64.exe.blockmap TCode-0.0.23-win-x64.exe; do
  curl -fsS "http://127.0.0.1:51234/$file" | cmp - "$PKG/client/$file"
done
```

核验结束后可清理本次解包用的 `$STAGE`。保留交付目录、备份和旧镜像。

## 异常处理

- 若需停止分发，从备份取回受影响通道原来的更新清单，先核对旧安装包仍在。已升级的客户端不会自动降级，需另发更高版本的修复包。
- Hub 已经迁移数据库时，先暂停写入并保存当前数据。确认旧程序能读取当前结构后才切换镜像。旧程序不兼容时，单独评估数据库恢复和新增数据转移，禁止直接用升级前的备份覆盖现库。
- 不执行 `docker compose down -v`，不删除旧插件或历史组件，不将数据库、令牌或备份复制到公开静态目录。
