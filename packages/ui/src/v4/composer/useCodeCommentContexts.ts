import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  readComposerPromptContexts,
  updateComposerPromptContexts,
  useComposerPromptContextStore,
} from "@/store/composerPromptContextStore.js";
import {
  CODE_COMMENT_ADD_TO_CHAT_EVENT,
  CODE_COMMENT_REMOVE_FROM_CHAT_EVENT,
  getCodeCommentWorkspaceKey,
  isCodeCommentAddToChatEvent,
  isCodeCommentPayload,
  isCodeCommentRemoveFromChatEvent,
  isCodeCommentRemovePayload,
  type CodeCommentComposerAttachment,
} from "@/lib/codeCommentContext.js";
import { isComposerEditScopeId } from "@/composer-edit-mode/contract.js";

/** 进入编辑态前为 edit scope 预置待编辑消息的代码评论。 */
export function seedCodeCommentContextsForScope(
  scopeKey: string,
  contexts: readonly CodeCommentComposerAttachment[],
) {
  updateComposerPromptContexts("code", scopeKey, () => [...contexts]);
}

interface UseCodeCommentContextsOptions {
  listenAddToChatEvents?: boolean;
  onContextRemoved?: (context: CodeCommentComposerAttachment) => void;
  requestFocus?: () => void;
  scopeKey: string;
}

interface UseCodeCommentContextsResult {
  contexts: readonly CodeCommentComposerAttachment[];
  hasContexts: boolean;
  removeContext: (
    context: Pick<CodeCommentComposerAttachment, "id" | "workspaceIdentity" | "workspacePath">,
  ) => void;
  clearContexts: () => void;
  getContexts: () => readonly CodeCommentComposerAttachment[];
}

function createCodeCommentAttachmentId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `code-comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function contextKey(
  context: Pick<CodeCommentComposerAttachment, "id" | "workspaceIdentity" | "workspacePath">,
) {
  return `${getCodeCommentWorkspaceKey(context.workspacePath, context.workspaceIdentity)}\0${context.id}`;
}

export function useCodeCommentContexts({
  listenAddToChatEvents = true,
  onContextRemoved,
  requestFocus,
  scopeKey,
}: UseCodeCommentContextsOptions): UseCodeCommentContextsResult {
  const contexts = useComposerPromptContextStore(() =>
    readComposerPromptContexts("code", scopeKey),
  );
  const contextsRef = useRef(contexts);
  contextsRef.current = contexts;
  const callbacksRef = useRef({ onContextRemoved, requestFocus });
  callbacksRef.current = { onContextRemoved, requestFocus };

  const commitContexts = useCallback(
    (next: readonly CodeCommentComposerAttachment[]) => {
      const nextKeys = new Set(next.map(contextKey));
      for (const context of contextsRef.current) {
        if (!nextKeys.has(contextKey(context))) {
          callbacksRef.current.onContextRemoved?.(context);
        }
      }
      contextsRef.current = next;
      updateComposerPromptContexts("code", scopeKey, () => next);
    },
    [scopeKey],
  );

  const removeContext = useCallback(
    (target: Pick<CodeCommentComposerAttachment, "id" | "workspaceIdentity" | "workspacePath">) => {
      const targetKey = contextKey(target);
      const next = contextsRef.current.filter((context) => contextKey(context) !== targetKey);
      if (next.length !== contextsRef.current.length) {
        commitContexts(next);
      }
    },
    [commitContexts],
  );

  const clearContexts = useCallback(() => {
    if (contextsRef.current.length > 0) {
      commitContexts([]);
    }
  }, [commitContexts]);

  const getContexts = useCallback(() => contextsRef.current, []);

  useEffect(() => {
    if (!listenAddToChatEvents || typeof window === "undefined") return;

    const handleAdd = (event: Event) => {
      if (
        !isCodeCommentAddToChatEvent(event) ||
        !isCodeCommentPayload(event.detail) ||
        (event.detail.draftScopeKey !== undefined && event.detail.draftScopeKey !== scopeKey) ||
        event.defaultPrevented ||
        !event.cancelable
      ) {
        return;
      }
      // V4 迁移只保留了 PreviewPane 的事件发送端，没有任何 composer
      // 消费端；claim 后由唯一 primary pane 接管，避免分屏时重复写入多个输入区。
      event.preventDefault();
      if (!event.defaultPrevented) return;
      const attachment: CodeCommentComposerAttachment = {
        ...event.detail,
        id: event.detail.id ?? createCodeCommentAttachmentId(),
      };
      const key = contextKey(attachment);
      const existingIndex = contextsRef.current.findIndex((context) => contextKey(context) === key);
      const next =
        existingIndex < 0
          ? [...contextsRef.current, attachment]
          : contextsRef.current.map((context, index) =>
              index === existingIndex ? attachment : context,
            );
      commitContexts(next);
      callbacksRef.current.requestFocus?.();
    };

    const handleRemove = (event: Event) => {
      if (!isCodeCommentRemoveFromChatEvent(event) || !isCodeCommentRemovePayload(event.detail)) {
        return;
      }
      removeContext(event.detail);
    };

    window.addEventListener(CODE_COMMENT_ADD_TO_CHAT_EVENT, handleAdd);
    window.addEventListener(CODE_COMMENT_REMOVE_FROM_CHAT_EVENT, handleRemove);
    return () => {
      window.removeEventListener(CODE_COMMENT_ADD_TO_CHAT_EVENT, handleAdd);
      window.removeEventListener(CODE_COMMENT_REMOVE_FROM_CHAT_EVENT, handleRemove);
    };
  }, [commitContexts, listenAddToChatEvents, removeContext, scopeKey]);

  // composer 编辑态的 edit scope 用完即弃：离开时清除内存副本。
  useEffect(
    () => () => {
      if (isComposerEditScopeId(scopeKey)) {
        updateComposerPromptContexts("code", scopeKey, () => []);
      }
    },
    [scopeKey],
  );

  return useMemo(
    () => ({
      contexts,
      hasContexts: contexts.length > 0,
      removeContext,
      clearContexts,
      getContexts,
    }),
    [clearContexts, contexts, getContexts, removeContext],
  );
}
