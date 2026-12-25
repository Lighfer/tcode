import {
  isBlockIndex,
  type Model,
  type ModelMessageContent,
  type ModelReasoningContentBlock,
  type ModelTextContentBlock,
  type TokenUsageInfo,
} from "@tcode/contracts";
import type {
  ReasoningContentInput,
  RuntimeMessageEntry,
  RuntimeMessageMessageEntry,
  ToolCallInput,
} from "./message-history-entry-types.js";

/**
 * 有序 assistant 的一个块。所有块都带 blockIndex。
 * provider_tool 是服务端已执行的工具：遇到它就把之前的内容切成一轮。
 */
export type AssistantHistoryBlock =
  | { kind: "content"; block: ModelReasoningContentBlock | ModelTextContentBlock }
  | { kind: "tool"; call: ToolCallInput }
  | {
      kind: "provider_tool";
      call: ToolCallInput;
      /** 缺失时只回放这一轮的正文，不留下没有结果的调用。 */
      result?: { output: string; isError: boolean };
    };

export function cloneReasoningBlock(block: ReasoningContentInput): ReasoningContentInput {
  return {
    ...block,
    providerOptions: block.providerOptions ? { ...block.providerOptions } : undefined,
  };
}

export function cloneTokenUsageInfo(tokens: TokenUsageInfo): TokenUsageInfo {
  return {
    ...tokens,
    cache: { ...tokens.cache },
  };
}

// 只复制模型历史需要的字段；providerExecuted 等运行时标记不进入历史，live 与冷恢复构造的结果一致。
export function cloneHistoryToolCall(call: ToolCallInput): ToolCallInput {
  return {
    id: call.id,
    name: call.name,
    input: call.input,
    ...(call.modelCallWrapper ? { modelCallWrapper: call.modelCallWrapper } : {}),
    // Gemini 签名属于模型历史，live 与冷恢复都要带上。
    ...(call.providerReplay ? { providerReplay: call.providerReplay } : {}),
  };
}

// 旧条目与有序条目共用的条目外壳，两条路径的 message 字段因此一致。
export function assistantEntry(
  content: ModelMessageContent,
  toolCalls: ToolCallInput[] | undefined,
  model: Pick<Model, "providerId" | "modelId"> | undefined,
  tokens: TokenUsageInfo | undefined,
): RuntimeMessageMessageEntry {
  return {
    message: {
      role: "assistant",
      content,
      ...(toolCalls ? { toolCalls } : {}),
      ...(model ? { providerId: model.providerId, modelId: model.modelId } : {}),
    },
    ...(tokens ? { tokens: cloneTokenUsageInfo(tokens) } : {}),
  };
}

/**
 * 一次模型请求可能产出多条 entry（服务端工具轮次 + 最后一轮），只在第一条 assistant 上记标记：
 * 标记之前的签名 reasoning 不再回放，这次请求自己产出的 reasoning 都在标记之后，必须保留，
 * 否则保留的 thinking 中间出现缺口，后面的块同样失效。
 */
export function withSignedReasoningReset(
  entries: readonly RuntimeMessageEntry[],
): RuntimeMessageEntry[] {
  const index = entries.findIndex(
    (entry) =>
      !("kind" in entry && entry.kind === "attachment") && entry.message.role === "assistant",
  );
  if (index < 0) return [...entries];
  const marked = [...entries];
  const entry = marked[index];
  if (!entry || ("kind" in entry && entry.kind === "attachment")) return marked;
  marked[index] = { ...entry, message: { ...entry.message, signedReasoningReset: true } };
  return marked;
}

export function hasAssistantReasoningContent(reasoning: ModelReasoningContentBlock): boolean {
  return reasoning.text.length > 0 || Object.keys(reasoning.providerOptions ?? {}).length > 0;
}

function assistantHistoryBlockIndex(block: AssistantHistoryBlock): number | undefined {
  return block.kind === "content" ? block.block.blockIndex : block.call.blockIndex;
}

export function hasOrderedAssistantHistoryBlocks(
  blocks: readonly AssistantHistoryBlock[],
): boolean {
  return blocks.every((block) => isBlockIndex(assistantHistoryBlockIndex(block)));
}

