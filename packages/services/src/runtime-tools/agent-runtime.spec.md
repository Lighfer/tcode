# Agent 运行时来源

默认启动命令由 `resolveDefaultTCodeAgentCommand` 唯一决定，资源路径由现有 `providerRuntimeResolver` 提供。工作区只决定 cwd 和身份，不决定已安装应用所使用的程序版本。

## 选择规则

- 显式设置 `TCODE_AGENT_SERVER_COMMAND` 的调用继续使用该命令及其参数，这是既有开发和部署覆盖入口。
- Electron Host 的运行环境由 Main 根据实际安装状态注入。安装包中的 Host 只使用当前 `resources/glm/tcode.cjs` 和当前 Electron 可执行程序；即使 cwd 位于其他源码仓库内部，也不扫描或执行工作区、用户目录或旧部署中的 Agent。
- 安装包缺少自己的 Agent 时明确失败，提示安装资源不完整；不能借工作区文件把缺失隐藏起来。
- 开发态 Electron 保留工作区构建和源码优先规则；普通 Node 服务与远端继续使用现有开发或部署解析规则。不能仅根据 `NODE_ENV` 把运行中的普通 Node 服务判断成 Electron 安装包。
- Agent 和存储准备 Worker 使用相同的已确认入口，表面参数、会话身份和进程回收规则不变。

```mermaid
flowchart TD
    A[请求默认启动命令] --> B{有显式命令}
    B -->|有| C[使用显式命令]
    B -->|无| D{已安装 Electron Host}
    D -->|是| E{当前包内 Agent 存在}
    E -->|存在| F[当前 Electron 执行包内 Agent]
    E -->|缺失| G[明确报告安装资源不完整]
    D -->|否| H[原开发与远端部署解析]
```

## 验收

安装包放在源码仓库内部和普通目录时都应启动包内 Agent。记录实际子进程命令与 Agent SHA-256；包内资源缺失的控制场景不能命中工作区旧文件。显式命令、开发态和普通 Node 远端分别验证，不能只测一个路径。

新增测试、合成旧入口与证据全部放在 `.agent-runtime`。只有核对实际子进程路径后，才能将模型、自动化和工作流结果记为随包 Agent 验收。
