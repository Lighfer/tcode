# 附件来源元数据的解析与持久化

## 所有权与数据流

`resolveTurnAttachments` 是运行时附件解析的唯一出口，负责把输入附件已有的展示来源信息写入 `ResolvedTurnAttachment.metadata`。`persistUserPrompt` 原样持久化该 metadata，事件汇总只读取解析结果，不重新推断来源。

```text
TurnAttachment { sourceKind?, messageCount? }
  → resolveTurnAttachments（写入 metadata，缺省字段不补造）
    ├─ persistUserPrompt → FilePart.metadata（随 transcript 持久化）
    │    └─ 冷恢复读取 FilePart.metadata 重建展示元信息
    └─ summarizeResolvedTurnAttachmentsForEvent
         ├─ TurnAttachmentsResolved
         └─ TurnSteerDrained.drainedInputs[].attachments
```

## 规则

- `sourceKind` 只允许既有值 `clipboard-text`、`topic-history`；`messageCount` 只在输入明确提供时透传。两者均为可选，缺省表示未知或普通附件，不得补默认值。
- 解析不得因路径延迟引用、占位、媒体处理或来源材料分流而丢弃输入已有的两字段。
- `TurnStarted` 与 `turn_attachments_resolved` 使用同一展示语义；后者只补充解析后才确定的事实，不覆盖调用方已提供的字段。
- 旧记录缺少两字段时按缺失恢复，不伪造来源或消息数。

## 验收

- 解析来源材料后，结果 metadata 与 resolved 汇总均保留已有 `sourceKind/messageCount`。
- 无字段的旧附件在解析、持久化和汇总后仍不出现两字段。
- 持久化用户输入时，`FilePart.metadata` 原样保存两字段，供无 intent 或旧协议数据冷恢复使用。