/**
 * live 与冷恢复构造有序 assistant 条目的唯一入口，两条路径因此产出相同条目。
 * - 按 blockIndex 稳定排序；去掉没有内容的 reasoning 和空字符串文字；文字块不合并。
 * - 服务端工具把之前的内容切成一轮：assistant(内容, [服务端工具]) + tool(结果)。
 * - 本地工具都放进最后一个条目；usage 只在没有服务端工具时附加。
 */
export function buildAssistantEntries(input: {
  blocks: readonly AssistantHistoryBlock[];
  model?: Pick<Model, "providerId" | "modelId">;
  tokens?: TokenUsageInfo;
  /** 有服务端工具时，同一条持久化 assistant 拆出的条目共用的 compact 分组键。 */
  groupKey?: string;
  /** 冷恢复保留带 usage 的空 assistant 作为上下文估算锚点。 */
  keepEmptyFinal?: boolean;
}): RuntimeMessageMessageEntry[] {
  const sorted = [...input.blocks].sort(
    (left, right) => assistantHistoryBlockIndex(left)! - assistantHistoryBlockIndex(right)!,
  );
  const entries: RuntimeMessageMessageEntry[] = [];
  let content: Array<ModelReasoningContentBlock | ModelTextContentBlock> = [];
  const localToolCalls: ToolCallInput[] = [];
  let hasProviderTool = false;
  for (const block of sorted) {
    if (block.kind === "content") {
      const keep =
        block.block.type === "reasoning"
          ? hasAssistantReasoningContent(block.block)
          : block.block.text.length > 0;
      if (keep) content.push(cloneOrderedContentBlock(block.block));
      continue;
    }
    if (block.kind === "tool") {
      localToolCalls.push(cloneOrderedToolCall(block.call));
      continue;
    }
    hasProviderTool = true;
    const toolCalls = block.result ? [cloneOrderedToolCall(block.call)] : undefined;
    if (content.length === 0 && !toolCalls) continue;
    entries.push(createOrderedAssistantEntry(content, toolCalls, input.model));
    if (block.result) {
      entries.push({
        message: {
          role: "tool",
          content: block.result.output,
          toolCallId: block.call.id,
          toolName: block.call.name,
          isError: block.result.isError,
        },
      });
    }
    content = [];
  }
  // 有服务端工具时 usage 是服务端多轮合计，不作为估算锚点，也就不保留空 assistant。
  if (
    content.length > 0 ||
    localToolCalls.length > 0 ||
    (input.keepEmptyFinal && !hasProviderTool)
  ) {
    entries.push(
      createOrderedAssistantEntry(
        content,
        localToolCalls.length > 0 ? localToolCalls : undefined,
        input.model,
        hasProviderTool ? undefined : input.tokens,
      ),
    );
  }
  return withCompactGroupKey(entries, hasProviderTool ? input.groupKey : undefined);
}

function createOrderedAssistantEntry(
  content: Array<ModelReasoningContentBlock | ModelTextContentBlock>,
  toolCalls: ToolCallInput[] | undefined,
  model: Pick<Model, "providerId" | "modelId"> | undefined,
  tokens?: TokenUsageInfo,
): RuntimeMessageMessageEntry {
  // 没有内容块时与旧条目一样用空字符串，避免空数组走不同的 provider 序列化。
  return assistantEntry(content.length > 0 ? content : "", toolCalls, model, tokens);
}

function cloneOrderedContentBlock(
  block: ModelReasoningContentBlock | ModelTextContentBlock,
): ModelReasoningContentBlock | ModelTextContentBlock {
  // 文字块的字段都属于模型历史（含 Gemini 签名 providerReplay），整体浅拷贝。
  return block.type === "reasoning" ? cloneReasoningBlock(block) : { ...block };
}

function cloneOrderedToolCall(call: ToolCallInput): ToolCallInput {
  return { ...cloneHistoryToolCall(call), blockIndex: call.blockIndex };
}

/**
 * 一次响应切出的服务端工具轮次与最后一轮在数据库里是同一条 assistant 消息，在 runtime 里是多条
 * assistant entry；给这些 entry 打同一个分组键，compact 才与持久化边界一致。没有键时原样返回。
 */
export function withCompactGroupKey<T extends RuntimeMessageEntry>(
  entries: readonly T[],
  key: string | undefined,
): T[] {
  if (!key) return [...entries];
  return entries.map((entry) =>
    !("kind" in entry && entry.kind === "attachment") && entry.message.role === "assistant"
      ? { ...entry, compactGroupKey: key }
      : entry,
  );
}
