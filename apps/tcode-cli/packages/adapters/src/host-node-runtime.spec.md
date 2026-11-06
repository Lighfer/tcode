# 插件复用当前 Host 的 Node 运行时

## 所有者与范围

当前 Agent 进程是运行时位置的唯一所有者。Desktop 使用正在承载 Agent 的 Electron Helper 的 Node 模式；
普通 Node CLI 和远程 Host 使用各自当前的 Node。不得接受插件、用户环境或 Renderer 提供的运行时路径。
SEA 可执行文件不能当作普通 Node 解释器：不生成错误的替换路径，也不借助互联网取得解释器。

Hub 和其它已加载插件的标准 `node` MCP 命令，在现有 MCP 创建传输路径中改为上述绝对路径，保留全部
Node 参数、脚本参数、工作目录和环境。Electron 必须最后覆盖 `ELECTRON_RUN_AS_NODE=1`，避免进入桌面主程序。
显式指定解释器路径、非 Node 命令、普通用户 MCP 保留原语义；不重写清单、缓存或工作区配置，不改系统 PATH。

执行适配器在继承环境的子进程中提供 `TCODE_NODE_EXECUTABLE` 和 `TCODE_NODE_RUN_AS_NODE`，供插件开发技能
显式调用同一运行时。两项值由当前 Host 计算，覆盖残留环境值；空环境请求不额外注入。开发技能按该入口
初始化和构建，缺失时明确报错，不回退系统 Node 或联网安装。标准 Node 与 Electron 调用都保留文件路径边界。

```mermaid
sequenceDiagram
  participant Agent as 当前 Host 的 Agent
  participant MCP as 原有 MCP 传输所有者
  participant Exec as 原有命令执行所有者
  participant Plugin as 插件子进程
  Agent->>MCP: 已解析的插件配置与权威插件身份
  MCP->>MCP: 标准 node 命令解析为当前 Host 解释器
  MCP->>Plugin: 原参数和环境，Electron Node 模式
  Agent->>Exec: 技能明确调用随包解释器的命令
  Exec->>Exec: 注入当前 Host 的解释器位置
  Exec->>Plugin: 原执行权限与生命周期管理
```

不新增运行时下载、版本选择、持久状态、进程池或重试所有者。桌面、手机复用原 Host；远程使用远程 Host
自身解释器，不传递本机路径。取消、标准输入输出、进程树清理及权限裁决沿用现有路径。

## MCP 命令离线回退

普通用户 MCP 的 `node`、`npm`、`npx` 继续优先使用用户 PATH。合并 server 自己的环境后，把当前 Agent 准备的静态 shim 目录追加到 PATH 末尾；Windows 仅保留一个大写 PATH，避免 SDK 的默认环境键抢先覆盖。shim 只使用当前进程的解释器事实和随包 `node-runtime/npm`，不接受插件提供的回退位置，不下载解释器或 npm。

TCode 桌面 Agent 是独立 Node，不能只以 Electron 进程标志启用该能力。普通 Node 和 Electron Node 都可使用；SEA 不作为脚本解释器。远端只用远端 Agent 的解释器与随远端包实际存在的 npm，缺失时保留明确的命令失败，不传本机路径。npm 版本由正式固定输入与构建 staging 提供，适配器不选择版本；用户显式配置的项目依赖请求继续受其原权限和网络规则约束。

shim 准备共用一个 promise，失败只禁用本次 provider 的回退并记录原因；连接等待同时受原连接超时与 AbortSignal 约束。生成目录不增加连接或运行状态所有者，取消后不得启动迟到的传输。npm 默认关闭更新通知，保留用户显式配置。

Windows 多 Agent 并发首次写入同一布局时，rename 可能因目标已由另一个写入者占用而报 EPERM。只在该已知失败且目标字节与权限已完全符合当前布局时接受已有结果；其它写入失败继续报错，不删除目标、不无条件重试。

## 验收

覆盖标准 Node、Electron、SEA、Windows 大小写、中文和空格目录、参数保留、显式解释器、非插件 MCP、
恶意残留环境和空环境请求。实际 Windows 包在 PATH 不含 Node 的环境下，从 Hub 安装并启用全部界面服务，
握手、读取工具和页面；开发技能必须实际初始化并构建自包含插件。测试与证据均放 `.agent-runtime`。
