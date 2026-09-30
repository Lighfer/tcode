# 欢迎页自动使用 Hub 推荐模型配置

## 行为

欢迎页表单挂载时，若本机没有任何供应商，先向内网 Hub 读取管理员登记的推荐模型配置，按配置为本机创建供应商并测通，成功后直接进入工作区。条件不满足或任何一步失败都回到手动表单，行为与没有这项能力时一致。

```text
欢迎页表单挂载（每次挂载至多执行一次，不区分欢迎页的打开原因）
  → 读取供应商视图：本机已有供应商 → 结束，直接显示手动表单
  → fetchHubProviderPresets（3 秒内）
       没有推荐配置（空列表，或旧版 Hub 的 404）→ 结束，直接显示手动表单
       不可用（超时、网络、HTTP 错误、响应不合法）→ 显示手动表单并说明原因
  → 按 Hub 给出的顺序逐项：createPersonalProvider → addPersonalModel
  → 对第一项供应商：取首个模型 → ensureConversationWorkspace → testModelConnectivity
  → 成功：以第一项的默认模型作为默认模型，markApiKeyLoginSuccess，离开欢迎页
```

- 「本机没有任何供应商」以 `providerSettingsService.getView()` 为准，并排除遗留的官方账号供应商（与欢迎页启动门禁相同的规则）。已有供应商时不请求 Hub。
- 创建：供应商名称取推荐配置的 `name`（原样，不翻译）；`api.type`、`api.baseUrl` 取自配置；`access` 为 api-key，Key 取配置的 `apiKey`，为 `null` 时写入占位 Key `sk-no-key-required`（与自定义流程相同）。
- 模型：先添加默认模型，再按 `modelIds` 的顺序添加其余，均使用推荐配置（`useRecommendedConfig = true`，未知模型由内置通用规则补齐）。默认模型因此是供应商的第一个模型，既是探测对象，也是默认模型偏好。
- 只探测第一项供应商，其余只创建不探测：首选项由管理员通过排序指定。
- 失败回滚：创建、添加模型或探测任一步失败，删除本轮已创建的全部供应商，再回到手动表单并说明原因。回滚尽力而为，单个删除失败只记录日志并继续删除其余，不阻止回到手动表单。
- 运行期间表单不可操作，只显示进度（读取中 / 创建并测试中），避免与手动创建并发。
- 回到手动表单时，表单顶部显示一条警告：标题说明没有使用 Hub 的推荐配置，正文给出具体原因。探测失败的原因按 Key、接口、模型分类，文案指向 Hub 登记的内容，不沿用手动流程里「到设置里修改」的提示（供应商已经回滚）。
- 失败回滚后本机仍没有供应商，再次进入欢迎页会重新尝试；跳过不影响以后再次尝试。
- 供应商已创建并测通、但随后完成登录的步骤抛出异常：只记录错误日志并显示手动表单。此时本机已有供应商，不会再次自动配置。
- Key 明文只存在于 Hub 响应与新建供应商的配置中：日志只记录数量与失败原因，不记录 Key 与响应体。

## 取数与校验

推荐配置经 `IProviderSettingsService.fetchHubProviderPresets` 读取，由宿主进程用全局 fetch 发起，界面不直接访问网络。

- 请求：`GET {端点}/api/v1/client/provider-presets`。端点为 `resolveRuntimeTCodeEndpointOrigin()`，与其余 Hub 请求同源。不带请求体与凭据，只带 `Accept: application/json`，3 秒超时（含读取响应体），不跟随重定向。请求不携带任何设备或用户标识。
- 结果：`ready`（至少一项）、`empty`（空列表或 404）、`unavailable`（`timeout`、`network`、`http-error`、`invalid-response`）。
- 校验：信封必须是 `{ success: true, data: { presets: [...] } }`。每一项的 `name` 去除空白后 1–64 个字符；`apiType` 是三种协议之一；`baseUrl` 是不含用户名密码的 http(s) 地址；`modelIds` 非空且每项为非空字符串、互不重复；`defaultModelId` 出现在 `modelIds` 中；`apiKey` 是不含空白的非空字符串或 `null`。任何一项不合法，整个响应判为 `invalid-response`，不部分采用，避免首选项被悄悄丢掉而改变默认模型。不合法的说明只指出哪一项出了问题，不含响应里的取值。

## 所有者

- 取数与校验只在 `packages/services/src/model-provider/hubProviderPresets.ts`。
- 供应商的创建与删除仍只由 `providerSettingsService` 写入，探测 cwd 仍只来自 `fileService.ensureConversationWorkspace`。
- 编排（判断条件、逐项创建、探测、回滚）在 `loginHubPresets.ts`，依赖全部注入；`useLoginHubPresets.ts` 只负责触发一次、维护进度与提示。
- 探测与完成逻辑复用 `loginProviderVerify.ts`。

## 验收

- 已有供应商：不请求 Hub，不创建供应商，无提示。
- Hub 没有推荐配置（空列表或 404）：无提示，直接显示手动表单。
- Hub 超时、不可达、HTTP 错误、响应不合法：不创建供应商，显示手动表单与对应原因。
- 有推荐配置：按 Hub 顺序创建全部供应商；每个供应商的第一个模型是它的默认模型；只探测第一项；成功后进入工作区，默认模型是第一项的默认模型。
- 探测失败、创建失败、添加模型失败：本轮已创建的供应商全部删除，显示手动表单与原因（探测失败按 Key、接口、模型分类）。
- 回滚时某个供应商删除失败：其余仍被删除，不抛出。
- 运行期间显示进度且表单不可操作；结束后进度消失，回到手动表单时顶部有警告，中英文界面文案齐全。

Hub 端的数据与接口见 `apps/tcode-hub/hub.spec.md` 的「推荐模型配置」一节，响应格式由 `apps/tcode-hub/test/providerPresetsClientContract.test.ts` 用真实客户端代码固定。
