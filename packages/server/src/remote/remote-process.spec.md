# 远端连接与进程结算

## 远端服务的原生依赖

系统凭据库由 Server 访问。部署从同一 `server-bundle` 取出 `@napi-rs/keyring` 及其目标平台的原生包，分别安装到 `~/.tcode/server/node_modules/@napi-rs/` 下对应子目录。Agent 继续使用现有凭据桥。旧版缺少整个依赖时仍可使用既有的文件密钥路径。不得为解决加载错误重置目录的系统凭据绑定。

```text
取得部署锁 → 确认 Node 可用 → 按平台选择凭据库原生包 → 安装 JS 包 → 安装 Server 入口 → 写入组件摘要
                                └─ 缺件、校验或安装失败 → 传播出错阶段，不写入成功摘要
```

SSH、WSL与Docker backend持有本次连接的实际传输资源。取消连接必须让原Promise结算，迟到ready不能复活已释放实例；不更改窗口Host、attachment、owner/lease与workspaceIdentity职责。退出没有状态码时不能当成功，已知signal映射128+信号值，完全未知为255。

WSL 通过 `wsl.exe --exec` 直接向 Bash 传递参数，禁止默认 shell 先展开部署脚本的变量和命令替换。身份探测使用不读登录配置的 Bash，在哨兵后读取发行版、用户和 HOME。部署和启动用显式的 `bash -lc`，局部变量必须由这一次 Bash 赋值和展开。发行版尽量采用系统列表中的规范写法，校验用户与 HOME，身份和发现探测失败不永久缓存。WSL 失败同时保留 stdout 和 stderr 中的可读原因，包括 UTF-16 输出。

SSH仅在keyboard-interactive明确提示动态口令或第二因子时判认证不支持；重复问Password仍是普通认证失败，不用轮数猜测。ready后的keepalive失败与握手超时分开。Docker入口可用性保持布尔探测，实际连接保留daemon原始原因，失败缓存可重试。

三个窄错误code沿现Error、Host消息与RPC既有序列化透传，不恢复SourceServer域或新服务。测试区分纯函数/受控进程、回环SSH2真实协议及本机WSL Docker实测；未运行的跨平台或完整远端Agent场景明确列为未验收。

## 桌面远端的用户配置同步

SSH、WSL 和 Docker 复用现有 stdio 握手和窗口连接。远端服务已登记六类配置同步时，在 `tcode-hello` 中声明可选的 `capabilities.userConfigSync: true`。省略表示旧端不支持，显式传入其他值应拒绝握手。桌面本机独立提供最后一次同步结果的记录服务。此能力不改变 Web 或手机连接的服务范围。

```text
远端 stdio 声明同步 → 客户端创建对应服务代理 → 窗口 Host 只注册可用代理
                                                 ↓
Renderer 按连接拼装 ← preload 转发端口 ← Main 转发该会话的能力和端口
      ├─ 支持 → 同步请求只发往对应远端，结果由本机 Host 记录
      └─ 旧端 → 远端同步服务缺席，保留旧分类入口，禁止用本机服务代替
```

同一连接重新绑定工作区时保留该能力，断开后按新握手重新判定。验收包含服务代理创建、描述符和端口传递、新旧连接切换、双向同步与断开后重读。

## 受管 worktree 能力协商与旧 Host 降级

远端受管 worktree 能力由两种握手显式声明，缺省视为不支持，不根据版本号猜测：

