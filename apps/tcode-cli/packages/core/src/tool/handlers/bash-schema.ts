import { BashInputJsonSchema, BashInputSchema } from "@tcode/contracts";
import { resolveBashTimeoutMs, type BashTimeoutPolicy } from "../bash-timeout-policy.js";
import type { ToolEntry } from "../types.js";

/** 解析 Bash 超时预算；保留 0 与字符串数值边界避免绕过默认/上限策略。 */
export function createBashTimeoutBudgetResolver(
  timeoutPolicy: BashTimeoutPolicy,
): NonNullable<ToolEntry["resolveTimeoutBudgetMs"]> {
  return (input) => {
    const parsed = BashInputSchema.safeParse(input);
    return resolveBashTimeoutMs(parsed.success ? parsed.data.timeout : undefined, timeoutPolicy);
  };
}

/** 根据当前 Bash 超时策略覆盖 JSON Schema 的 timeout 描述。 */
export function createBashInputJsonSchema(
  timeoutPolicy: BashTimeoutPolicy,
): Record<string, unknown> {
  const schema = BashInputJsonSchema as Record<string, unknown>;
  const properties = schema.properties as Record<string, unknown> | undefined;
  const timeoutProperty = properties?.timeout as Record<string, unknown> | undefined;
  if (!properties || !timeoutProperty) return schema;

  return {
    ...schema,
    properties: {
      ...properties,
      timeout: {
        ...timeoutProperty,
        description: `Optional timeout in milliseconds (max ${timeoutPolicy.maxTimeoutMs})`,
      },
    },
  };
}
