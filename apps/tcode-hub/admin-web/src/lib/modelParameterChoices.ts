/** 选项只编码现有 ModelConfig 的参数映射，不访问模型服务或写入个人选择。 */
export const REASONING_PRESETS = [
  { id: "inherit", label: "继承随包基础规则", values: undefined },
  { id: "off", label: "不提供思考选项", values: ["disabled"] },
  { id: "switch", label: "关闭 / 开启", values: ["disabled", "enabled"] },
  { id: "three", label: "低 / 中 / 高", values: ["low", "medium", "high"] },
  { id: "intensity", label: "低 / 高 / 最大", values: ["low", "high", "max"] },
  {
    id: "deepseek",
    label: "DeepSeek：关闭 / 低 / 高 / 最大",
    values: ["disabled", "low", "high", "max"],
  },
  {
    id: "full",
    label: "最小 / 低 / 中 / 高 / 极高",
    values: ["minimal", "low", "medium", "high", "xhigh"],
  },
] as const;

const effort =
  'reasoningLevel == "disabled" ? "none" : reasoningLevel == "enabled" ? "high" : reasoningLevel';
export const REASONING_MAPS = [
  { id: "inherit", label: "继承随包规则与协议", source: "" },
  {
    id: "deepseek",
    label: "DeepSeek：思考开关与深度",
    source: `{"thinking": {"type": reasoningLevel == "disabled" ? "disabled" : "enabled"}, "reasoning_effort": ${effort}}`,
  },
  {
    id: "effort",
    label: "OpenAI 兼容：reasoning_effort",
    source: `{"reasoning_effort": ${effort}}`,
  },
  {
    id: "nested",
    label: "Responses：reasoning.effort",
    source: `{"reasoning": {"effort": ${effort}}}`,
  },
  {
    id: "thinking",
    label: "DeepSeek 兼容：thinking 开关",
    source:
      'reasoningLevel == "disabled" ? {"thinking": {"type": "disabled"}} : {"thinking": {"type": "enabled"}}',
  },
  {
    id: "boolean",
    label: "Qwen 兼容：enable_thinking 开关",
    source: '{"enable_thinking": reasoningLevel != "disabled"}',
  },
  {
    id: "adaptive",
    label: "Anthropic：自适应思考与强度",
    source: `reasoningLevel == "disabled" ? {"thinking": {"type": "disabled"}} : {"thinking": {"type": "adaptive"}, "output_config": {"effort": reasoningLevel == "enabled" ? "high" : reasoningLevel}}`,
  },
  {
    id: "budget",
    label: "Anthropic：低 / 中 / 高思考预算",
    source:
      'reasoningLevel == "disabled" ? {"thinking": {"type": "disabled"}} : {"thinking": {"type": "enabled", "budget_tokens": reasoningLevel == "low" ? 1024 : reasoningLevel == "medium" ? 8192 : 16384}}',
  },
  { id: "empty", label: "不发送思考参数", source: "{}" },
] as const;

export const OUTPUT_MAPS = [
  { id: "inherit", label: "继承随包规则与协议", source: "" },
  {
    id: "tokens",
    label: "Chat / Anthropic：max_tokens",
    source: '{"max_tokens": maxOutputTokens}',
  },
  {
    id: "completion",
    label: "OpenAI：max_completion_tokens",
    source: '{"max_completion_tokens": maxOutputTokens}',
  },
  {
    id: "output",
    label: "Responses：max_output_tokens",
    source: '{"max_output_tokens": maxOutputTokens}',
  },
] as const;

export function matchingMap(choices: readonly { id: string; source: string }[], source: string) {
  const compact = (text: string) => text.replace(/\s+/g, "");
  return choices.find((choice) => compact(choice.source) === compact(source))?.id ?? "custom";
}

export const MODEL_CAPABILITIES = [
  ["supportsImage", "图片输入"],
  ["supportsVideo", "视频输入"],
  ["supportsAudio", "音频输入"],
  ["supportsPdf", "PDF 输入"],
  ["supportsToolCall", "工具调用"],
  ["supportsJsonSchemaOutput", "结构化输出"],
  ["supportsNativeWebSearch", "模型原生联网"],
  ["supportsMidConversationSystem", "会话中途系统消息"],
] as const;
