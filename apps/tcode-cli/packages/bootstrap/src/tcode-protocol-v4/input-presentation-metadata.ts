import type { TurnInputIntentMetadata } from "@tcode/contracts";

/** 已接受输入的呈现元数据只复制既有事实，不能从当前设置或页面重建。 */
export function cloneInputPresentationMetadata(
  input: Pick<TurnInputIntentMetadata, "source" | "outputStyleSnapshot"> | undefined,
): Pick<TurnInputIntentMetadata, "source" | "outputStyleSnapshot"> {
  return {
    ...(input?.source ? { source: structuredClone(input.source) } : {}),
    ...(input?.outputStyleSnapshot !== undefined
      ? {
          outputStyleSnapshot:
            input.outputStyleSnapshot === null ? null : { ...input.outputStyleSnapshot },
        }
      : {}),
  };
}
