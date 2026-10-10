import { useState } from "react";
import { Field } from "../components/ui.js";
import {
  ModelBooleanField,
  ModelMapField,
  ModelNumberField,
} from "../components/ModelParameterFields.js";
import type { PresetModelSettingDraft } from "../lib/presetForm.js";
import {
  MODEL_CAPABILITIES,
  OUTPUT_MAPS,
  REASONING_MAPS,
  REASONING_PRESETS,
} from "../lib/modelParameterChoices.js";

function ModelSettings({
  modelId,
  value,
  disabled,
  onChange,
}: {
  modelId: string;
  value: PresetModelSettingDraft | undefined;
  disabled: boolean;
  onChange: (value: PresetModelSettingDraft | null) => void;
}) {
  const item = value ?? { maxImagesValue: "" };
  const [customLevels, setCustomLevels] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const levels = item.reasoningLevelValues;
  const preset = REASONING_PRESETS.find(
    (choice) => JSON.stringify(choice.values) === JSON.stringify(levels),
  );
  const update = (partial: Partial<PresetModelSettingDraft>) => {
    const next = { ...item, ...partial };
    onChange(
      Object.fromEntries(
        Object.entries(next).filter(([, field]) => field !== undefined),
      ) as unknown as PresetModelSettingDraft,
    );
  };
  return (
    <div className="model-parameter-body" key={resetKey}>
      <div className="form-grid">
        <ModelBooleanField
          label={`${modelId} 可用状态`}
          value={item.enabled}
          disabled={disabled}
          onChange={(enabled) => update({ enabled })}
        />
        <ModelNumberField
          label={`${modelId} 上下文容量`}
          value={item.contextWindowValue ?? ""}
          choices={[8192, 32768, 65536, 131072, 262144, 1048576]}
          disabled={disabled}
          onChange={(contextWindowValue) => update({ contextWindowValue })}
        />
        <ModelNumberField
          label={`${modelId} 最大输出长度`}
          value={item.maxOutputTokensValue ?? ""}
          choices={[1024, 4096, 8192, 16384, 32768, 65536, 131072, 262144, 393216]}
          disabled={disabled}
          onChange={(maxOutputTokensValue) => update({ maxOutputTokensValue })}
          hint="模型单次输出的硬上限；会话原有输出预算仍保留。"
        />
        <Field
          label={`${modelId} 思考档位`}
          hint="档位按由低到高排列，客户端会话中可选择；请以模型服务支持的档位为准。"
        >
          {(id) => (
            <>
              <select
                id={id}
                className="input"
                disabled={disabled}
                value={customLevels ? "custom" : (preset?.id ?? "custom")}
                onChange={(event) => {
                  const selected = REASONING_PRESETS.find(
                    (choice) => choice.id === event.target.value,
                  );
                  setCustomLevels(event.target.value === "custom");
                  if (selected)
                    update({
                      reasoningLevelValues: selected.values,
                      ...(selected.id === "off"
                        ? { reasoningLevelMapValue: "{}" }
                        : selected.id === "inherit" || preset?.id === "off"
                          ? { reasoningLevelMapValue: undefined }
                          : {}),
                    });
                }}
              >
                {REASONING_PRESETS.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
                <option value="custom">自定义有序档位（高级）</option>
              </select>
              {customLevels || (!preset && levels) ? (
                <input
                  className="input"
                  disabled={disabled}
                  aria-label={`${modelId} 自定义思考档位`}
                  placeholder="例如 low, medium, high；按由低到高填写"
                  value={levels?.join(", ") ?? ""}
                  onChange={(event) =>
                    update({
                      reasoningLevelValues: event.target.value
                        .split(/[,，]+/)
                        .map((part) => part.trim()),
                    })
                  }
                />
              ) : null}
            </>
          )}
        </Field>
      </div>
      <ModelMapField
        label={`${modelId} 思考参数映射`}
        source={item.reasoningLevelMapValue ?? ""}
        choices={REASONING_MAPS}
        disabled={disabled}
        onChange={(reasoningLevelMapValue) => update({ reasoningLevelMapValue })}
      />
      <details className="model-parameter-advanced">
        <summary>输入能力与高级参数</summary>
        <div className="form-grid model-parameter-body">
          {MODEL_CAPABILITIES.map(([key, label]) => (
            <ModelBooleanField
              key={key}
              label={`${modelId} ${label}`}
              value={item[key]}
              disabled={disabled}
              hint={
                key === "supportsNativeWebSearch" ? "声明模型能力，不开启个人联网工具。" : undefined
              }
              onChange={(field) =>
                update({
                  [key]: field,
                  ...(key === "supportsImage" && field === false ? { maxImagesValue: "" } : {}),
                })
              }
            />
          ))}
          {item.supportsImage !== false ? (
            <ModelNumberField
              label={`${modelId} 图片数量上限`}
              value={item.maxImagesValue}
              choices={[1, 2, 4, 8, 16, 32, 64]}
              unlimited
              disabled={disabled}
              hint="跟随目录图片能力时也可单独设限；超限发送由客户端拦截。"
              onChange={(maxImagesValue) => update({ maxImagesValue })}
            />
          ) : null}
        </div>
        <ModelMapField
          label={`${modelId} 输出长度参数映射`}
          source={item.maxOutputTokensMapValue ?? ""}
          choices={OUTPUT_MAPS}
          disabled={disabled}
          onChange={(maxOutputTokensMapValue) => update({ maxOutputTokensMapValue })}
        />
      </details>
      <button
        type="button"
        className="btn"
        disabled={disabled || !value}
        onClick={() => {
          setCustomLevels(false);
          setResetKey((current) => current + 1);
          onChange(null);
        }}
      >
        恢复该模型全部继承
      </button>
    </div>
  );
}

export function PresetModelSettingsEditor({
  modelIds,
  settings,
  disabled,
  onChange,
}: {
  modelIds: readonly string[];
  settings: Record<string, PresetModelSettingDraft> | undefined;
  disabled: boolean;
  onChange: (settings: Record<string, PresetModelSettingDraft>) => void;
}) {
  const update = (modelId: string, next: PresetModelSettingDraft | null) => {
    const result = { ...settings };
    if (next)
      Object.defineProperty(result, modelId, {
        value: next,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    else delete result[modelId];
    onChange(result);
  };
  return (
    <section className="form-section">
      <div className="form-section__heading">
        <h3>逐模型参数与能力</h3>
        <p>
          按模型维护思考档位、容量和能力差异。未修改的项目继承目录；新增参数在 TCode 0.0.9
          起生效，旧客户端仍可正常连接与升级。
        </p>
      </div>
      {!modelIds.length ? (
        <p className="muted">请先选择模型。</p>
      ) : (
        modelIds.map((modelId, index) => (
          <details
            key={modelId}
            className="model-parameter-card"
            open={index === 0}
            data-model-parameter-settings={modelId}
          >
            <summary>
              <span>{modelId}</span>
              <span className="muted">
                {settings && Object.hasOwn(settings, modelId) ? "已配置差异" : "继承目录"}
              </span>
            </summary>
            <ModelSettings
              modelId={modelId}
              value={settings && Object.hasOwn(settings, modelId) ? settings[modelId] : undefined}
              disabled={disabled}
              onChange={(next) => update(modelId, next)}
            />
          </details>
        ))
      )}
    </section>
  );
}
