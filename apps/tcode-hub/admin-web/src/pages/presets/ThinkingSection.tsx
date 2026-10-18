import { Checkbox, Collapse, Input, Segmented, Select } from "antd";
import { useId, useMemo } from "react";
import { checkOptionMap } from "../../lib/modelRules/expression.js";
import {
  changeThinkingLevels,
  changeThinkingMode,
  changeThinkingStyle,
  classifyThinking,
  stylesFor,
  thinkingModeOf,
  type ThinkingConfig,
  type ThinkingOrigin,
} from "../../lib/modelRules/thinking.js";
import {
  GENERIC_LEVEL_CHOICES,
  levelLabel,
  sortLevels,
  type ThinkingMode,
} from "../../lib/modelRules/thinkingStyles.js";
import type { EditorContext } from "./editorTypes.js";
import { EditorSection } from "./EditorSection.js";
import { ModifiedMark } from "./ParameterRow.js";
import { ThinkingPreview } from "./ThinkingPreview.js";

const MODE_OPTIONS: Array<{ value: ThinkingMode; label: string }> = [
  { value: "off", label: "不支持" },
  { value: "toggle", label: "开 / 关" },
  { value: "levels", label: "分档位" },
];

const MODE_HINT: Readonly<Record<ThinkingMode, string>> = {
  off: "该模型没有思考功能：客户端不显示思考选项。请求里追加的字段见下方预览。",
  toggle: "用户可以打开或关闭思考。",
  levels: "用户可以选择思考强度；「关闭」档表示允许不思考，至少保留一个档位。",
};

/** 当前写法不在目录里时，下拉框里代表它的选项。 */
const CURRENT_STYLE = "__current";
const CURRENT_LABEL: Readonly<Record<Exclude<ThinkingOrigin["kind"], "style">, string>> = {
  generic: "通用写法（同时发送多种字段）",
  "builtin-special": "沿用该模型的默认写法",
  custom: "自定义表达式",
};
const ORIGIN_NOTE: Readonly<Record<Exclude<ThinkingOrigin["kind"], "style">, string>> = {
  generic:
    "当前是客户端对未识别模型使用的通用写法：同时携带多种字段以兼容更多上游，但上游可能拒绝多余字段。建议改选下面明确的写法。",
  "builtin-special":
    "当前沿用该模型的客户端默认写法（不在常见写法之内）。可改选下面的写法，或自定义表达式。",
  custom: "当前是自定义表达式，见下方「自定义请求写法」。",
};

const EXPRESSION_HELP =
  '用变量 reasoningLevel 表示用户选择的档位，例如 {"reasoning_effort": reasoningLevel}；支持比较（==）、三元（条件 ? 值 : 值）与逻辑运算。';

interface StyleOption {
  value: string;
  label: string;
  summary: string;
}

/** 思考方式的可视化配置：模式、请求写法、档位与实时预览。 */
export function ThinkingSection({ ctx }: { ctx: EditorContext }) {
  const { effective, builtin, apiType } = ctx;
  const expressionId = useId();
  const current: ThinkingConfig = useMemo(
    () => ({ levels: effective.reasoningLevels, map: effective.reasoningMap }),
    [effective.reasoningLevels, effective.reasoningMap],
  );
  const origin = useMemo(
    () =>
      classifyThinking(
        current,
        { levels: builtin.reasoningLevels, map: builtin.reasoningMap },
        ctx.genericThinkingMap,
      ),
    [current, builtin.reasoningLevels, builtin.reasoningMap, ctx.genericThinkingMap],
  );
  const mode = thinkingModeOf(current.levels);
  const apply = (next: ThinkingConfig) =>
    ctx.edit({ reasoningLevels: next.levels, reasoningMap: next.map });

  const styles = stylesFor(apiType, mode);
  if (origin.kind === "style" && !styles.includes(origin.style)) styles.unshift(origin.style);
  const options: StyleOption[] = [
    ...(origin.kind === "style"
      ? []
      : [{ value: CURRENT_STYLE, label: CURRENT_LABEL[origin.kind], summary: "" }]),
    ...styles.map((style) => ({ value: style.id, label: style.label, summary: style.summary })),
  ];
  const levelChoices = sortLevels([
    ...(origin.kind === "style" ? origin.style.levelChoices : GENERIC_LEVEL_CHOICES),
    ...current.levels,
  ]);
  const expressionError = checkOptionMap(current.map, "reasoningLevel");

  return (
    <EditorSection
      title="思考（推理）"
      hint="按模型服务的接口约定设置；下方预览是客户端实际发给上游的内容。"
    >
      <div className="thinking-mode">
        <Segmented<ThinkingMode>
          aria-label="思考模式"
          options={MODE_OPTIONS}
          value={mode}
          onChange={(next) => apply(changeThinkingMode(current, origin, next, apiType))}
        />
        <ModifiedMark ctx={ctx} item="thinking" />
      </div>
      <p className="thinking-hint">{MODE_HINT[mode]}</p>

      {mode === "off" ? null : (
        <>
          <div className="thinking-field">
            <label htmlFor={`${expressionId}-style`}>请求写法</label>
            <Select<string, StyleOption>
              id={`${expressionId}-style`}
              value={origin.kind === "style" ? origin.style.id : CURRENT_STYLE}
              options={options}
              optionRender={(option) => (
                <div className="style-option">
                  <span>{option.data.label}</span>
                  {option.data.summary ? (
                    <span className="style-option__summary">{option.data.summary}</span>
                  ) : null}
                </div>
              )}
              onChange={(styleId) => {
                if (styleId !== CURRENT_STYLE) apply(changeThinkingStyle(current, styleId, mode));
              }}
            />
            <p className="thinking-hint">
              {origin.kind === "style" ? origin.style.summary : ORIGIN_NOTE[origin.kind]}
            </p>
          </div>
          {mode === "levels" ? (
            <div className="thinking-field">
              <span id={`${expressionId}-levels`}>可选档位</span>
              <Checkbox.Group
                aria-labelledby={`${expressionId}-levels`}
                value={[...current.levels]}
                options={levelChoices.map((level) => ({ value: level, label: levelLabel(level) }))}
                onChange={(levels) =>
                  apply(changeThinkingLevels(current, origin, levels.map(String)))
                }
              />
            </div>
          ) : null}
        </>
      )}

      <ThinkingPreview config={current} />

      <Collapse
        ghost
        size="small"
        defaultActiveKey={origin.kind === "custom" ? ["expression"] : []}
        items={[
          {
            key: "expression",
            label: "自定义请求写法（高级）",
            children: (
              <div className="thinking-field">
                <Input.TextArea
                  id={expressionId}
                  aria-label="思考请求写法表达式"
                  className="mono"
                  autoSize={{ minRows: 2, maxRows: 8 }}
                  spellCheck={false}
                  value={effective.reasoningMap}
                  {...(expressionError ? { "aria-invalid": true } : {})}
                  onChange={(event) => ctx.edit({ reasoningMap: event.target.value })}
                />
                {expressionError ? (
                  <p className="expression-error" role="alert">
                    {expressionError}
                  </p>
                ) : null}
                <p className="thinking-hint">{EXPRESSION_HELP}</p>
              </div>
            ),
          },
        ]}
      />
    </EditorSection>
  );
}
