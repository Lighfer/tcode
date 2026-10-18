import { Collapse, Input, Select } from "antd";
import { useId, useState } from "react";
import { checkOptionMap, sameOptionMap } from "../../lib/modelRules/expression.js";
import { FlagCell } from "./CapabilitySection.js";
import type { EditorContext } from "./editorTypes.js";
import { ParameterRow } from "./ParameterRow.js";

const CUSTOM = "custom";

// 括号里的说明与客户端对各接口类型的通用默认写法一致：Claude 兼容接口 max_tokens，标准对话接口
// max_completion_tokens，Responses 接口 max_output_tokens。
const OUTPUT_FIELDS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "max_tokens", label: "max_tokens（传统写法，Claude 兼容接口使用）" },
  {
    value: "max_completion_tokens",
    label: "max_completion_tokens（OpenAI 较新写法，标准对话接口的通用默认）",
  },
  { value: "max_output_tokens", label: "max_output_tokens（Responses 接口）" },
];

const fieldExpression = (field: string) => `{"${field}": maxOutputTokens}`;

/** 少数需要调整的内部写法：输出长度写入请求的哪个字段，以及是否启用该模型。 */
export function AdvancedSection({ ctx }: { ctx: EditorContext }) {
  const { effective } = ctx;
  const expressionId = useId();
  const [customChosen, setCustomChosen] = useState(false);
  const matched = OUTPUT_FIELDS.find((field) =>
    sameOptionMap(effective.outputMap, fieldExpression(field.value), "maxOutputTokens", [
      effective.maxOutputTokens,
    ]),
  );
  const selected = customChosen || !matched ? CUSTOM : matched.value;
  const expressionError = checkOptionMap(effective.outputMap, "maxOutputTokens");

  return (
    <Collapse
      ghost
      size="small"
      className="advanced-section"
      items={[
        {
          key: "advanced",
          label: "高级设置",
          children: (
            <>
              <ParameterRow ctx={ctx} item="outputMap" hint="最大输出长度写入请求的哪个字段">
                {(id) => (
                  <>
                    <Select
                      id={id}
                      value={selected}
                      options={[...OUTPUT_FIELDS, { value: CUSTOM, label: "自定义表达式" }]}
                      onChange={(value) => {
                        setCustomChosen(value === CUSTOM);
                        if (value !== CUSTOM) ctx.edit({ outputMap: fieldExpression(value) });
                      }}
                    />
                    {selected === CUSTOM ? (
                      <div className="output-expression">
                        <Input.TextArea
                          id={expressionId}
                          aria-label="输出长度请求写法表达式"
                          className="mono"
                          autoSize={{ minRows: 2, maxRows: 6 }}
                          spellCheck={false}
                          value={effective.outputMap}
                          {...(expressionError ? { "aria-invalid": true } : {})}
                          onChange={(event) => ctx.edit({ outputMap: event.target.value })}
                        />
                        {expressionError ? (
                          <p className="expression-error" role="alert">
                            {expressionError}
                          </p>
                        ) : null}
                        <p className="thinking-hint">
                          用变量 maxOutputTokens 表示最大输出长度，例如{" "}
                          {`{"max_tokens": maxOutputTokens}`}。
                        </p>
                      </div>
                    ) : null}
                  </>
                )}
              </ParameterRow>
              <FlagCell
                ctx={ctx}
                item="enabled"
                hint="关闭后客户端无法选用这个模型，已有设置仍然保留"
              />
            </>
          ),
        },
      ]}
    />
  );
}
