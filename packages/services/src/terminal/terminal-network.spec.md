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