- HTTP `server-info` 的 `capabilities.managedWorktrees` 与 stdio `tcode-hello` 的可选 `capabilities.managedWorktrees` 均为字面量 `true`。本仓库的 `packages/server/src/http.ts`、`packages/tcode-server-cli/src/server-core/http.ts` 和新版 stdio entry 都声明为 `true`。
- `helloMessageSchema` 只校验已声明能力字段的值；旧 Host 省略 `capabilities` 或字段时仍可完成握手，显式传入非 `true` 的值按无效 hello 拒绝并带协议诊断。未知能力字段被忽略，以便后续版本扩展。
- `connectRemote` 只在 `hello.capabilities?.managedWorktrees === true` 时给 `RemoteServiceAccess` 传 `managedWorktreeService` 与 `managedWorktreeInventoryService` 选项；旧 Host 不创建代理对象，避免对不存在的频道发出请求。`RemoteConnection` 暴露解析后的 `managedWorktrees` 能力供装配方读取。
- 远端 workspace 的附件只登记 inventory：声明能力时透传远端 inventory 代理；未声明时登记固定的降级实现，`listWorktrees` / `measureWorktree` / `removeWorktree` / `pruneWorktrees` 一律以 `MANAGED_WORKTREE_UNSUPPORTED_DEVICE_ERROR`（`worktree.unsupported-device`）拒绝，`onDidChangeWorktrees` 返回空订阅。界面据此显示“该设备的版本不支持”，不把失败伪装成空列表，也不回落到本机 inventory。
- 创建入口仍只从本机 base attachment 的 worktree router 读取；远端附件不登记 `IManagedWorktreeService`。窗口 Host 的 router 只把在线、声明能力的连接加入设备服务表；旧 Host 设备保持离线/不支持语义（`supportsWorktreeCwd` 返回 false 或返回 `source-offline`）。
- 设备键统一由共享身份工具构造：`managedWorktreeDeviceKeyForTarget(target)` 与 `managedWorktreeDeviceKeyForWorkspaceIdentity(identity)` 使用同一 host 身份格式，覆盖本机、SSH、WSL（含默认/显式用户）与 Docker，并兼容旧 `remote:server:<id>:<path>`。设备身份不匹配时按离线处理，不跨设备按同名路径路由。

验收：本地测试用真实 HTTP 实例读取 `/api/server-info`，用 stdio 协议桩校验旧/新 hello 握手、非法能力字段拒绝和 `RemoteServiceAccess` 选项差异；远端附件测试校验降级实现返回固定错误常量，router 测试覆盖本地与 SSH/WSL/Docker/旧格式身份、跨设备同名路径隔离、离线冻结与释放。

## 同源远端Agent、内置模型配置与随包npm

Windows桌面不内嵌远端平台归档。生产连接仍按应用版本从内网Hub读取原manifest，并按同一组件SHA获取server、Node、Agent和运行资源；CLI显示版本不替代组件身份。远端server与Agent必须来自本次正式源，Node遵守CLI声明版本。SSH、WSL、Docker继续使用原backend、部署锁、component cache和wrapper，不新增运行时或业务状态所有者。

glm组件的`packages`目录是部署所有者管理的固定源，按原一次整目录安装至`~/.tcode/server/agents/glm/packages`。用户插件配置和seed cache仍在CLI storage的`plugins`目录，部署不修改其启用、抑制或用户文件。新归档由构建端严格验证本轮适用插件资源；运行时保留旧Browser-only归档的既有required基线，不维护第二份插件名单。

随包npm以同一glm归档中的`node-runtime/npm`目录交付，使用原installer安装到`~/.tcode/server/agents/glm/node-runtime/npm`。安装发生在Node已部署之后、wrapper及版本/SHA成功标记之前。已有Agent SHA匹配但npm必需入口缺失或被目录替代时，仍沿同一组件修复npm，不重新安装健康的bundle和packages。健康副本检查复用已部署Node，只有四个入口确为普通文件才跳过；不使用backend.exists推断文件类型。读取权限或执行错误继续上抛，不当作健康或无包。

Agent的默认内置模型配置不内嵌在CLI CJS中，必须从同一glm归档的`provider/tcode-builtin.json`安装到`agents/glm/provider/tcode-builtin.json`，沿现CLI入口相对路径读取。它与npm使用同一目录安装机制、健康SHA文件类型修复及旧归档无源兼容规则；存在目录但缺配置、坏类型或读取失败均不能跳过或写成功marker。正式验收不得用测试环境变量指定另一个内置配置来填补发布缺件。

`installDirectory.optionalSource`缺省false，旧调用行为不变。只有显式true且源目录本身确实ENOENT时才兼容跳过旧归档；不删除既有目标npm。有目录但非目录、缺package.json、bin/npm-cli.js、bin/npx-cli.js或LICENSE，以及权限、网络、校验与取消异常均必须失败，不能写成功标记。新归档必须在构建门禁证明这些入口齐全，不能用optional掩盖本轮漏打包。本地上传在原release中检查真实文件；远端下载在已核SHA的原component cache中，用已部署Node读取文件系统错误码，不因POSIX test无法区分权限与不存在而错误跳过。

