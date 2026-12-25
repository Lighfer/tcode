# 内置终端的离线启动

## 规则与所有者

`TerminalService` 是内置终端子进程及其启动环境的唯一所有者。在现有
`resolveTerminalEnv` 路径中，创建终端前固定设置
`POWERSHELL_UPDATECHECK=Off` 与 `POWERSHELL_TELEMETRY_OPTOUT=1`。
PowerShell 7 会在交互启动时自行查询更新及发送使用信息；这些后台请求不属于用户配置的联网能力。
策略只修改传给子进程的环境副本，不修改系统环境、用户配置文件或全局 `process.env`。

现有 shell 选择、用户 profile、PATH、代理和 UTF-8 locale 规则保持不变。
即使继承环境要求开启 PowerShell 更新或遥测，也以 TCode 的离线策略为准。
在非 Windows 平台同样设置这两个变量，保证用户选择 PowerShell 或在终端内启动它时保持相同语义。
用户主动执行的命令和自行配置的服务仍遵守原有授权边界。

```text
创建终端 → TerminalService → 复制并规范启动环境 → node-pty → shell
                         └─ 禁止 PowerShell 后台更新与遥测
```

## 验收

- 空环境与显式要求开启更新、遥测的继承环境都得到固定关闭值。
- 输入环境不变，原有 PATH、代理、自定义变量及 UTF-8 locale 被保留。
- 打包产物从仓库外启动，真实打开内置终端并等待启动完成；确认 shell 可交互。
- 连接采样覆盖该 shell 进程及其子进程，不出现自动公网连接。
- 解析拦截、捕获代理、进程树采样、NetLog 正向对照仍有效；记录采样局限。

依据：Microsoft 的 [PowerShell 环境变量说明](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_environment_variables)。

## 无订阅期间的输出（ZCode 3.16.2 同步）

PTY 输出仍只由 TerminalService 对应实例产生。RPC 返回终端 id 和客户端订阅之间没有监听者，此时保留最近不超过 1,048,576 个 UTF-16 字符；单个超大数据块也必须裁剪。首个监听者登记后立即按序回放，再转发实时输出，不能等待超时。回放中发生重入的新输出追加到回放末尾。最后一个监听者移除后重新缓冲；dispose 清空缓冲并停止投递。多个监听者沿既有 Emitter 广播语义。

验收覆盖首提示符、断订阅重连、单大块、多块、回放时重入、dispose 和本地/远程真实终端。保留当前 PowerShell 离线环境策略。

## 终端退出后的迟到输入与尺寸调整

PTY 退出或被 dispose 后会从 TerminalService 的活动终端表移除。退出竞态中仍可能到达的输入写入或尺寸调整必须作为已关闭终端的 no-op 返回成功，不得抛出 `Terminal not found: <id>`，避免 xterm 在 shell 退出瞬间提交的输入或 ResizeObserver 回调变成未处理的 Promise 拒绝。

验收：打包产物打开侧栏终端并执行 `exit`，退出后终端区域保留退出提示，进程没有未处理的页面异常；迟到的 `write`/`resize` 调用不改变终端或应用状态。
