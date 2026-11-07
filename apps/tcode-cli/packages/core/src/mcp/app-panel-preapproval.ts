import { resolveMcpToolVisibility, type McpToolDescriptor } from "@tcode/contracts";
import type { AppPanelPreapprovalReason } from "../tool/executor/app-panel-preapproval.js";

/** 入参属性名含路径语义（位置、文件、目录、地址）时，未声明只读的工具仍需确认。 */
const PATH_LIKE_INPUT_NAME = /path|file|dir|folder|uri|url/i;

/** 输入结构的最大扫描层数；超过后不再深入，避免异常深或自引用的描述符拖慢判定。 */
const MAX_INPUT_SCHEMA_DEPTH = 4;

/**
 * 判定插件页面调用该工具时是否免逐次确认；规则与边界见 `app-panel-preapproval.spec.md`。
 *
 * 描述符来自 MCP 服务的自述，属于外部输入：只读声明只在“该插件自己的页面调用自己的服务”
 * 这一路径上被信任，不影响模型发起的调用。
 *
 * @returns 预授权的判定依据；`undefined` 表示沿用原有确认规则。
 */
export function resolveAppPanelPreapproval(
  descriptor: McpToolDescriptor,
): AppPanelPreapprovalReason | undefined {
  const visibility = resolveMcpToolVisibility(descriptor);
  if (!visibility.includes("app")) return undefined;

  const annotations = descriptor.annotations;
  // 破坏性声明优先于只读声明，两者同时出现时按更严格的一侧处理。
  if (annotations?.destructiveHint === true) return undefined;
  if (annotations?.readOnlyHint === true) return "read-only-hint";
  if (annotations?.readOnlyHint === false) return undefined;

  // 未声明只读性：只有仅对页面开放的桥接工具才预授权，对模型开放的工具由模型路径决定。
  if (visibility.includes("model")) return undefined;
  return hasPathLikeInput(descriptor.inputSchema) ? undefined : "app-only-bridge";
}

/** 扫描输入结构中的属性名（含嵌套对象与数组元素），只要出现路径语义就视为可能指向文件目标。 */
function hasPathLikeInput(schema: unknown, depth = 0): boolean {
  if (depth > MAX_INPUT_SCHEMA_DEPTH || !schema || typeof schema !== "object") return false;

  const { properties, items } = schema as { properties?: unknown; items?: unknown };
  if (properties && typeof properties === "object") {
    for (const [name, child] of Object.entries(properties)) {
      if (PATH_LIKE_INPUT_NAME.test(name) || hasPathLikeInput(child, depth + 1)) return true;
    }
  }

  return hasPathLikeInput(items, depth + 1);
}
