# 插件页面调用的预授权

## 范围

插件自带的 MCP 页面通过 `mcp/uiCallTool` 调用**所属实例绑定的同一个 MCP 服务**的工具。模型发起的调用、其他服务的工具、页面采样请求和页面自行登记的工具不在本规则内，权限保持原状。

## 现状与问题

`createMcpToolEntry` 把所有 MCP 工具固定为 `needsApproval = true`，页面调用沿用同一个工具条目，在“请求批准”和“编辑”模式下逐次出现权限卡片：

- 页面后台桥接工具（编辑器连接、轮询、回复）每次都要用户确认；批准之前页面没有就绪，模型的调用超时，或收到“请先打开编辑器”的误导提示。
- 服务端已声明只读的页面按钮，点击后同样弹卡片，页面按钮变灰且没有说明，无人处理时页面等满 60 秒显示英文超时。
- 桥接调用的确认等满 3 分钟后，Host 判定 Agent 请求超时并回收 Agent 进程，会话被打断。

## 规则

仅在页面调用路径（`ToolExecutor.authorizeAppTool`）生效。预授权判定由 `resolveAppPanelPreapproval(descriptor)` 给出，依据 MCP 服务声明的工具描述：

1. 工具对页面不可见（可见性不含 `app`）时不适用，调用方已先行拒绝。
2. `destructiveHint === true`：不预授权。
3. `readOnlyHint === true`：预授权，原因 `read-only-hint`。服务端声明只读的页面调用不再逐次确认。
4. `readOnlyHint === false`：不预授权，服务端已明确声明会写入。
5. 未声明只读性：仅当工具只对页面开放（可见性不含 `model`），且输入结构中的属性名（含嵌套对象和数组元素，最多扫描四层）不含路径语义（`path`、`file`、`dir`、`folder`、`uri`、`url`，不区分大小写）时预授权，原因 `app-only-bridge`；对模型也开放的工具、带路径入参的工具不预授权。

预授权只改变“模式默认判定”：执行器把该工具在本次页面调用里视为“只读、无需确认”后再走原有权限链，因此：

- 输入校验、PreToolUse Hook、`disallowedTools`、项目的拒绝/询问规则、会话规则先于模式默认判定，仍然生效，且优先于预授权。
- 独立计划模式开启时不预授权，沿用 `mode.plan.mcp` 的确认规则。
- 完全访问、守护模式原本就放行，不受影响。
- 模型发起的同名工具调用不经过 `authorizeAppTool`，仍按 `needsApproval = true` 确认。
- 预授权放行以 `debug` 级别记录服务名、工具名和原因，不记录入参；页面轮询属于高频调用，不写入生产日志。

## 安全边界

- 页面与其 MCP 服务属于同一个插件，用户安装并打开插件即信任其自带页面；本规则不扩大模型可用的权限，也不让页面调用其他服务。
- 写入类调用保持确认：声明会写入、声明破坏性、带路径入参且未声明只读的工具（例如把内容保存到工作区路径的页面写入工具）。
- 只读声明来自服务端自述，第三方插件也可以声明；影响范围限定在“该插件自己的页面调用自己的服务”，不跨服务、不暴露给模型。

## Host 请求超时

`mcp/uiCallTool` 的 Host 请求超时（3 分钟）只终止这一次调用，不回收 Agent 进程：超时后尽力发送 `mcp/uiCancelCall`，让 Agent 取消仍在等待的权限请求和调用，并向页面返回中文错误。其他协议方法超时仍按原规则回收失去响应的 Agent。页面内置 SDK 的 60 秒英文超时文案由页面打包，宿主不改写。

```mermaid
sequenceDiagram
  participant Page as 插件页面
  participant Host as Host 桥接
  participant Agent as Agent 执行器
  participant Perm as 权限链
  Page->>Host: 调用本插件服务的工具
  Host->>Agent: mcp/uiCallTool
  Agent->>Agent: 可见性与归属检查
  Agent->>Agent: 预授权判定（仅非计划模式）
  Agent->>Perm: Hook、拒绝与询问规则、模式默认判定
  alt 放行
    Perm-->>Agent: allow
    Agent-->>Host: 工具结果
  else 需要确认
    Perm-->>Agent: ask，等待用户
    Note over Host: 3 分钟仍无结果
    Host->>Agent: mcp/uiCancelCall（尽力）
    Host-->>Page: 中文超时错误，Agent 进程保留
  end
```

## 验收

- 判定表单测：只读声明、写入声明、破坏性声明、未声明且仅对页面开放、未声明且带路径入参、对模型也开放。
- 权限链单测：构建与编辑模式放行并给出 `mode.build.readOnly`；项目拒绝/询问规则优先；独立计划模式仍确认；原条目不受影响。
- Host 单测：`mcp/uiCallTool` 超时保留 Agent 进程，其他方法仍回收。
- 真实客户端：默认“请求批准”下 DesignCraft 一类面板没有桥接确认卡片；个人插件页面里声明只读的按钮不再弹卡片；带路径的写入工具仍弹卡片；Host 日志不再出现回收失去响应连接的记录。
