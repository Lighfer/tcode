# 项目会话数据管理协议

Host 传入会话 ID 与工作区目录，CLI 只处理自己持有的数据库行和运行文件，不保存第二份项目状态。measure 为只读，返回会话及附属子会话的磁盘文件字节数与目录记忆字节数；不把 SQLite 行删除等同于数据库文件缩小。

purge 只用于本机，运行中保留为 running，仍被范围外会话引用的附件保留为 referenced。先释放已加载的目标会话，再删除其文件，文件删除失败不删除数据库行，重试可继续定位；不存在的会话幂等成功。目录记忆仅删除明确请求且没有运行会话使用的目录。

附件引用扫描会接触任意 part 正文。正文中的非法百分号编码不是合法附件 URI，应忽略这一条并继续扫描同一正文；合法编码的真实引用仍必须阻止源会话清理，不能因附近出现无效文本而漏掉。

调用示例：`{ sessionIds: ["session-id"], directories: [{ workspacePath: "C:/workspace", workspaceIdentity: "local-identity" }] }`。响应区分 deleted、kept、failed 和 memory；不得用空结果掩盖不支持。旧 Agent 不支持方法时保留可识别的协议错误。

服务优先使用本机已有运行进程；无已有进程时使用现有插件管理面进程，不为已不存在的项目目录启动新 Agent。Desktop 连续投递和 Web 可恢复投递的会话队列不进入此管理协议，CLI 仍以运行态所有权判断能否删除。

归档永久删除预检优先调用批量方法 `v4/storage/sessionData/deletionPreviewBatch`。服务按实际 CLI 同源（workspacePath 与 workspaceIdentity）分组，组内按 100 项上限分片，结果严格按输入顺序逐项返回；单项错误不改变同批其他项。旧 CLI 对该方法返回 `-32601` 时，同组逐项降级调用单项 `sessionDeletionPreview`，结果语义不变；取 client 或批调用失败时仅该组各项返回 `session-data.unavailable` 等错误码。批量结果数量与请求不符时按不可用处理。

CLI 复用 SessionResidentPool 的 operation 所有权建立短暂存储维护门。purge 不先获取普通 operation：已有操作或另一维护在飞时返回 failed 的 `session-data.operation-running`，允许显式重试；不等待可能仍在等反向 RPC 的长请求。维护成功准入后，新建、恢复和命令请求在同一门后等待，反向 RPC 响应继续直达。维护必须在真实 IO 结算后于 finally 释放，不用超时提前放行。

目录记忆依据实际 resident runtime 的 identity/path、所属工作、pending interaction 和 CommandInbox 事实判断。任一运行或已接受排队会话使用该目录时，保留字节并返回 `session-data.memory-running`；只有空闲实例时先释放所有相关实例再删除记忆，防止检查后新执行跨越删除窗口。文件删除失败写 failed，不返回伪成功。

```mermaid
sequenceDiagram
    participant Purge as 清理请求
    participant Pool as 既有驻留池
    participant Runtime as 目录会话
    participant Files as CLI文件
    participant New as 新建或命令请求
    Purge->>Pool: tryAcquireStorageMaintenance
    Pool-->>Purge: 独占或明确忙失败
    New->>Pool: acquireOperation
    Pool-->>New: 等待现有维护门
    Purge->>Runtime: 复查busy和queue事实
    alt 任一会话运行中
        Purge-->>Purge: 保留目录并返回memory-running
    else 全部空闲
        Purge->>Runtime: 去激活并等待真实关闭
        Purge->>Files: 删除指定记忆目录
        Files-->>Purge: IO结算
    end
    Purge->>Pool: finally释放维护门
    Pool-->>New: 继续原有准入
```