```mermaid
sequenceDiagram
    participant Desktop as Windows客户端
    participant Hub as 内网Hub静态资源
    participant Installer as 原资源Installer与部署锁
    participant Remote as 远端同一安装根
    Desktop->>Hub: 应用版本manifest
    Hub-->>Installer: 固定组件SHA与archivePath
    Installer->>Remote: 原Node/server/glm与完整packages
    Installer->>Remote: 同组件npm目录检查与安装
    alt 源目录确实ENOENT的旧归档
      Installer->>Installer: 保留旧目录兼容
    else 实际异常
      Installer-->>Desktop: 原始失败，不写成功marker
    end
    Installer->>Remote: 原wrapper及版本/SHA成功标记
```

## 远端升级阶段、错误码透传与操作日志

远端连接与升级仍由窗口级 Host 的 `windowRemoteConnectionRegistry` 持有唯一连接与部署事务，服务器资源下载、校验、解压、上传、安装和重启由 `packages/server/src/remote` 在真实执行位置分类。不得把整条升级链折叠成同一种通用错误，也不得恢复 ZCode 云端更新源；发布来源继续是内网 Hub/CDN 与现有本地缓存。

### 阶段与错误码

部署阶段固定为 `preflight`（环境探测、平台支持、远端工具与配置前置检查）、`download`（manifest 或资源归档下载）、`verify`（manifest 身份、大小与 SHA-256 校验）、`extract`（tar.gz 解压与空归档检查）、`upload`（本地到远端文件/目录上传）、`install`（远端暂存替换、权限、目录复制、部署锁与成功标记）和 `restart`（启动远端 server 与握手就绪）。各阶段失败保留最具体的内层阶段；未识别错误由所在阶段映射为 `remote-preflight-failed`、`remote-download-failed`、`remote-verify-failed`、`remote-extract-failed`、`remote-upload-failed`、`remote-install-failed` 或 `remote-restart-failed`。

共享错误协议 `packages/shared/src/errors.ts` 维护唯一公开错误码白名单，包含既有认证与未知码，以及主机不可达、主机不存在、主机密钥变化、连接超时、取消、平台不支持、空间不足、权限不足和上述阶段码。错误对象同时保留 `phase`、`code`、原始 `cause` 与非空可读 `message`；跨 Host→Main 消息只透传白名单中的 `errorCode` 和合法 `phase`，未知外部码丢弃，旧 Host 不带 `code`/`phase` 的消息仍兼容。消息与持久化日志统一经过 `sanitizeRemoteConnectionLog`，不保存密码、私钥口令、完整凭据、URL 或用户路径。

安装/重启阶段中的超时文本（例如等待远端 server 就绪超时）归入当前部署阶段失败，不误报为普通网络超时；显式 `ETIMEDOUT` 仍按传输超时处理。取消连接归为 `remote-connection-canceled`。

### 操作日志生命周期

桌面 Main 是持久化操作日志的所有者，文件位于应用配置目录的 `remote-operation-logs.json`，按目标环境键的 SHA-256 摘要索引，不持久化原始目标对象中的主机地址、用户名、私钥路径等字段或凭据；日志与失败原因另按共享规则脱敏。每次连接/升级尝试先建立 `running` 记录，Host 上报的日志带阶段写入结构化条目；传输进度按共享传输键只保留最新一行，单次操作日志有上限。连接成功写为 `succeeded` 并记录就绪日志，同时清除本次失败字段，不保留误导性的失败状态；失败记录 `failed`、错误码、阶段和脱敏原因；用户取消记录 `canceled`。

Host 在 `remote-workspace-connect-failed` 中返回归一化后的错误码、阶段和原因，Main 校验并落盘；Renderer 重开连接向导时按目标或请求读取 Main 保存的最近一次操作，仅当状态为 `failed` 时恢复失败原因与操作日志，`succeeded`/`canceled` 不恢复失败样式。`requestId` 关联只存在于当前 Main 进程，应用重启后优先按目标环境键摘要恢复；表单尚未重建出目标时按最近一次操作读取，保存内容仍不包含可还原目标的原始字段。Web 平台不提供持久化查询时保持无操作行为。
