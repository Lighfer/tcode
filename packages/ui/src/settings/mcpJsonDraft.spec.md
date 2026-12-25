# MCP 设置页 JSON 编辑

新建或编辑 MCP 服务器时，JSON 页签的草稿一旦有内容，就实时校验并在文本框下方给出原因，不再让“保存”按钮无提示地保持禁用。

- JSON 语法错误：提示“JSON 格式错误”加解析器给出的位置信息；提示跟随当前界面语言。
- 一次粘贴了多个服务器：说明 JSON 页签一次只保存一个服务器，并给出当前数量，建议只保留一个、其余分次添加。`mcpServers` 外层里有多个，或没有外层、直接并列写 `{"名称": {...}}` 多个，都按这条处理；并列写法只在至少两个条目带 `type`、`command` 或 `url` 时才算多个服务器，单个服务器配置里的 `env`、`headers` 等对象字段不会被误判。
- 缺少服务器名称、缺少 `command`（本地进程）或 `url`（远程服务）：指出缺少的字段。
- 解析与校验失败只携带结构化原因（`McpJsonDraftIssue` / `McpJsonDraftError`），
  `formatMcpJsonDraftIssue` 与 `formatMcpJsonDraftError` 按当前语言包生成提示；
  英文等界面不显示中文，中英文语言包与其它已启用语言包都包含对应消息键。
- 服务器类型的判定：草稿显式写了 `type: "stdio"` 时按本地进程判断，`command` 为空就提示缺少 `command`，不当成远程服务；没写 `type` 时，有 `command` 按本地进程，否则按远程服务。同一规则也决定切回表单页签时的服务器类型，避免空 `command` 的本地进程模板被还原成远程服务。
- 草稿为空，或仍是系统按当前表单生成的模板（用户还没改过）时不提示，保存保持禁用，避免一打开 JSON 页签就出现红字；点击保存、切回表单页签时的错误展示沿用原行为。

## 所有者

校验规则由 `mcpSettingsShared.ts` 的 `parseMcpJsonDraft` 持有，`McpServerForm` 用同一个结果决定保存按钮是否可用并展示原因，不另写第二套判断。
`jsonDraftToForm` 在结构不合法时抛出带 `reason` 的 `McpJsonDraftError`，切换页签与保存失败复用同一套本地化提示。

## 同项目会话共用进程

- 表单提供「同项目会话共用进程」开关，默认关闭，对应 `isolation: "session"`；关闭时配置中不写 `isolation` 字段。
- 开启后，stdio 与 HTTP/SSE 配置都写入 `isolation: "workspace"`。
- 读取已有配置时只把 `workspace` 识别为开启；`session`、缺失值与非法值都归一为关闭。
- JSON 页签与表单之间切换、直接保存 JSON 都必须保留 `isolation: "workspace"`，不能静默还原为默认会话隔离。

## 验收

- 粘贴含两个服务器的 `mcpServers` 配置，或没有 `mcpServers` 外层、直接并列两个服务器的配置：保存禁用，文本框下方出现数量说明，不出现“缺少 command/url”；改成一个后提示消失、保存可用。
- 单个服务器配置带 `env`、`headers` 对象字段时，不被当成多个服务器。
- 粘贴残缺 JSON：下方出现语法错误说明。
- 新建页首次切到 JSON 页签：显示系统生成的 stdio 模板，没有错误提示，保存禁用；把 `command` 清空后切回表单页签，服务器类型仍是 stdio。
- 草稿写 `{"name": {"type": "stdio"}}`：提示缺少 `command`，不提示缺少 `url`。
- 表单开启共用进程后保存、切换 JSON 页签或粘贴带 `isolation: "workspace"` 的配置再保存，最终配置都保留该字段；默认模板不写入 `isolation`。
- `mcpJsonDraft.test.ts` 覆盖解析与校验规则；“模板未改动不提示”由真实客户端验收。
