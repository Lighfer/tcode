import { create } from "zustand";
import type { CodeCommentComposerAttachment } from "@/lib/codeCommentContext.js";
import type { WebElementContextComposerAttachment } from "@/lib/webElementContext.js";
import type { PptxElementReference } from "@/lib/pptxElementReference.js";

interface ComposerPromptContextKinds {
  code: readonly CodeCommentComposerAttachment[];
  web: readonly WebElementContextComposerAttachment[];
  pptx: readonly PptxElementReference[];
}
const EMPTY: readonly never[] = [];
/** 未提交的结构化上下文只保留在 Renderer 内存中，项目切换不代表用户删除内容。 */
export const useComposerPromptContextStore = create<{
  scopes: Record<string, Partial<ComposerPromptContextKinds>>;
}>(() => ({ scopes: {} }));

export function readComposerPromptContexts<K extends keyof ComposerPromptContextKinds>(
  kind: K,
  scopeKey: string,
): ComposerPromptContextKinds[K] {
  return useComposerPromptContextStore.getState().scopes[scopeKey]?.[kind] ?? EMPTY;
}
/** 发送接纳、显式删除和编辑都修改同一作用域，不能清空另一个项目的草稿。 */
export function updateComposerPromptContexts<K extends keyof ComposerPromptContextKinds>(
  kind: K,
  scopeKey: string,
  update: (current: ComposerPromptContextKinds[K]) => ComposerPromptContextKinds[K],
): void {
  useComposerPromptContextStore.setState((state) => {
    const scope = state.scopes[scopeKey] ?? {};
    const next = update(scope[kind] ?? EMPTY);
    const remaining = { ...scope, [kind]: next };
    if (next.length === 0) delete remaining[kind];
    if (!Object.keys(remaining).length) {
      const { [scopeKey]: _removed, ...scopes } = state.scopes;
      return { scopes };
    }
    return { scopes: { ...state.scopes, [scopeKey]: remaining } };
  });
}
