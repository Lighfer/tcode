export const DEFAULT_PLATFORM = "linux/arm64";
const IMAGE_REPOSITORY = "tcode-hub";

/** 受支持的目标平台：ELF `e_machine` 用于静态自检确认镜像内二进制与平台一致。 */
const PLATFORMS = new Map([
  ["linux/arm64", { archiveSuffix: "linux-arm64", architecture: "arm64", elfMachine: 183 }],
  ["linux/amd64", { archiveSuffix: "linux-amd64", architecture: "amd64", elfMachine: 62 }],
]);

export function resolvePlatform(platform) {
  const info = PLATFORMS.get(platform);
  if (!info) {
    throw new Error(
      `不支持的平台: ${JSON.stringify(platform)}（支持: ${[...PLATFORMS.keys()].join("、")}）`,
    );
  }
  return { platform, ...info };
}

/** `docker info` 的 Architecture 字段到平台的映射，用于判断构建机能否原生运行目标平台的容器。 */
const DOCKER_ARCHITECTURES = new Map([
  ["x86_64", "linux/amd64"],
  ["aarch64", "linux/arm64"],
]);

export function platformOfDockerArch(architecture) {
  const platform = DOCKER_ARCHITECTURES.get(architecture);
  if (!platform) throw new Error(`无法识别的 docker 架构: ${JSON.stringify(architecture)}`);
  return platform;
}

export const imageTags = (version) => [
  `${IMAGE_REPOSITORY}:${version}`,
  `${IMAGE_REPOSITORY}:latest`,
];

export const packageName = (version, platform) =>
  `${IMAGE_REPOSITORY}-${version}-${resolvePlatform(platform).archiveSuffix}`;

/** 包内文本会在 Linux 上执行或阅读，Windows 构建机产出的 CR 必须清掉。 */
export const normalizeLineEndings = (text) => text.replace(/\r\n?/gu, "\n");

/** 输出 `sha256sum -c` 兼容的清单：`<64 位十六进制>␠␠<文件名>`，按文件名排序保证结果稳定。 */
export function formatSha256Sums(entries) {
  return [...entries]
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    .map(({ name, sha256 }) => {
      if (!/^[0-9a-f]{64}$/u.test(sha256)) {
        throw new Error(`${name} 的 SHA-256 不是 64 位十六进制: ${sha256}`);
      }
      return `${sha256}  ${name}\n`;
    })
    .join("");
}

export function renderLoadScript() {
  return normalizeLineEndings(`#!/bin/sh
# 校验包内文件并加载 TCode Hub 镜像。用法：sh load-image.sh
set -eu
cd "$(dirname "$0")"

echo "校验包内文件..."
sha256sum -c SHA256SUMS

echo "加载镜像（体积较大，可能需要一两分钟）..."
docker load -i image.tar

echo "镜像已加载。下一步：mkdir -p data/static && docker compose up -d"
`);
}

export function renderReadme({ version, platform }) {
  const name = packageName(version, platform);
  return normalizeLineEndings(`TCode Hub 服务端部署包
版本：${version}　平台：${platform}
镜像：${IMAGE_REPOSITORY}:${version}（同时带 latest 标签）

一、前置条件
  - Docker Engine 与 Docker Compose v2（docker compose version 可用）。
  - 服务器不需要互联网，也不需要源码或 Node 环境。
  - 防火墙放行 TCP 51234，客户端通过该端口访问 Hub。

二、首次部署
  1. 选定一个长期使用的部署目录（数据目录 data 也在其中，之后升级、运维都回到这里），
     例如 /opt/tcode-hub，把包解压进去：
       mkdir -p /opt/tcode-hub
       tar xzf ${name}.tar.gz --strip-components=1 -C /opt/tcode-hub
       cd /opt/tcode-hub
  2. 校验包内文件并加载镜像（docker 需要 sudo 时在命令前加 sudo）：
       sh load-image.sh
  3. 创建数据目录。请手工创建，避免 Docker 以 root 身份创建后管理员无法直接拷贝文件：
       mkdir -p data/static
  4. 启动：
       docker compose up -d
  5. 验证：
       curl http://127.0.0.1:51234/healthz
       docker compose exec tcode-hub node hub.mjs doctor
     /healthz 应返回 {"status":"ok","service":"tcode-hub"}。

三、常用操作（均在部署目录执行）
  - 查看日志：docker compose logs -f tcode-hub
    健康检查、控制同步与用量上报成功时只每分钟汇总一行「运行状态」，失败时仍逐条记录；
    compose.yaml 已把容器日志限制为单文件 20 MB、最多 5 个文件，部署目录中的旧 compose.yaml
    不会自动获得这项限制，升级时按「四、升级」里的比对步骤更新。
  - 发布自动更新：把安装包与 .blockmap 放进 data/static/，最后放 latest.yml。
  - 管理命令：docker compose exec tcode-hub node hub.mjs <命令>
    常用命令：plugin add、skill build、skill import、scenes import、config set、share list、doctor。
    需要传入文件的命令，先把文件放进 data/incoming/，再使用容器内路径 /data/incoming/<文件>。
  - 反向代理或域名访问：设置 HUB_PUBLIC_URL（必须与客户端服务端点同源），可写入
    compose.yaml 同目录的 .env 文件：HUB_PUBLIC_URL=http://hub.internal:8080

四、升级
  1. 把新版本的包解压到任意临时目录，在该目录执行 sh load-image.sh，加载新镜像（latest 标签随之指向新镜像）。
  2. 回到部署目录执行 docker compose up -d，容器以新镜像重建，data 目录保持不变。
  3. 新包里的 compose.yaml 与部署目录中的不同时，先比对再决定是否替换。
  不要在别的目录执行 docker compose up -d：compose.yaml 使用固定容器名 tcode-hub，
  在别处启动会因容器名冲突而失败，这是有意的保护，避免误把数据目录切换到另一个位置。
  数据库迁移只增不减，因此不能降级到更低版本的镜像。
  含按日汇总表的版本首次启动要读取并汇总全部用量明细，耗时随明细行数增长（本机 40 万行约 8 秒，数据库文件增大约 150 MB，
  迁移期间 WAL 另占约 150 MB，升级前预留约 300 MB 空间）；
  这段时间 Hub 尚未监听端口，请不要因为暂时连不上而重复重启容器。

五、备份
  执行 docker compose stop tcode-hub 后复制整个 data 目录。数据库使用 WAL，
  服务运行时只复制 hub.sqlite 会漏掉尚未合并的数据。

六、端口冲突
  修改 compose.yaml 中 ports 左侧的端口。此时客户端的服务端点也需要同步调整。
`);
}
