/**
 * context-composition 标准调用示例：App 收到查询结果后校验，按细类别展示，或投影回圆环的 7 个粗类别。
 */
import {
  contextCompositionUsageSource,
  v4ConversationContextCompositionResultSchema,
  type ContextCompositionUsageSource,
} from "./contract.js";

export function exampleContextCompositionUsage(
  raw: unknown,
): Map<ContextCompositionUsageSource, number> | null {
  const { composition } = v4ConversationContextCompositionResultSchema.parse(raw);
  if (!composition) return null;
  const tokensBySource = new Map<ContextCompositionUsageSource, number>();
  for (const category of composition.categories) {
    const source = contextCompositionUsageSource(category.id);
    tokensBySource.set(source, (tokensBySource.get(source) ?? 0) + category.tokens);
  }
  return tokensBySource;
}
