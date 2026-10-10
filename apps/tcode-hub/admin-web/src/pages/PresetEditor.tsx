import { useState, type FormEvent } from "react";
import { api } from "../api/endpoints.js";
import type { ProviderPresetEntry } from "../api/types.js";
import { Dialog } from "../components/Dialog.js";
import { ModelSelection } from "../components/ModelSelection.js";
import { PresetModelSettingsEditor } from "./PresetModelParametersEditor.js";
import { Field, Notice } from "../components/ui.js";
import { useToast } from "../components/Toast.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import {
  collectConnectionChoices,
  collectModelChoices,
  selectPresetModels,
} from "../lib/modelChoices.js";
import {
  buildPresetPayload,
  emptyPresetForm,
  formFromPreset,
  parseModelIdsText,
  PRESET_API_TYPES,
  PRESET_API_TYPE_LABELS,
  type PresetFormValues,
} from "../lib/presetForm.js";

type KeyAction = "keep" | "replace" | "clear";
type BusinessValues = Omit<PresetFormValues, "clearApiKey"> & { keyAction: KeyAction };
export interface PresetDraft {
  preset: ProviderPresetEntry | null;
}
interface Props {
  draft: PresetDraft | null;
  onClose: () => void;
  onSaved: () => void;
}
async function loadChoices() {
  const providers = await api.providerPresets();
  return {
    connections: collectConnectionChoices(providers.presets),
    choices: collectModelChoices(providers.presets),
  };
}
function PresetForm({
  preset,
  onClose,
  onSaved,
}: {
  preset: ProviderPresetEntry | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { busy, run } = useAction();
  const choices = useAsync(loadChoices);
  const choiceData = choices.data;
  const [values, setValues] = useState<BusinessValues>(() => {
    const { clearApiKey: _clear, ...form } = preset ? formFromPreset(preset) : emptyPresetForm();
    return { ...form, keyAction: preset?.hasApiKey ? "keep" : "clear" };
  });
  const [problem, setProblem] = useState<string | null>(null);
  const update = (partial: Partial<BusinessValues>) => {
    setProblem(null);
    setValues((current) => ({ ...current, ...partial }));
  };
  const selected = parseModelIdsText(values.modelIdsText);
  const selectModels = (ids: string[]) =>
    setValues((current) => {
      const next = selectPresetModels({ ...current, clearApiKey: false }, ids);
      return { ...current, modelIdsText: next.modelIdsText, defaultModelId: next.defaultModelId };
    });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (values.keyAction === "replace" && !values.apiKey.trim()) {
      setProblem("请输入新的访问密钥，或选择不使用密钥。");
      return;
    }
    const payload = buildPresetPayload({
      ...values,
      name: values.name.trim() || (selected[0] ? selected[0].slice(0, 50) + " 模型服务" : ""),
      clearApiKey: values.keyAction === "clear" && preset?.hasApiKey === true,
      apiKey: values.keyAction === "replace" ? values.apiKey : "",
    });
    if (!payload.ok) {
      const messages = {
        name: "请填写有效的配置名称。",
        baseUrl: "请填写有效的 HTTP 或 HTTPS 模型接口地址。",
        models: "请至少选择一个有效模型，默认模型必须在所选列表中。",
        apiKey: "请检查访问密钥的长度和格式。",
        images: "图片数量上限需为1至1000的整数，也可选择继承目录或不限制。",
        parameters: "请检查上下文、输出上限、思考档位及参数映射。",
      };
      setProblem(payload.message ?? messages[payload.issue]);
      return;
    }
    const saved = await run(
      () =>
        preset
          ? api.updateProviderPreset(preset.id, payload.payload)
          : api.createProviderPreset(payload.payload),
      setProblem,
    );
    if (saved) {
      toast.success("模型配置已保存，在线客户端将在 30 秒内同步。");
      onSaved();
    }
  };
  return (
    <Dialog
      open
      title={preset ? "编辑模型配置" : "添加模型配置"}
      onClose={onClose}
      closeDisabled={busy}
    >
      <form className="business-form" onSubmit={submit}>
        <p className="form-intro">
          配置模型服务的连接方式。保存后下发到所有客户端，客户端可使用这些模型并保留自己的个人配置。
        </p>
        {problem ? (
          <Notice tone="danger">
            <span role="alert">{problem}</span>
          </Notice>
        ) : null}
        {!preset && choices.data?.connections.length ? (
          <Field label="从已有连接开始" hint="复用已登记配置的连接信息，访问密钥另行设置。">
            {(id) => (
              <select
                id={id}
                className="input"
                defaultValue=""
                disabled={busy}
                onChange={(event) => {
                  const source = choices.data?.connections.find(
                    (item) => item.id === event.target.value,
                  );
                  if (source)
                    update({
                      name: "",
                      apiType: source.apiType,
                      baseUrl: source.baseUrl,
                      modelIdsText: source.modelIds.join("\n"),
                      defaultModelId: source.defaultModelId,
                      apiKey: "",
                      keyAction: "clear",
                      modelSettings: {},
                    });
                }}
              >
                <option value="">手动配置新的服务</option>
                {choiceData?.connections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · 已登记配置
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
        <section className="form-section">
          <div className="form-section__heading">
            <h3>连接模型服务</h3>
            <p>选择服务所支持的接口类型，地址由模型服务管理员提供。</p>
          </div>
          <div className="form-grid">
            <Field label="配置名称" hint="可选；留空时按第一个模型自动命名。">
              {(id) => (
                <input
                  id={id}
                  className="input"
                  value={values.name}
                  disabled={busy}
                  maxLength={64}
                  placeholder={selected[0] ? selected[0] + " 模型服务" : "保存时自动命名"}
                  onChange={(event) => update({ name: event.target.value })}
                />
              )}
            </Field>
            <Field label="接口类型">
              {(id) => (
                <select
                  id={id}
                  className="input"
                  value={values.apiType}
                  disabled={busy}
                  onChange={(event) =>
                    update({ apiType: event.target.value as PresetFormValues["apiType"] })
                  }
                >
                  {PRESET_API_TYPES.map((type) => (
                    <option value={type} key={type}>
                      {PRESET_API_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <Field label="模型接口地址" hint="填写服务提供的完整基础地址；标准对话接口通常包含 /v1。">
            {(id) => (
              <input
                id={id}
                className="input"
                type="url"
                required
                value={values.baseUrl}
                disabled={busy}
                placeholder="填写完整接口地址，按服务要求包含 /v1"
                onChange={(event) => update({ baseUrl: event.target.value })}
              />
            )}
          </Field>
          <Field label="访问密钥方式">
            {(id) => (
              <select
                id={id}
                className="input"
                value={values.keyAction}
                disabled={busy}
                onChange={(event) =>
                  update({ keyAction: event.target.value as KeyAction, apiKey: "" })
                }
              >
                {preset?.hasApiKey ? <option value="keep">保留已配置密钥</option> : null}
                <option value="replace">设置新的访问密钥</option>
                <option value="clear">服务不需要密钥</option>
              </select>
            )}
          </Field>
          {values.keyAction === "replace" ? (
            <Field label="新的访问密钥" hint="密钥会随模型配置下发给客户端，请使用专用密钥。">
              {(id) => (
                <input
                  id={id}
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={values.apiKey}
                  disabled={busy}
                  onChange={(event) => update({ apiKey: event.target.value })}
                />
              )}
            </Field>
          ) : null}
        </section>
        {choices.error ? <Notice>暂时未能读取可选模型，仍可添加自定义模型 ID。</Notice> : null}
        <ModelSelection
          choices={choices.data?.choices ?? []}
          selected={selected}
          onChange={selectModels}
          disabled={busy}
        />
        <Field label="默认模型" hint="客户端使用此配置时默认选择的模型。">
          {(id) => (
            <select
              id={id}
              className="input"
              value={values.defaultModelId}
              disabled={busy || !selected.length}
              onChange={(event) => update({ defaultModelId: event.target.value })}
            >
              {!selected.length ? <option value="">请先选择模型</option> : null}
              {selected.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          )}
        </Field>
        <PresetModelSettingsEditor
          modelIds={selected}
          settings={values.modelSettings}
          disabled={busy}
          onChange={(modelSettings) => update({ modelSettings })}
        />
        <div className="dialog__actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy || !selected.length}>
            保存并下发
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function PresetEditor({ draft, onClose, onSaved }: Props) {
  return draft ? (
    <PresetForm
      key={draft.preset?.id ?? "new"}
      preset={draft.preset}
      onClose={onClose}
      onSaved={onSaved}
    />
  ) : null;
}
