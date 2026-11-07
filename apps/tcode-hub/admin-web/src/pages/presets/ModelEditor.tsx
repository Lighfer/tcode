import type { HubModelSettings } from "@tcode/shared/hub-model-settings";
import { Alert, Button, Select } from "antd";
import { useMemo, useState } from "react";
import type { ProbeModel } from "../../api/types.js";
import { StatusTag } from "../../components/StatusTag.js";
import type { BuiltinRules, ModelIdentity } from "../../lib/modelRules/builtinRules.js";
import {
  applyOverrides,
  builtinParameters,
  diffOverrides,
  genericThinkingMap,
  modifiedItems,
  restoreItem,
} from "../../lib/modelRules/parameters.js";
import {
  applyRecipe,
  familyOf,
  recipesFor,
  type SeriesRecipe,
} from "../../lib/modelRules/series.js";
import { thinkingModeOf } from "../../lib/modelRules/thinking.js";
import { AdvancedSection } from "./AdvancedSection.js";
import { CapabilitySection } from "./CapabilitySection.js";
import { CapacitySection } from "./CapacitySection.js";
import type { EditorContext } from "./editorTypes.js";
import { ThinkingSection } from "./ThinkingSection.js";

interface ModelEditorProps {
  rules: BuiltinRules;
  identity: ModelIdentity;
  /** 该模型已保存的覆盖值（只含与默认值不同的字段）。 */
  overrides: HubModelSettings;
  upstream: ProbeModel | undefined;
  onChange: (overrides: HubModelSettings) => void;
}

const RECIPE_GROUPS: ReadonlyArray<{ kind: SeriesRecipe["kind"]; label: string }> = [
  { kind: "builtin", label: "照搬官方接口的配置" },
  { kind: "self-hosted", label: "自建 vLLM / SGLang（仅标准对话接口）" },
];

/**
 * 头部说明。未识别且思考为「不支持」时（新加入模型的默认），提示服务支持思考时要自己选请求写法，
 * 否则管理员不知道为什么没有思考选项。
 */
function summaryText(recognized: boolean, thinkingUnsupported: boolean): string {
  if (recognized) {
    return "已按客户端对这个模型的默认值预填，只需要修改与实际服务不一致的项目；改动过的项目会标出，可单独恢复默认。";
  }
  if (thinkingUnsupported) {
    return "客户端没有这个模型的专门规则，思考已按「不支持」保存；服务支持思考时，请在「思考」里选择请求写法。其余项目是通用默认值，请按模型服务的实际能力修改。";
  }
  return "客户端没有这个模型的专门规则，下面是通用默认值，请按模型服务的实际能力修改；也可以用「快速配置」套用常见系列。";
}

/** 方案的依据没有公开部署文档支撑时给出提醒色，其余为普通提示。 */
function recipeNoteType(recipe: SeriesRecipe): "info" | "warning" {
  return recipe.kind === "self-hosted" && recipe.family.selfHosted?.documented === false
    ? "warning"
    : "info";
}

/** 单个模型的参数编辑：显示客户端默认值，只保存与默认值不同的部分。 */
export function ModelEditor({ rules, identity, overrides, upstream, onChange }: ModelEditorProps) {
  const { modelId, apiType, baseUrl } = identity;
  const [recipeNote, setRecipeNote] = useState<SeriesRecipe | null>(null);

  const builtin = useMemo(
    () => builtinParameters(rules, { modelId, apiType, baseUrl }),
    [rules, modelId, apiType, baseUrl],
  );
  const recognized = useMemo(
    () => rules.recognizes({ modelId, apiType, baseUrl }),
    [rules, modelId, apiType, baseUrl],
  );
  const genericMap = useMemo(() => genericThinkingMap(rules, apiType), [rules, apiType]);
  const recipes = useMemo(() => recipesFor(rules, { apiType, baseUrl }), [rules, apiType, baseUrl]);
  const effective = useMemo(() => applyOverrides(builtin, overrides), [builtin, overrides]);
  const modified = useMemo(
    () => new Set(modifiedItems(diffOverrides(builtin, effective))),
    [builtin, effective],
  );
  const family = familyOf(modelId);
  const thinkingUnsupported =
    !recognized && modified.has("thinking") && thinkingModeOf(effective.reasoningLevels) === "off";

  const ctx: EditorContext = {
    apiType,
    builtin,
    effective,
    modified,
    genericThinkingMap: genericMap,
    upstream,
    edit: (patch) => onChange(diffOverrides(builtin, { ...effective, ...patch })),
    restore: (item) => onChange(restoreItem(overrides, item)),
  };

  const applyRecipeById = (recipeId: string) => {
    const recipe = recipes.find((item) => item.id === recipeId);
    if (!recipe) return;
    onChange(
      diffOverrides(builtin, applyRecipe(rules, { modelId, apiType, baseUrl }, effective, recipe)),
    );
    setRecipeNote(recipe);
  };

  return (
    <div className="model-editor">
      <header className="model-editor__header">
        <div className="model-editor__title">
          <h3 className="mono wrap-anywhere">{modelId}</h3>
          {recognized ? (
            <StatusTag tone="success">已识别{family ? ` · ${family.label}` : ""}</StatusTag>
          ) : (
            <StatusTag tone="neutral">通用默认</StatusTag>
          )}
        </div>
        <p className="model-editor__summary">
          {summaryText(recognized, thinkingUnsupported)}
          新增参数在 TCode 0.0.9 起生效，更早的客户端仍可正常连接与升级。
        </p>
        <div className="model-editor__tools">
          <Select
            className="model-editor__recipe"
            showSearch={{ optionFilterProp: "label" }}
            aria-label="快速配置"
            placeholder="快速配置：套用常见系列的参数…"
            value={null}
            options={RECIPE_GROUPS.map((group) => ({
              label: group.label,
              options: recipes
                .filter((recipe) => recipe.kind === group.kind)
                .map((recipe) => ({
                  value: recipe.id,
                  label: `${recipe.family.label}（${recipe.family.vendor}）`,
                })),
            })).filter((group) => group.options.length > 0)}
            onChange={applyRecipeById}
          />
          <Button disabled={modified.size === 0} onClick={() => onChange({})}>
            全部恢复默认
          </Button>
        </div>
        {recipeNote ? (
          <Alert
            type={recipeNoteType(recipeNote)}
            showIcon
            closable
            onClose={() => setRecipeNote(null)}
            title={`已套用「${recipeNote.label}」`}
            description={recipeNote.hint}
          />
        ) : null}
      </header>
      <CapacitySection ctx={ctx} />
      <CapabilitySection ctx={ctx} />
      <ThinkingSection ctx={ctx} />
      <AdvancedSection ctx={ctx} />
    </div>
  );
}
