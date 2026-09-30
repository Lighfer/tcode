import type { TCodeSessionRuntimePreferencesResult } from "@tcode/shared";

type WebToolPreferences = Pick<
  TCodeSessionRuntimePreferencesResult,
  "webFetchEnabled" | "webSearchEnabled"
>;

/**
 * 联网工具与设置开关的对应关系。开关关闭的工具在 session 创建/恢复时不会注册进工具面，
 * 模型既看不到也无法调用，因此与权限模式（含 yolo）无关。
 */
const WEB_TOOL_SWITCHES = [
  { toolName: "WebFetch", enabledKey: "webFetchEnabled" },
  { toolName: "WebSearch", enabledKey: "webSearchEnabled" },
] as const;

/** 返回当前设置下需要屏蔽的联网工具名。 */
export function resolveDisabledWebTools(preferences: WebToolPreferences): readonly string[] {
  return WEB_TOOL_SWITCHES.filter(({ enabledKey }) => !preferences[enabledKey]).map(
    ({ toolName }) => toolName,
  );
}

/** 合并协议调用方给出的禁用列表与联网工具屏蔽列表；没有任何禁用项时返回 undefined。 */
export function mergeToolDisallowlist(
  ...lists: ReadonlyArray<readonly string[] | undefined>
): string[] | undefined {
  const merged = [...new Set(lists.flatMap((list) => list ?? []))];
  return merged.length > 0 ? merged : undefined;
}
