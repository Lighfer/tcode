import { App } from "antd";
import { useDeferredValue, useMemo } from "react";
import { api } from "../../api/endpoints.js";
import type { ProviderPresetApiType, ProviderPresetEntry } from "../../api/types.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { useAction } from "../../hooks/useAction.js";
import type { BuiltinRules } from "../../lib/modelRules/builtinRules.js";
import {
  applyOverrides,
  builtinParameters,
  diffOverrides,
  modifiedItems,
} from "../../lib/modelRules/parameters.js";
import { modelSuggestions } from "../../lib/modelRules/suggestions.js";
import {
  buildPresetPayload,
  defaultThinkingByRules,
  MAX_MODEL_COUNT,
  type PresetFormIssue,
} from "../../lib/presetForm.js";
import { ConnectionSection } from "./ConnectionSection.js";
import { ModelEditor } from "./ModelEditor.js";
import type { ModelRowInfo } from "./ModelList.js";
import { ModelsSection } from "./ModelsSection.js";
import { usePresetDraft, type PresetField } from "./usePresetDraft.js";
import { useProbe } from "./useProbe.js";

export interface PresetDraft {
  /** 编辑的已有配置；`null` 表示新建。 */
  preset: ProviderPresetEntry | null;
  /** 客户端内置的模型规则，打开抽屉前已加载完成。 */
  rules: BuiltinRules;
}

const ISSUE_TEXT: Record<PresetFormIssue, string> = {
  name: "配置名称不能超过 64 个字符。",
  baseUrl: "请填写有效的 HTTP 或 HTTPS 模型接口地址。",
  models: `请至少添加一个有效模型（最多 ${MAX_MODEL_COUNT} 个）。`,
  apiKey: "请检查访问密钥的长度和格式。",
  parameters: "请检查模型参数。",
};

const isFieldIssue = (issue: PresetFormIssue): issue is PresetField =>
  issue === "baseUrl" || issue === "apiKey";

interface PresetFormProps extends PresetDraft {
  presets: readonly ProviderPresetEntry[];
  onClose: () => void;
  onSaved: () => void;
}

