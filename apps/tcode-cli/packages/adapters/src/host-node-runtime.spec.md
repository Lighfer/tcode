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

## 验收

覆盖标准 Node、Electron、SEA、Windows 大小写、中文和空格目录、参数保留、显式解释器、非插件 MCP、
恶意残留环境和空环境请求。实际 Windows 包在 PATH 不含 Node 的环境下，从 Hub 安装并启用全部界面服务，
握手、读取工具和页面；开发技能必须实际初始化并构建自包含插件。测试与证据均放 `.codex-runtime`。
