import { Alert, Input, Select } from "antd";
import { useState } from "react";
import type { ProviderPresetApiType, ProviderPresetEntry } from "../../api/types.js";
import { Field } from "../../components/Field.js";
import { FormSection } from "../../components/FormSection.js";
import { MAX_NAME_LENGTH, PRESET_API_TYPES, PRESET_API_TYPE_LABELS } from "../../lib/presetForm.js";
import { ProbePanel } from "./ProbePanel.js";
import type { KeyAction, PresetDraftState, PresetField } from "./usePresetDraft.js";
import type { ProbeState } from "./useProbe.js";

const KEY_RISK =
  "客户端接口免登录，内网任何知道 Hub 地址的主机都能读到下发的密钥；密钥也以明文存放在 Hub 数据库中，备份数据目录即带走密钥。只填写允许内网全体使用者共用的专用密钥（建议限额、可随时吊销），不要填写个人或高权限密钥。服务无需鉴权时选择「服务不需要密钥」。";

interface ConnectionSectionProps {
  /** 正在编辑的已有配置；新建时为 null。 */
  preset: ProviderPresetEntry | null;
  presets: readonly ProviderPresetEntry[];
  draft: PresetDraftState;
  probe: ProbeState;
  addableUpstream: number;
  onAddUpstream: () => void;
  onApiTypeChange: (apiType: ProviderPresetApiType) => void;
}

/** 连接信息：名称、接口类型、地址、访问密钥，以及连通测试。 */
export function ConnectionSection({
  preset,
  presets,
  draft,
  probe,
  addableUpstream,
  onAddUpstream,
  onApiTypeChange,
}: ConnectionSectionProps) {
  const { values, keyAction, problem } = draft;
  const [copySource, setCopySource] = useState("");
  const fieldError = (field: PresetField) => (problem?.field === field ? problem.text : null);

  return (
    <FormSection title="连接" hint="选择服务所支持的接口类型，地址与密钥由模型服务管理员提供。">
      {!preset && presets.length > 0 ? (
        <Field
          label="从已有配置复制"
          extra="复用已登记配置的连接与模型清单，访问密钥与模型参数另行设置。"
        >
          {(id) => (
            <Select
              id={id}
              value={copySource}
              options={[
                { value: "", label: "手动配置新的服务" },
                ...presets.map((item) => ({
                  value: item.id,
                  label: `${item.name} · ${item.baseUrl}`,
                })),
              ]}
              onChange={(id) => {
                setCopySource(id);
                const source = presets.find((item) => item.id === id);
                if (source) draft.copyConnection(source);
              }}
            />
          )}
        </Field>
      ) : null}
      <Field label="配置名称" extra="可选；留空时按第一个模型自动命名。">
        {(id) => (
          <Input
            id={id}
            maxLength={MAX_NAME_LENGTH}
            value={values.name}
            placeholder={values.modelIds[0] ? `${values.modelIds[0]} 模型服务` : "保存时自动命名"}
            onChange={(event) => draft.update({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label="接口类型">
        {(id) => (
          <Select
            id={id}
            value={values.apiType}
            options={PRESET_API_TYPES.map((type) => ({
              value: type,
              label: PRESET_API_TYPE_LABELS[type],
            }))}
            onChange={onApiTypeChange}
          />
        )}
      </Field>
      <Field
        label="模型接口地址"
        required
        extra="填写服务提供的完整基础地址；标准对话接口通常包含 /v1。"
        error={fieldError("baseUrl")}
      >
        {(id, aria) => (
          <Input
            id={id}
            {...aria}
            type="url"
            value={values.baseUrl}
            placeholder="模型服务的基础地址"
            onChange={(event) => draft.update({ baseUrl: event.target.value })}
          />
        )}
      </Field>
      <Field label="访问密钥">
        {(id) => (
          <Select<KeyAction>
            id={id}
            value={keyAction}
            options={[
              ...(preset?.hasApiKey ? [{ value: "keep" as const, label: "保留已配置的密钥" }] : []),
              { value: "replace" as const, label: "设置新的访问密钥" },
              { value: "clear" as const, label: "服务不需要密钥" },
            ]}
            onChange={draft.setKeyAction}
          />
        )}
      </Field>
      {keyAction === "replace" ? (
        <>
          <Field label="新的访问密钥" required error={fieldError("apiKey")}>
            {(id, aria) => (
              <Input.Password
                id={id}
                {...aria}
                autoComplete="new-password"
                value={values.apiKey}
                onChange={(event) => draft.update({ apiKey: event.target.value })}
              />
            )}
          </Field>
          <Alert
            type="warning"
            showIcon
            title="密钥会以明文下发给内网所有客户端"
            description={KEY_RISK}
          />
        </>
      ) : null}
      <ProbePanel
        probe={probe}
        disabled={values.baseUrl.trim() === ""}
        addable={addableUpstream}
        onAddAll={onAddUpstream}
      />
    </FormSection>
  );
}
