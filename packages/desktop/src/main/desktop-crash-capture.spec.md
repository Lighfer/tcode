# 桌面本地崩溃转储

## 背景及规则

Main 进程或 Chromium 子进程发生原生崩溃时，Crashpad 写出 minidump。TCode 运行时不得主动访问互联网，转储只落本地，不上传，内网 Hub 也不接收转储。

`appCrashCaptureBootstrap.ts` 曾把 `remoteCrashReporterEnabled` 写死为 `true`，含义是“ARMS 已接管远端上报，不再启动本地 `crashReporter`”。但 ARMS 的真正启用条件是遥测总开关开启且 `TCODE_ARMS_RUM_ENDPOINT !== ""`；该端点默认为空且 `TCODE_TELEMETRY_ENABLED` 固定为 `false`，`appARMSBootstrap.ts` 以 `enable: false` 初始化，不会启动 `crashReporter`。默认配置下 Crashpad 因此从未启动，主进程崩溃后没有任何转储可供分析（日志里只有 `remoteCrashReporterEnabled=true`）。

规则：`remoteCrashReporterEnabled` 与 ARMS 的启用条件一致，必须同时满足遥测总开关开启与端点非空。

- 遥测总开关关闭（固定）或端点为空：`initializeCrashCapture` 启动仅本地的 `crashReporter`，`uploadToServer` 为 `false`，`submitURL` 是 `.invalid` 占位地址，不会到达任何主机。
- 遥测总开关开启且端点非空：ARMS 的 crash collector 启动并接管 `crashReporter`，本地不重复启动。
- `TCODE_TELEMETRY_ENABLED` 仍固定为 `false`。本规格不新增任何上报通道，也不改变 ARMS 的启用条件。

## 所有者及接口

- `appCrashCaptureBootstrap.ts` 是启动条件的唯一决策点，求值早于 `appARMSBootstrap.ts`，此时 `desktopEarlyDataBaseDirBootstrap` 已注入数据目录。条件由 `desktopCrashReporterPolicy.ts` 的 `isRemoteCrashReporterEnabled` 给出，本地 `crashReporter` 的启动参数由同文件的 `resolveLocalCrashReporterOptions` 给出；该文件不导入 Electron 运行时，因此能被单元测试加载。
- `desktopCrashCapture.ts` 的 `initializeCrashCapture` 负责建目录、设置 `crashDumps` 路径、归档和调用 `crashReporter.start`，每个进程只启动一次。
- 目录位于 `getAppConfigDir()/crash`，默认 `~/.tcode/v2/crash`，设置 `TCODE_DATA_BASE_DIR` 时在其下的 `.tcode/v2/crash`。`live` 是 Crashpad 数据库，Windows 的转储在其下的 `reports/`。下次启动，以及 `render-process-gone`、`child-process-gone` 之后的两次延迟检查，会把已稳定的转储复制到 `archive`，并为每份写 `<名称>.dmp.json`（崩溃注解与 V8 OOM 汇总）。
- 归档最多保留 5 份且总量不超过 100 MB，超出时先清除最旧的。清理只作用于 `archive`，不触碰仍由 Crashpad 管理的 `live`。
- 启动日志写 `[crash-capture] configured remoteCrashReporterEnabled=<值> stagingDir=… archiveDir=…`；本地 `crashReporter` 启动时另写 `[crash-capture] local crashReporter started without remote upload`。

```mermaid
sequenceDiagram
  participant Boot as appCrashCaptureBootstrap
  participant Policy as desktopCrashReporterPolicy
  participant Capture as initializeCrashCapture
  participant Crashpad as crashReporter
  participant ARMS as appARMSBootstrap
  Boot->>Policy: isRemoteCrashReporterEnabled(端点, TCODE_TELEMETRY_ENABLED)
  Policy-->>Boot: 仅遥测开启且端点非空为 true，否则 false
  Boot->>Capture: remoteCrashReporterEnabled
  Capture->>Capture: 建目录、设置 crashDumps、归档上次的转储
  alt false
    Capture->>Policy: resolveLocalCrashReporterOptions
    Capture->>Crashpad: start(uploadToServer=false)
  else true
    Note over Capture,ARMS: 不启动，由 ARMS 的 crash collector 接管
  end
  Note over Crashpad: 进程崩溃后写入 live/reports，下次启动归档到 archive
```

## 验收

1. 端点为空或遥测总开关关闭时，启动日志出现 `remoteCrashReporterEnabled=false` 与 `local crashReporter started without remote upload`；在真实客户端里人为触发 `process.crash()`，`live/reports` 出现 `.dmp`，下次启动在 `archive` 出现同名文件与 `.dmp.json`。
2. 只有遥测总开关开启且端点非空时 `remoteCrashReporterEnabled` 为 `true`，不启动本地 `crashReporter`；当前 `TCODE_TELEMETRY_ENABLED` 固定为 `false`，即使端点非空也走本地转储。
3. 本地启动参数固定为 `uploadToServer: false`，`submitURL` 主机名以 `.invalid` 结尾；`appCrashCaptureBootstrap.ts` 不再向 `initializeCrashCapture` 传入字面量，条件来自 `isRemoteCrashReporterEnabled(TCODE_ARMS_RUM_ENDPOINT, TCODE_TELEMETRY_ENABLED)`。
4. 按 `docs/egress-verification.md` 采样，崩溃发生前后 `crashpad_handler` 与主进程没有指向非回环、非内网 Hub 地址的连接。
5. 所有测试夹具、转储样本和日志放在 `.agent-runtime`，不进入源码目录。
