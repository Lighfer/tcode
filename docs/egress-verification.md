# 零外联验证方法

目的：验证打包后的 TCode 桌面应用在没有互联网的环境里功能完整，并且不会主动向任何互联网服务器发送数据。
改动网络相关代码、合并上游、发布新版前都要执行一遍，并如实记录覆盖范围和没有覆盖的部分。

允许的外联只有三类：**回环地址**、**Hub 地址**（`TCODE_BASE_URL`，默认 `http://192.168.9.164:51234`，
自动更新也指向它）、以及**验证时由你自己配置的**内网模型与 MCP 地址。其余一律视为违规。

## 1. 判定标准

跑完第 4 节的操作清单后，以下四项同时成立才算通过：

1. **连接采样**：被测进程树没有任何非回环目标的 TCP 连接记录（允许清单内的地址除外，并在报告里列明）。
   这是覆盖 Node 侧直连的唯一手段，正向对照见第 4 节；
2. **捕获代理**：代理日志里没有任何请求，只有 `READY` 一行。代理只能看到尊重代理配置的请求，
   「获取模型列表」这类直连请求不经过它（第 2 节），所以这一项不能单独作为「没有外联」的依据；
3. **NetLog**：所有 URL 请求都指向回环地址或 Hub 地址（自动更新检查会请求 Hub 地址的 `latest.yml`），
   被解析的主机名只有 `127.0.0.1`、`localhost`，以及被 `--host-resolver-rules` 改写成 `~NOTFOUND` 的条目（见第 7 节）；
4. **Hub 桩**：只收到设计内的请求（客户端配置、场景、受管模型、会话分享能力查询、插件及技能市场、内网模型用量等），没有审计或外部遥测类路径。`POST /api/v1/client/usage` 仅可发往当前 Hub，内容遵守 `apps/tcode-hub/hub.spec.md` 的最小用量契约。

## 2. 原理

