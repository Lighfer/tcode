/** 添加模型时的候选清单：上游真实返回的模型优先，其次是已有配置里用过的，最后按服务商模板分组。 */
import type { BuiltinTemplate } from "./builtinRules.js";

export interface SuggestionGroup {
  readonly label: string;
  readonly modelIds: readonly string[];
}

const UPSTREAM_GROUP_LABEL = "上游模型（来自测试连接）";
const CONFIGURED_GROUP_LABEL = "已有配置里用过的模型";

/** 同名模型只出现在最先出现的分组里；已添加的模型与空分组不出现。 */
export function modelSuggestions(
  templates: readonly Pick<BuiltinTemplate, "name" | "modelIds">[],
  upstream: readonly { readonly id: string }[],
  taken: readonly string[],
  configured: readonly string[] = [],
): SuggestionGroup[] {
  const seen = new Set(taken);
  const groups: SuggestionGroup[] = [];
  const push = (label: string, modelIds: readonly string[]) => {
    const fresh = modelIds.filter((id) => !seen.has(id));
    for (const id of fresh) seen.add(id);
    if (fresh.length > 0) groups.push({ label, modelIds: fresh });
  };
  push(UPSTREAM_GROUP_LABEL, [...new Set(upstream.map((model) => model.id))]);
  push(CONFIGURED_GROUP_LABEL, [...new Set(configured)]);
  for (const template of templates) push(template.name, template.modelIds);
  return groups;
}
