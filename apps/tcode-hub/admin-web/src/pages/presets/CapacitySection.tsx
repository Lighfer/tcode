import type { EditorContext } from "./editorTypes.js";
import { EditorSection } from "./EditorSection.js";
import { NumberChoice, type NumberChip } from "./NumberChoice.js";
import { ParameterRow } from "./ParameterRow.js";

const CONTEXT_CHIPS: readonly NumberChip[] = [
  { value: 8_192, label: "8K" },
  { value: 32_768, label: "32K" },
  { value: 65_536, label: "64K" },
  { value: 131_072, label: "128K" },
  { value: 200_000, label: "200K" },
  { value: 262_144, label: "256K" },
  // 客户端规则里 1M 上下文的模型绝大多数是 1,000,000，而不是 1,048,576。
  { value: 1_000_000, label: "1M" },
];

const OUTPUT_CHIPS: readonly NumberChip[] = [
  { value: 4_096, label: "4K" },
  { value: 8_192, label: "8K" },
  { value: 16_384, label: "16K" },
  { value: 32_768, label: "32K" },
  { value: 65_536, label: "64K" },
  { value: 131_072, label: "128K" },
];

const tokens = (value: number) => `${value.toLocaleString("en-US")} tokens`;

/** 上下文窗口与最大输出长度。 */
export function CapacitySection({ ctx }: { ctx: EditorContext }) {
  const { effective, builtin, upstream } = ctx;
  return (
    <EditorSection
      title="容量"
      hint="按模型服务实际支持的上限填写，客户端据此控制上下文压缩与输出长度。"
    >
      <ParameterRow
        ctx={ctx}
        item="contextWindow"
        hint="一次请求能容纳的输入与输出总量"
        defaultText={tokens(builtin.contextWindow)}
      >
        {(id) => (
          <NumberChoice
            id={id}
            value={effective.contextWindow}
            chips={CONTEXT_CHIPS}
            upstreamValue={upstream?.contextWindow}
            onChange={(contextWindow) => ctx.edit({ contextWindow })}
          />
        )}
      </ParameterRow>
      <ParameterRow
        ctx={ctx}
        item="maxOutputTokens"
        hint="单次回复最多生成的长度"
        defaultText={tokens(builtin.maxOutputTokens)}
      >
        {(id) => (
          <NumberChoice
            id={id}
            value={effective.maxOutputTokens}
            chips={OUTPUT_CHIPS}
            upstreamValue={upstream?.maxOutputTokens}
            onChange={(maxOutputTokens) => ctx.edit({ maxOutputTokens })}
          />
        )}
      </ParameterRow>
    </EditorSection>
  );
}