| 手段                                     | 拦截的对象                                                                                                                                                                   | 局限                                                                                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--host-resolver-rules`                  | Chromium 网络栈（渲染层、webview、更新检查等）对非回环主机名**和 IP 字面量**的解析，一律失败并留下记录（实测：自动更新检查的 Hub 地址 `192.168.9.164` 被改写成 `~NOTFOUND`） | 只覆盖 Chromium 网络栈，不覆盖 Node 进程自己发起的连接                                                                                                                         |
| `HTTP_PROXY` 等 + `NODE_USE_ENV_PROXY=1` | 尊重环境代理的 Node 请求进入只记录不转发的代理                                                                                                                               | 实测不覆盖 host 的「获取模型列表」：环境变量和设置里的「HTTP 代理」两种配置都试过，该请求仍是直连，代理日志为空，靠连接采样兜底。模型对话、MCP、Agent 是否经过代理没有逐一验证 |
| 连接采样                                 | 被测进程树里任何非回环的 TCP 连接（含直接写 IP 的地址）                                                                                                                      | 轮询间隔内建立又关闭的极短连接可能漏掉                                                                                                                                         |
| NetLog                                   | Chromium 侧发起过的 URL 请求与解析过的主机名                                                                                                                                 | 只覆盖 Chromium 网络栈                                                                                                                                                         |

三种手段互相补位，缺任何一种，结论都要收窄。

## 3. 准备

1. 使用打包产物（Windows：`packages/desktop/dist/win-unpacked/TCode.exe`；macOS / Linux 用对应的解包产物），
   不用开发态：开发态的更新、数据目录和身份都不同。
2. 隔离数据：用第 5 节的环境变量把数据目录、用户目录都指到一个临时目录，避免污染真实数据，
   也避免和已安装的 TCode 争用 Electron 单实例锁。另显式设置 `TCODE_SKIP_SYSTEM_INTEGRATION=1`，
   阻止测试启动及切换语言时注册协议、Finder 服务，并让 Explorer 菜单的启动对账不读写注册表（该菜单默认不注册）；
   独立数据目录本身不会隔离这些系统入口。设置页的「资源管理器右键菜单」开关是用户的显式操作，不受该变量约束：
   点击会写入或删除真实用户的 `HKCU\Software\Classes\Directory\shell\TCode.OpenInTCode` 与 `...\Drive\shell\TCode.OpenInTCode`。
   零外联验证用不到这个开关，驱动脚本不要点击它；需要验证开关本身时，先取得用户同意，记录前后注册表状态并在结束时恢复。
3. 启动三个本机辅助进程（脚本见第 6 节）：捕获代理（默认端口 9556）、Hub 桩（任选端口）、连接采样。
4. 内网模型：验证对话链路时可以使用真实内网模型，它的地址属于允许清单，要在报告里列出。

## 4. 操作清单

用 Playwright 的 `_electron.launch` 驱动界面（`playwright-core` 已在依赖里；驱动进程自己不在被测进程树内，
它打开的调试口默认只监听回环地址，不影响采样）：

```js
import { _electron } from "playwright-core";
const app = await _electron.launch({
  executablePath: exe,
  args,
  env: { ...process.env, ...env },
  timeout: 120000,
});
const page = await app.firstWindow();
```

覆盖至少以下场景，每一步都留意代理与采样输出：

1. 启动并打开一个工作区，空闲等待 1～2 分钟（覆盖启动期任务，例如启动时的更新检查；每小时一次的轮询不在这个时间窗内）；
2. 打开设置的各个页面（常规、外观、模型设置、MCP 服务器、插件、技能、使用统计等）；
3. 添加内网模型（设置 → 模型设置 → 添加供应商 → 创建自定义供应商），发起对话，含一次工具调用；
4. 打开插件商店，Hub 可用与不可用各测一次；
5. 会话分享：Hub 不可达时的预检提示，Hub 可用时的发布与导入；
6. 帮助 → 检查更新；
7. 网页抓取、网页抓取的内网访问与网络搜索保持默认关闭，确认关闭状态下没有相关请求；单独打开网页抓取后，确认回环、私网地址仍被拒绝且没有发出请求；
8. 正常退出应用。

另外实际打开内置终端并等待 shell 完成启动。`TerminalService` 必须在启动前固定关闭
PowerShell 自身的更新检查和遥测；连接采样应包含终端 shell，不能只过滤 Electron 可执行文件。
验收报告保留首次失败的采样以及修复后产物的复测证据。

模型请求还需验证三种 API 的流式与普通请求均携带当前版本 `TCode` User-Agent。用量投递需覆盖离线重试、重启补传、修订去重和 Hub 切换；不含对话、路径或密钥。Hub 管理页的当前人员标签查询只允许由 Hub 请求指定的内网目录接口，不在客户端另发请求；接口失败不得影响统计或终端查看。

首次运行还需覆盖 Hub 推荐配置的成功、空列表、404、3 秒超时、探测失败回滚与已有供应商跳过场景。
新增请求只有 `GET {Hub}/api/v1/client/provider-presets`，只发往 `resolveRuntimeTCodeEndpointOrigin()` 解析的 Hub；
应核对捕获的请求不含请求体、凭据、设备或用户标识，仅设置 `Accept: application/json`。响应含管理员登记的 Key，
保存证据时不要记录真实 Key。自动创建之后的探测请求只允许发往管理员登记且受信任的模型接口。

**正向对照**：为确认这套方法能发现问题，做两个对照，任何一个看不到都说明方法失效，前面的「通过」结论不可信：

- **连接采样（Node 侧直连）**：添加一个 Base URL 指向不可路由 IP 的供应商（如 `http://192.0.2.1/v1`）并点「获取模型列表」，
  `conn.jsonl` 里应当出现 host 进程对 `192.0.2.1:80` 的连接记录。
  不要用 `http://example.invalid/v1`：`.invalid` 域名在系统 DNS 阶段就失败，没有任何 TCP 连接，三种手段都看不到，
  也没有进入代理（实测），拿它当对照会误判方法失效或误判通过。
- **NetLog（Chromium 侧）**：启动时的自动更新检查会请求 Hub 地址，NetLog 里应当出现
  `GET http://192.168.9.164:51234/latest.yml?...`，且解析的主机名是 `~NOTFOUND:51234`（被 `--host-resolver-rules` 改写）。

## 5. 启动参数与环境变量

Chromium 参数：

```text
--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost
--log-net-log=<netlog.json 路径>
--net-log-capture-mode=Default
--open-workspace <工作区目录>
```

环境变量（PowerShell 写法，启动前在同一个会话里设置；路径均在一个临时根目录 `$root` 之下）：

