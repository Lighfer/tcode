# 桌面在线更新

## 行为

正式桌面包的产品版本来自仓库根与 `@tcode/desktop` 的 `package.json`，编译期打进 `__TCODE_VERSION__`。git tag 不是运行时版本源。

打包应用检查更新时只问内网更新服务器 `http://192.168.9.164:51234/`（electron-updater generic provider）。不再请求 `zcode.z.ai` 的 electron manifest，也不再走官方 CDN feed。启动时检查一次，之后每小时轮询一次。

```text
设置 receivePreviewUpdates
        │
        ▼
applyDesktopUpdateFeed（唯一 feed 所有者）
        │
        ├─ 正式包：generic provider，url 固定为更新服务器地址
        │
        └─ 未打包且提供 TCODE_UPDATE_FEED_URL / --tcode-update-feed-url
              → 覆盖 generic url（本地联调）
        │
        ▼
applyDesktopUpdateChannel（唯一通道所有者，每次检查前按设置写入）
        │     stable  → autoUpdater.channel = latest，读 latest*.yml
        │     preview → autoUpdater.channel = preview，读 preview*.yml
        │
        ▼
electron-updater checkForUpdates / downloadUpdate
```

- 正式包忽略更新源覆盖，避免环境变量把更新请求改道
- `TCode Preview` 身份仍禁用自动更新；本规则只约束正式 `TCode` 包
- 通道只靠 manifest 文件名区分：`latest*.yml` 只含正式版；`preview*.yml` 含预览版，发布正式版时也会同步写入同一份内容，preview 用户因此不会落后于正式版。版本号含 `-`（如 `0.0.2-preview.1`）视为预览版
- `autoUpdater.channel` 的 setter 会打开 electron-updater 的 `allowDowngrade`，`applyDesktopUpdateChannel` 赋值后必须复位为 false，避免从 preview 切回 stable 时把已安装的较新预览版“更新”成较旧的正式版
- 开发态 `dev-app-update.yml` 指向同一更新服务器；安装包地址由 manifest 里的相对路径与更新服务器地址拼出
- 更新源是明文 HTTP：manifest 里的 sha512 只校验下载完整性，不证明来源，更新服务器必须限定在受信内网。发布与服务器要求见 `packages/desktop/desktop-release.spec.md`
- Linux 更新清单文件名跟 electron-updater 一致：x64 读 `latest-linux.yml`（preview 为 `preview-linux.yml`），arm64 读 `latest-linux-arm64.yml`（preview 为 `preview-linux-arm64.yml`）
- 待安装版本的更新说明来自 manifest 的 `releaseNotes`（Markdown）字段；当前已安装版本以随包 `clientReleaseNotes.json` 为准，非空内容用于更新完成或手动安装后的首次展示，确认后不重复。客户端更新记录不包含使用统计上报或 Hub 功能更新，具体规则见 `packages/desktop/desktop-release.spec.md`
- 检查更新失败时，主进程日志必须写出底层错误的 message 与 stack：主进程日志对 Error 参数展开 name / message / stack / cause，不能写成 `{}`（原因：Error 的 message、stack 不可枚举，直接 `JSON.stringify` 得到空对象）。界面提示对连接类失败（Hub 未启动、连接被拒绝、域名无法解析等）显示中文原因，其余错误保留底层原文

## 所有者

`applyDesktopUpdateFeed` 是更新源的唯一写入点，`applyDesktopUpdateChannel` 是通道的唯一写入点。`resolveDesktopUpdateFeed` 只做纯解析。菜单、IPC、下载状态仍由 `autoUpdater.ts` 持有。

## 验收

- 正式包 checkForUpdates 使用 generic provider，url 为更新服务器地址，不访问 `/api/v1/releases/electron/manifest`
- 未开 preview 时 channel 为 `latest`；开启后为 `preview`；两种通道下 `allowDowngrade` 都为 false
- 正式包传入更新源覆盖时被忽略并打 warn
- 未打包开发构建可以使用 generic URL 覆盖
- Hub 不可达时点“检查更新”，日志里能看到底层错误原文，界面提示为中文原因，而不是 `net::ERR_CONNECTION_REFUSED`

## 安装交接的唯一状态

Main 使用 idle、preparing、installing、recovering 表示安装接纳与退出交接。接纳已下载包时立即锁定目标，迟到的检查结果、进度、下载完成及检查错误不能替换该目标；原生 staging 错误仍应使失败包失效。下载的 ready 仅在 downloadUpdate 成功后发布，不能把同步到达的事件误当作缓存写入成功。

退出准备必须完成后才交给安装器。安装入口返回不表示进程已退出，成功交接后保留 installing 到进程退出，阻止迟到的检查结果、下载结果与重复安装命令重新准入；不再由 `before-quit` 在普通退出时自动触发安装。准备或安装失败后，若服务已进入退出链路则只安排一次重启恢复，不能留下没有 Host/Agent 的窗口。源地址和通道仍由现有 TCode Hub 入口持有。本轮测试只能使用替身安装器和隔离应用，不执行真实安装或覆盖用户安装。