function PresetForm({ preset, rules, presets, onClose, onSaved }: PresetFormProps) {
  const { message } = App.useApp();
  const { busy, run } = useAction();
  // 客户端未识别的新模型默认「不支持」思考，避免通用写法被网关拒绝，见 model-parameters.spec.md。
  const defaultThinkingOf = useMemo(() => defaultThinkingByRules(rules), [rules]);
  const draft = usePresetDraft(preset, defaultThinkingOf);
  const { values, keyAction, selectedId } = draft;
  const { apiType } = values;
  // 地址输入过程中不逐字重算识别结果，停顿后再更新。
  const baseUrl = useDeferredValue(values.baseUrl);
  const probe = useProbe({
    apiType,
    baseUrl: values.baseUrl,
    apiKey: keyAction === "replace" ? values.apiKey : null,
    presetId: keyAction === "keep" && preset ? preset.id : null,
  });

  const rows = useMemo(
    () =>
      new Map<string, ModelRowInfo>(
        values.modelIds.map((modelId) => {
          const identity = { modelId, apiType, baseUrl };
          const settings = values.modelSettings.get(modelId);
          let modified = 0;
          if (settings) {
            const builtin = builtinParameters(rules, identity);
            modified = modifiedItems(
              diffOverrides(builtin, applyOverrides(builtin, settings)),
            ).length;
          }
          return [modelId, { recognized: rules.recognizes(identity), modified }];
        }),
      ),
    [rules, values.modelIds, values.modelSettings, apiType, baseUrl],
  );

  const configuredModelIds = useMemo(() => presets.flatMap((item) => item.modelIds), [presets]);
  const suggestions = useMemo(() => {
    const sameType = rules.templates.filter((template) => template.apiType === apiType);
    const otherType = rules.templates.filter((template) => template.apiType !== apiType);
    return modelSuggestions(
      [...sameType, ...otherType],
      probe.upstream,
      values.modelIds,
      configuredModelIds,
    );
  }, [rules, apiType, probe.upstream, values.modelIds, configuredModelIds]);

  const addModels = (modelIds: string[]) => {
    const result = draft.addModels(modelIds);
    if (result.invalid > 0) {
      message.warning(
        `有 ${result.invalid} 个模型 ID 无效（需为 1–200 个字符且不含控制字符），已忽略。`,
      );
    }
    if (result.limited > 0) {
      message.warning(`最多添加 ${MAX_MODEL_COUNT} 个模型，另有 ${result.limited} 个没有加入。`);
    }
  };

  const changeApiType = (next: ProviderPresetApiType) => {
    if (draft.changeApiType(next)) {
      message.info("接口类型已更改，各模型的思考写法与输出长度写法已恢复为默认值。");
    }
  };

  const submit = async () => {
    if (keyAction === "replace" && !values.apiKey.trim()) {
      draft.setProblem({ field: "apiKey", text: "请输入新的访问密钥，或选择不使用密钥。" });
      return;
    }
    const built = buildPresetPayload(
      {
        ...values,
        clearApiKey: keyAction === "clear" && preset?.hasApiKey === true,
        apiKey: keyAction === "replace" ? values.apiKey : "",
      },
      (modelId) => builtinParameters(rules, { modelId, apiType, baseUrl: values.baseUrl }),
    );
    if (!built.ok) {
      draft.setProblem({
        ...(isFieldIssue(built.issue) ? { field: built.issue } : {}),
        text: built.message ?? ISSUE_TEXT[built.issue],
      });
      return;
    }
    const saved = await run(
      () =>
        preset
          ? api.updateProviderPreset(preset.id, built.payload)
          : api.createProviderPreset(built.payload),
      (text) => draft.setProblem({ text }),
    );
    if (saved) {
      message.success("模型配置已保存，在线客户端将在 30 秒内同步。");
      onSaved();
    }
  };

  const { problem } = draft;
  return (
    <FormDrawer
      open
      size={1080}
      className="preset-drawer"
      title={preset ? "编辑模型配置" : "添加模型配置"}
      submitText="保存并下发"
      saving={busy}
      error={problem?.field ? null : (problem?.text ?? null)}
      submitDisabled={values.modelIds.length === 0}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <div className="preset-layout">
        <div className="preset-layout__side">
          <ConnectionSection
            preset={preset}
            presets={presets}
            draft={draft}
            probe={probe}
            addableUpstream={
              probe.upstream.filter((model) => !values.modelIds.includes(model.id)).length
            }
            onAddUpstream={() => addModels(probe.upstream.map((model) => model.id))}
            onApiTypeChange={changeApiType}
          />
          <ModelsSection draft={draft} suggestions={suggestions} info={rows} onAdd={addModels} />
        </div>
        {/* 以所选模型作 key：换一个模型时编辑区整体重建，滚动位置回到顶部。 */}
        <div className="preset-layout__editor" key={selectedId ?? ""}>
          {selectedId ? (
            <ModelEditor
              rules={rules}
              identity={{ modelId: selectedId, apiType, baseUrl }}
              overrides={values.modelSettings.get(selectedId) ?? {}}
              upstream={probe.upstream.find((model) => model.id === selectedId)}
              onChange={(settings) => draft.setSettings(selectedId, settings)}
            />
          ) : (
            <p className="model-editor__empty">添加模型后，在这里调整它的参数。</p>
          )}
        </div>
      </div>
    </FormDrawer>
  );
}

/** 添加与编辑共用的右侧抽屉；每次打开都以新的草稿开始。 */
export function PresetDrawer({
  draft,
  presets,
  onClose,
  onSaved,
}: {
  draft: PresetDraft | null;
  presets: readonly ProviderPresetEntry[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return draft ? (
    <PresetForm
      key={draft.preset?.id ?? "new"}
      preset={draft.preset}
      rules={draft.rules}
      presets={presets}
      onClose={onClose}
      onSaved={onSaved}
    />
  ) : null;
}