| 变量                                                                   | 取值                                        | 作用                                               |
| ---------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------- |
| `TCODE_DESKTOP_APPLICATION_NAME`                                       | 任意不同于 `TCode` 的名字，如 `TCodeEgress` | 避开与已安装 TCode 的单实例锁与 userData           |
| `TCODE_DESKTOP_USER_DATA_DIR`                                          | `$root\userdata`                            | Electron userData                                  |
| `TCODE_DESKTOP_HOME_DIR`、`TCODE_DATA_BASE_DIR`、`USERPROFILE`、`HOME` | `$root\home`                                | 用户目录与业务数据根                               |
| `TCODE_HOME`                                                           | `$root\home\.tcode`                         | 业务数据目录                                       |
| `TCODE_SKIP_SYSTEM_INTEGRATION`                                        | `1`                                         | 测试进程不自动注册系统入口；正常运行默认仍注册     |
| `APPDATA`、`LOCALAPPDATA`                                              | `$root\home\AppData\Roaming` / `...\Local`  | 避免写入真实用户配置                               |
| `HTTP_PROXY`、`HTTPS_PROXY`（大小写各设一份）                          | `http://127.0.0.1:9556`                     | 指向捕获代理（覆盖范围见第 2 节的局限）            |
| `NO_PROXY`（大小写各设一份）                                           | `127.0.0.1,localhost`                       | 回环地址不经代理                                   |
| `NODE_USE_ENV_PROXY`                                                   | `1`                                         | 让 Node 内置的 `fetch` 与 `http(s)` 使用上面的代理 |
| `TCODE_BASE_URL`                                                       | `http://127.0.0.1:<Hub 桩端口>`             | 让接口请求落到 Hub 桩，便于查看内容                |

## 6. 辅助脚本

辅助脚本、日志、截图、隔离数据与测试夹具均存放在仓库根 `.agent-runtime/` 下；测试进程的 `TEMP`、`TMP`
也指向该目录。清理范围应仅包含本次生成的资料，构建产物只保留最新版。

**捕获代理**（`netcap-proxy.mjs`，`node netcap-proxy.mjs 9556 proxy.jsonl`）：只记录目标并一律返回 502，不向任何外部转发。

```js
import { appendFileSync } from "node:fs";
import http from "node:http";

const [port, logFile] = [Number(process.argv[2] ?? 9556), process.argv[3]];
const record = (entry) =>
  appendFileSync(logFile, `${JSON.stringify({ t: new Date().toISOString(), ...entry })}\n`);

const server = http.createServer((req, res) => {
  record({ kind: "HTTP", method: req.method, url: req.url });
  req.resume();
  res.writeHead(502, { "content-type": "text/plain" });
  res.end("blocked by capture proxy");
});
server.on("connect", (req, socket) => {
  record({ kind: "CONNECT", target: req.url });
  socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
});
server.listen(port, "127.0.0.1", () => record({ kind: "READY", port }));
```

**Hub 桩**（`hub-stub.mjs`，`node hub-stub.mjs 9557 hub.jsonl`）：记录方法、路径、请求头和请求体前 2KB，统一返回 404。

```js
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const [port, outFile] = [Number(process.argv[2]), process.argv[3]];
createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8").slice(0, 2048);
    const entry = {
      t: new Date().toISOString(),
      method: req.method,
      url: req.url,
      headers: req.headers,
      body,
    };
    appendFileSync(outFile, `${JSON.stringify(entry)}\n`);
    res.writeHead(404, { "content-type": "application/json" });
    res.end('{"code":404,"message":"capture-only"}');
  });
}).listen(port, "127.0.0.1");
```

**连接采样**（Windows，`conn-sampler.ps1`）：每 250 毫秒枚举被测进程树的对外 TCP 连接，只记录非回环目标，出现停止文件后退出。
macOS / Linux 可用 `lsof -nP -iTCP` 或 `ss -tnp` 过滤同一进程树，这两种写法没有实测。

```powershell
param([string]$ExeLike, [string]$OutFile, [string]$StopFile, [int]$IntervalMs = 250)
$seen = @{}
while (-not (Test-Path -LiteralPath $StopFile)) {
  $procs = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like $ExeLike })
  $ids = @{}
  foreach ($p in $procs) { $ids[[int]$p.ProcessId] = $p.CommandLine }
  Get-NetTCPConnection -ErrorAction SilentlyContinue |
    Where-Object { $ids.ContainsKey([int]$_.OwningProcess) -and $_.RemoteAddress -notin @("127.0.0.1", "::1", "0.0.0.0", "::") } |
    ForEach-Object {
      $key = "$($_.OwningProcess)|$($_.RemoteAddress)|$($_.RemotePort)"
      if (-not $seen.ContainsKey($key)) {
        $seen[$key] = $true
        $line = @{ t = (Get-Date).ToString("o"); pid = $_.OwningProcess; remote = "$($_.RemoteAddress):$($_.RemotePort)"; state = "$($_.State)" } | ConvertTo-Json -Compress
        Add-Content -LiteralPath $OutFile -Value $line -Encoding utf8
      }
    }
  Start-Sleep -Milliseconds $IntervalMs
}
```

