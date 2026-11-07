# 欢迎页保存 API Key 后先测通

> 当前版本没有首次启动欢迎页：`WelcomeScreen` 组件没有入口引用，`Root.tsx` 固定 `welcomeScreenOpen: false`。
> 下文的规则只在该组件重新接入后生效；现有的手动配置入口是设置 → 模型设置 → 添加供应商。

## 行为

欢迎页点「继续」时，先写入所选供应商的 API Key，再用该供应商的第一个模型做一次连通性探测。测通后才进入工作区。测不通留在欢迎页，并按 Key、接口地址、模型分开说明。

```text
继续
  → 若本会话已经创建过供应商，先删掉那一条
  → createPersonalProvider
  → 取该供应商第一个模型
  → ensureConversationWorkspace（幂等，作为探测 cwd）
  → testModelConnectivity
  → 成功才 markApiKeyLoginSuccess 并离开欢迎页
```

- 跳过不删除已创建的供应商，也不发起探测。
- 同一轮欢迎页里再次继续，会删掉上一次创建的供应商再重建，避免留下两把 Key。
- 删除失败时保留上一条，不继续创建。
- 创建失败时清掉本会话记录，下一次继续重新创建。
- 没有默认模型时留在欢迎页，归为模型失败。
- 当前环境没有探测能力时，保存成功即可进入，不把缺能力当成 Key 错误。
- 本地工作区目录创建失败时留在欢迎页，保留刚创建的供应商，文案用通用失败而不是 Key 错误。

## 自定义（OpenAI 兼容）

供应商下拉的最后一项是「自定义（OpenAI 兼容）」，用于内网或自建的 OpenAI Chat Completions 兼容接口。选中后输入区改为三项：

- 接口地址：必填，`http://` 或 `https://`。只去掉首尾空白和末尾的 `/`，不自动补 `/v1`，需要前缀时由用户写全。
- API Key：选填。留空时写入占位 Key `sk-no-key-required`：完整的 api-key 访问配置要求 Key 非空，无需鉴权的接口会忽略它。
- 模型 ID：必填，可手填，也可点「获取模型列表」从接口的 `/models` 里选。

```text
继续（自定义）
  → 校验接口地址与模型 ID
  → 若本会话已经创建过供应商，先删掉那一条
  → createPersonalProvider（api.type = openai-chat-completions，api.baseUrl，access = api-key）
  → addPersonalModel（使用推荐配置，未知模型由内置的通用规则补齐）
  → 与 API Key 流程相同：取首个模型 → ensureConversationWorkspace → testModelConnectivity → 成功才完成

获取模型列表
  → 校验接口地址
  → 若本会话已经创建过供应商，先删掉那一条
  → createPersonalProvider（不带模型）→ listRemoteProviderModels
  → 失败时保留该供应商并提示可以手填模型 ID
```

- 获取列表需要一个供应商承载接口地址和 Key，所以与「继续」共用「本会话只保留一个待定供应商」的规则；在模板流程与自定义流程之间切换时，也会先删掉上一条。
- 探测失败的分类和文案与 API Key 流程一致（Key、接口地址、模型）。
- 创建供应商成功但添加模型失败时，保留该供应商并报通用失败，下一次继续会先删掉它。
- 供应商名称由界面按当前语言传入，流程本身不写死文案。

## 所有者

供应商配置只由 `providerSettingsService` 写入。探测 cwd 只来自 `fileService.ensureConversationWorkspace`。欢迎页不另存一份 Key。模板流程与自定义流程共用同一个「待定供应商」记录和同一套探测与完成逻辑（`loginProviderVerify.ts`）。

表单只消费已应用的受管模型 View，没有有效个人连接且用户尚未开始手动配置时可自动完成；Hub 无可用缓存时静默保持手动流程，见 `loginHubPresets.spec.md`。

## 验收

- Key 被拒绝时不离开欢迎页，文案指向 API Key。
- 地址不可达时文案指向接口或网络，不说成密钥错误。
- 没有模型时文案指向模型，并仍可跳过。
- 探测成功后才完成欢迎页。
- 自定义流程：接口地址为空或不是 http(s) 地址、模型 ID 为空时不创建任何供应商，并给出对应提示。
- 自定义流程：不填 API Key 时用占位 Key 创建，探测成功后进入工作区。
- 自定义流程：获取模型列表失败时仍可手填模型 ID 继续。
