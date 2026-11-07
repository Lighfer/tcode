# MCP HTTP / SSE 连接失败分类

HTTP、SSE 类 MCP 服务器连接失败时，设置页显示的说明与生产日志里的 `mcp.server.failed` 事件必须指向真实原因。
分类只依据结构化信息：HTTP 状态码、SDK 错误码、错误对象上的 `cause`，不匹配错误文本。

## 背景及规则

SDK 的自动协商会先发一个 `server/discover` 探测请求，探测阶段的网络错误被包成 `ERA_NEGOTIATION_FAILED`，底层错误放在 `data.cause`；
探测收到 5xx 时同样使用该错误码。过去只要见到这个错误码就归为“协议协商失败”，于是连接被拒绝、服务返回 500 都提示“服务器版本可能不兼容”，
按提示切换“兼容旧版”也没有用。401、403、404 等被默认归为“网络不可达”，同样不对。

| 结构化依据                                                     | 失败分类                      | 说明                             |
| -------------------------------------------------------------- | ----------------------------- | -------------------------------- |
| HTTP 401（已配置 Authorization 请求头，不走交互式授权）        | `authentication_required`     | 提示检查请求头里的令牌           |
| HTTP 403                                                       | `access_denied`               | 提示确认令牌权限                 |
| HTTP 404                                                       | `server_not_found`            | 地址或路径不存在                 |
| HTTP 429                                                       | `rate_limited`                | 请求过于频繁                     |
| HTTP 502、503、504                                             | `server_unavailable`          | 网关或服务暂不可用               |
| 其他 5xx                                                       | `server_internal_error`       | 服务内部错误                     |
| 其他 4xx                                                       | `protocol_error`              | 请求被拒绝，常见于端点类型不符   |
| 探测或请求超时（`REQUEST_TIMEOUT`）                            | `connection_timeout`          | 连接超时                         |
| `ERA_NEGOTIATION_FAILED` 且带底层 `cause`                      | `network_unreachable`         | 探测阶段的网络错误，不是版本问题 |
| SSE 错误且没有状态码                                           | `network_unreachable`         | 连接未建立                       |
| `ERA_NEGOTIATION_FAILED` 无 `cause` 与状态码、不支持的协议版本 | `protocol_negotiation_failed` | 只有这类才是真正的版本协商失败   |

- 状态码类规则只用于连接阶段；已经连上、列工具失败时仍然是 `tool_list_failed`。
- stdio 的分类不变：保持现有的协议协商判断，不引入网络类规则。
- 交互式 OAuth 授权的触发判断先于上述分类，授权流程的行为不变：没有配置 Authorization 请求头的 HTTP 服务器收到 401 时仍先尝试授权，
  授权没有完成时的分类保持 `oauth_authorization_failed`。
- 例外：401 触发的交互授权失败，且授权地址还没有展示给用户（流程没走到浏览器步骤），同时 discovery 记录
  （本次事务写入，或仍在有效期内的共享缓存）里既没有受保护资源元数据，也没有授权服务器元数据（服务器没有 OAuth 入口，要求的是静态令牌）时，
  失败归为 `authentication_required`，设置页提示检查请求头里的令牌，不再提示“重新授权”。错误文本说明“未发现 OAuth 元数据，使用静态令牌时请配置 Authorization 请求头”，
  原始失败保留在 `cause`。
- 例外不适用的情形：授权地址已展示后的失败（等待超时、用户拒绝授权，老式服务器没有元数据但可用默认端点完成 OAuth）；403 权限不足（step-up）；
  没有 discovery 记录（例如连不上服务器，无法判断）；记录里有任一类元数据。这些仍归为 `oauth_authorization_failed`。

## 所有者及接口

`http-diagnostics.ts` 是唯一所有者，导出两个纯函数，由 `NodeMcpAdapter.failConnection` 的调用方使用：

- `classifyMcpConnectionFailure(error, transport)`：返回失败分类，没有结构化依据时返回 `undefined`，由调用方沿用连接阶段的默认分类。
- `describeMcpConnectionFailure(error, transport)`：返回写入状态与日志的错误文本；HTTP、SSE 在 SDK 原文之后追加底层原因链（系统错误码、地址、端口），
  不含 URL、请求头和响应体。stdio 文本不变。

分类枚举在 `packages/shared/src/tcode-protocol/index.ts`，新增 `authentication_required`、`access_denied`，对应设置页中英文案在 `packages/ui/src/i18n/locales/`。

“服务器没有 OAuth 入口”的判断由 `oauth-diagnosis.ts` 持有：`runMcpInteractiveAuthorizationWithDiagnosis` 包住 `oauth-interactive.ts` 的授权事务，失败后读取 discovery 记录，满足上述条件时把失败换成 `McpOAuthNotAdvertisedError`；`NodeMcpAdapter` 据此选择 `authentication_required`。授权事务本身（`oauth-interactive.ts`）不承担这一判断。

```mermaid
sequenceDiagram
    participant SDK as MCP SDK
    participant A as NodeMcpAdapter
    participant D as http-diagnostics
    participant UI as 设置页 / 日志
    SDK-->>A: 抛出连接错误（SdkHttpError、SdkError、SseError 或 TypeError）
    A->>D: classifyMcpConnectionFailure
    D-->>A: 失败分类
    A->>D: describeMcpConnectionFailure
    D-->>A: SDK 原文 + 底层原因
    A->>UI: status.failureKind、status.error、mcp.server.failed
```

## 验收

- 单测用真实 SDK 连接本机端口：已关闭的端口、返回 401（带静态令牌）、403、404、429、500、502、503、400 的服务，断言分类、错误文本包含底层原因或状态码，且 `mcp.server.failed` 日志的 `error` 字段同样包含。
- 单测覆盖 SSE 传输的关闭端口与 404，以及已经连上后列工具失败仍为 `tool_list_failed`。
- 单测用本机服务模拟“只对 MCP 端点返回 401、其余路径 404”的静态令牌服务（凭据库放在临时目录），断言做过 OAuth discovery 后分类为 `authentication_required`。
- `oauth-diagnosis.test.ts` 用替身授权事务和临时凭据库覆盖判断条件：无元数据且未展示授权地址时换成 `McpOAuthNotAdvertisedError`（保留 `cause`，并仍转发调用方的授权地址回调）；已展示授权地址、403 step-up、记录里有元数据、没有记录、授权成功或仍在等待时，结果原样返回。
- 单测覆盖“无 `cause`、无状态码”的协商失败，以及底层不是系统级网络错误（服务器回出无法解析的 200 响应）的协商失败，仍归为 `protocol_negotiation_failed`。
- “系统级网络错误”指错误链上带字符串错误码的非 SDK 错误（`ECONNREFUSED`、`ENOTFOUND`、`UND_ERR_*`、`CERT_*` 等）。
- 设置页中英文案齐全，`authentication_required` 提示指向请求头里的令牌配置。