用法：`pwsh -NoProfile -File conn-sampler.ps1 -ExeLike "<被测 TCode.exe 的完整路径>" -OutFile conn.jsonl -StopFile stop.flag`；
验证结束后创建 `stop.flag` 让它退出。`-ExeLike` 要写完整路径：写成 `*\win-unpacked\TCode.exe` 会把同一台机器上其他项目的解包产物也采进来，造成误报。

**NetLog 汇总**（`netlog-summary.mjs`，`node netlog-summary.mjs netlog.json`）：应用被强制结束时 NetLog 的 JSON 可能没有闭合，
脚本会容错解析。

```js
import { readFileSync } from "node:fs";

function parseLenient(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    const match = /position (\d+)/.exec(String(error.message));
    if (match) return JSON.parse(text.slice(0, Number(match[1])));
    return JSON.parse(`${text.replace(/,\s*$/, "")}]}`);
  }
}
const log = parseLenient(readFileSync(process.argv[2], "utf8"));
const types = Object.fromEntries(
  Object.entries(log.constants.logEventTypes).map(([name, id]) => [id, name]),
);
const urls = new Map();
const hosts = new Map();
for (const event of log.events) {
  const name = types[event.type];
  const params = event.params ?? {};
  if (name === "URL_REQUEST_START_JOB" && params.url) {
    const key = `${params.method ?? "?"} ${String(params.url).replace(/(\?[^ ]{0,80}).*/, "$1")}`;
    urls.set(key, (urls.get(key) ?? 0) + 1);
  }
  const host = params.host ?? params.hostname;
  if (host && /HOST_RESOLVER/.test(name ?? ""))
    hosts.set(String(host), (hosts.get(String(host)) ?? 0) + 1);
}
console.log("=== URL 请求");
for (const [key, count] of [...urls].sort()) console.log(String(count).padStart(3), key);
console.log("=== 被解析的主机名");
for (const [host, count] of [...hosts].sort()) console.log(String(count).padStart(3), host);
```

## 7. 已知现象与局限

- NetLog 里会出现 `~NOTFOUND:80` 的解析记录。实测它们与 `WPAD DHCP` 事件挂在同一个 source 上，
  推断是 Chromium 的系统代理自动发现（WPAD），不是业务地址；`--host-resolver-rules` 把它改写成 `~NOTFOUND` 后解析失败。
  判定时把它单独列出，不算业务外联。
- 验证参数会让启动期的自动更新检查失败：日志里出现 `[auto-update] error: Error: net::ERR_NAME_NOT_RESOLVED`，
  这是 `--host-resolver-rules` 把 Hub 地址改写成 `~NOTFOUND` 的结果，不是业务错误。检查更新请求本身仍能在 NetLog 里看到。
- 没有网卡级抓包（如 Wireshark、`pktmon`）。结论只来自应用层视角、连接采样与代理记录；
  采样有轮询间隔，可能漏掉极短的连接。
- 没有覆盖：操作系统自身与杀毒软件的流量、用户在终端里自行运行的命令（例如 `git`、`npm`）、
  用户自己配置的互联网模型或 MCP 服务、Hub 服务端本身。
- 「完全访问」权限下，模型代用户执行的命令行（例如 `curl`、`npm`）由终端子进程直接联网，不经联网开关，也不进入
  Chromium NetLog。0.0.18 功能测试里，一个处于完全访问权限的会话中模型用 `curl` 访问了 npm 仓库并得到 200。
  验证零外联时，会话不要授予完全访问，或把这类会话的命令行流量单独列出；不能把「应用代码没有主动发起」写成「没有外联」。
- 连接采样里的 ESTABLISHED 只证明发起了连接，不证明对端存在。0.0.18 的测试机出口网关对任意目的地址都完成握手，
  文档保留地址 `192.0.2.1:80` 也显示 ESTABLISHED。验证前先对 `192.0.2.1` 做一次对照：同样出现 ESTABLISHED，
  说明环境没有网络层隔离，零外联只能靠应用自身的开关与解析规则保证，报告里的允许清单地址也只是按目的地址归类。
- 已知曾被这套方法发现并修复的问题：Chromium 在 Session 创建后从公网下载拼写词典，
  见 `packages/desktop/src/main/desktopSpellcheckPolicy.ts`。同类的 Chromium 内置联网行为（组件更新、后台网络服务）
  需要在新版 Electron 升级后重新验证。
