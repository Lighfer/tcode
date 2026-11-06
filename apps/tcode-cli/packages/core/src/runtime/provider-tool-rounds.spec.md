# Provider 内置工具多轮

## 行为与所有者

模型适配器只在 Anthropic 线协议边界识别服务端执行的未知内置工具，把结构化调用及匹配结果转换为 SDK 已支持的 provider-executed 事件。Runtime 是会话历史的唯一写入者：按流顺序切分正文、思考和工具结果，展示卡片并持久化；不把服务端已执行的调用交给本地工具执行器。

实时完成、取消和冷恢复使用同一轮次结构。缺失结果的卡片在流结束、失败或取消时补中断终态；无法成功结算时不得伪造正常结果。持久化 assistant 消息 id 是 compact 分组键，同一消息拆出的轮次作为一组保留或压缩；provider usage 不能在每个拆分轮次重复计数。

Desktop continuous 和 Web replayable 使用现有同一事件序列、卡片及历史，不增加 accepted 队列或独立状态所有者。保留本地 workspaceIdentity、owner/lease、模型代审及用户媒体策略。协议转换不发网络请求，不恢复账号或遥测。

## 兼容边界与验收

- SDK 已支持的 server tool 名称原样通过；只有匹配调用 id 的裸结果转换。调用/结果相邻 markdown 副本必须经结构确认才移除，不匹配或流截断时保留正文。
- 纯协议契约覆盖多轮、跨 chunk、丢失结果、普通加粗正文和消息重置；实际模型流覆盖卡片、SQLite 顺序、下一请求和冷恢复一致性。
- 服务端工具执行次数在本地为零；取消无悬空卡片，compact 边界不拆分一个持久化消息。
- 来源固定为 ZCode a9fe401 的 provider-tool-rounds 与 provider-builtin-tool-compat；非流式入口沿当前合同，不新增切轮行为。
