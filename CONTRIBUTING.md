# 参与贡献

TCode 用 Node 24 和 pnpm。版本以仓库根目录的 `mise.toml` 为准，当前是 Node 24.14.0、pnpm 10.33.2。

## 环境

```bash
mise install
pnpm install
```

常用命令都从仓库根目录执行：

| 用途     | 命令                      |
| -------- | ------------------------- |
| 桌面开发 | `pnpm dev:desktop`        |
| Web 开发 | `pnpm dev:web`            |
| 类型检查 | `pnpm typecheck`          |
| Lint     | `pnpm lint`               |
| 架构检查 | `pnpm architecture:check` |

CLI 在 `apps/tcode-cli`。改 CLI 时再在仓库根目录跑 `pnpm exec turbo run typecheck --cwd apps/tcode-cli` 和 `pnpm exec turbo run lint --cwd apps/tcode-cli`。
内网 Hub 在 `apps/tcode-hub`，测试用 `pnpm --dir apps/tcode-hub test`。

环境要求、测试与全量回归、打包与已知环境问题见 [docs/development.md](docs/development.md)。

## 改代码

- 改行为前先改对应 spec，写清规则、状态所有者和验收场景。
- 新增任何网络访问前先读 `AGENTS.md` 的「外联红线」：遥测与统计固定关闭，联网能力默认关闭，改完按 [docs/egress-verification.md](docs/egress-verification.md) 验证。
- 提交作者只用 `Huang <h@xnozo.com>`。不要加入 Cursor 或其他共同作者署名。
- 不要提交 API Key、Cookie、真实用户数据，也不要提交更新服务器与代码仓库之外的内部地址。

## 离线发布

安装包在各目标系统的机器上离线打包，仓库不提供 CI 发布流水线。客户端只从内网更新服务器 `http://192.168.9.164:51234/` 检查更新，完整规则见 `packages/desktop/desktop-release.spec.md`。

1. 同步修改仓库根与 `packages/desktop` 的 `package.json` 版本号。
2. 在每台目标系统的机器上打包，必须设置 `TCODE_ENV=production`：不设置时打出的是 `TCode Preview` 测试包，它不会自动更新。产物在 `packages/desktop/dist`。

   ```bash
   TCODE_ENV=production pnpm bundle:desktop -- --os <mac|win|linux> --arch <x64|arm64>
   ```

   PowerShell 写成 `$env:TCODE_ENV = "production"; pnpm bundle:desktop -- --os win --arch x64`。打包机没有外网或没有 `xz`（Windows 常见）时，`prepare:remote-assets` 会失败，另设 `$env:TCODE_SKIP_REMOTE_ASSETS = "1"`（bash 写 `TCODE_SKIP_REMOTE_ASSETS=1`）跳过它，安装包内容不受影响。

3. 把各次打包的 `dist` 放进同一目录的不同子目录，汇总成发布目录。更新说明用 Markdown 写（按 `## 新功能` / `## 问题修复` 分组），用 `--notes-file` 传入；不传则这一版没有更新说明。

   ```bash
   node packages/desktop/scripts/collect-release-assets.mjs <产物目录> <发布目录> [--notes-file <说明.md>]
   ```

4. 把发布目录里的文件复制到 TCode Hub 的静态目录（Docker 部署时是部署目录下的 `data/static/`）：先复制安装包与 `.blockmap`，最后复制 `latest*.yml` 与 `preview*.yml`。服务器上的历史安装包与 `.blockmap` 保留。Hub 不实现 Range，差分更新会退回整包下载。具体命令见 `docs/deployment.md`。

   还没有部署 Hub 时，可以用仓库自带的参考脚本临时提供这个目录（只需要 Node），启动方式与行为约束见 `packages/desktop/desktop-release.spec.md`：

   ```bash
   node packages/desktop/scripts/serve-update-feed.mjs --root <服务器上的发布目录> --port 51234
   ```

5. Hub 有变更时，另外打服务端镜像包：`pnpm --dir apps/tcode-hub package:image`（服务器是 AMD64 时加 `--platform linux/amd64`），部署与升级步骤见 `docs/deployment.md`。

## 签名

安装包默认不签名。需要签名时在打包机上设置环境变量，值不要写进仓库：

- macOS：`TCODE_ENABLE_MAC_SIGN=1`，并设置 `APPLE_SIGNING_IDENTITY`（或 `CSC_NAME`）与 electron-builder 的 `CSC_LINK`、`CSC_KEY_PASSWORD`。公证另跑 `node packages/desktop/scripts/notarize-mac-release.mjs <dist 目录>`，读取 `APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`。
- Windows：electron-builder 读取 `WIN_CSC_LINK`（`.pfx` 路径或 base64）与 `WIN_CSC_KEY_PASSWORD`。
- Linux 安装包不签名。