- CLI 以 `--browser-use=headless` 启动时，Agent 用系统已安装的 Chrome 或 Edge 作为托管浏览器（`cdp` 后端）。
  这个浏览器进程自身会访问厂商服务，属于已知外联，目前没有处理：
  - 对照实验只用 Playwright 加与 CLI 相同的启动参数拉起浏览器并访问回环页面，不含任何 TCode 逻辑。
    Chrome 156.0.8078.74 的 NetLog 出现 `clients2.google.com`、`update.googleapis.com`、`dl.google.com`、`www.gstatic.com`、
    `accounts.google.com`、`www.google.com`、`content-autofill.googleapis.com`；
    Edge 156.0.4314.58 出现 `edge.microsoft.com`、`www.bing.com`。两者的连接采样都看到 3 条非回环 443 连接，
    进程均为浏览器自己的 NetworkService。
  - 完整运行 CLI 时的进程树采样里，非回环 443 连接全部属于浏览器 NetworkService，CLI 自身与插件 MCP 进程没有
    （300ms 轮询采样，不是网卡级抓包，可能漏掉瞬时连接）。
  - Playwright 默认带的 `--disable-background-networking`、`--disable-component-update`、`--disable-sync` 不能阻止品牌版浏览器的这些请求。
  - 桌面应用的应用内浏览器（Electron webview）不走这条路径，不受影响。
  - 验证 headless 时，请把浏览器 NetworkService 进程的请求单独列为「浏览器自身外联」，不要与 TCode 进程的外联混在一起，
    也不能把「应用代码没有主动发起」写成「没有外联」。可选的处置方案（改用自带 Chromium、用 `--host-resolver-rules` 屏蔽厂商服务域名等）
    各有离线分发或版本维护成本，尚未决定。
- 自动更新检查会请求 Hub 地址（默认 `192.168.9.164:51234`）。按本文的参数验证时，请求在解析阶段就被改写失败，
  连接采样里不会出现它，只能在 NetLog 里看到；不带 `--host-resolver-rules` 运行时，Hub 不可达则采样里应当出现该目标的连接尝试（推断，本次没有实测）。
  两种情况都属于允许清单，报告里按「Hub 地址」列出即可。
- 本地崩溃转储：`TCODE_ARMS_RUM_ENDPOINT` 为空（默认）时，主进程启动只落盘的 `crashReporter`，进程树里会多一个
  `--type=crashpad-handler` 子进程。它的命令行带占位地址 `--url=https://tcode.invalid/local-crash-only`（`.invalid` 是保留顶级域，
  按规范不会解析到真实主机），Crashpad 数据库 `crash/live/settings.dat` 偏移 8 的选项字为 0，即关闭上传。
  该进程不走 Chromium 网络栈，NetLog 与捕获代理都看不到它，只能靠连接采样确认它存活期间没有非回环连接；
  采样时要记录命令行含 `--type=crashpad-handler` 的进程是否出现过，避免采样根本没覆盖到它。
  验证崩溃路径：隔离环境里让主进程执行 `process.crash()`，确认 `crash/live/reports` 出现 `.dmp`，重启后归档到 `crash/archive`
  并带 `.dmp.json`，全程没有非回环连接。

<!-- upstream-sync-aac475 -->

## 本轮插件页面与 Gen UI 的追加场景

在当前生产包上分别覆盖：未配置模型/MCP/页面网络的启动；本地模型与显式 MCP；纯本地 MCP 页面；默认关闭时声明外部资源的页面；开启后允许的内网 HTTP/WS；同源不同端口和未列地址；关闭开关时已有 WebSocket；代理更改或失败；实例销毁和维护暂停；Gen UI 固定脚本完整及缺失。

请求应同时满足用户允许源与资源 CSP。HTTP/WS 内网来源是用户显式配置后的允许项，不能因为请求出现就判为异常，也不能把它混同于应用主动访问互联网。Gen UI 的固定 CDN URL 只应重定向为同实例随包脚本，不能到达外部服务器。所有新 partition 都要检查 Chromium 默认联网及拼写策略。

报告记录实际场景、允许来源、阻止项、进程树、NetLog、代理和连接采样；解释未覆盖的网卡抓包、硬件或外部服务。源码扫描及单元测试通过不能替代打包产物的运行证据，真实页面夹具也不能替代完整生产包的启动和升级结果。

<!-- aac475-final-notes -->

本轮采集把基线和正对照分开记录。最新生产包的更新检查仍请求固定 Hub 的 http://192.168.9.164:51234/latest.yml，属于项目允许地址；隔离运行时该地址被解析规则拦截，须区分请求尝试与实际连接。Renderer 与 Node 侧同时核查，默认额外联网关闭的结果不等同于已验证用户启用所有外部插件。使用 session 或全局 NetLog API 时须显式开始并完成保存，不能把空文件当作无请求证据。
