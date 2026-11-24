import { useCallback, useEffect, useMemo, useRef } from "react";
import { buildComposerScopeKey } from "@/lib/composerScope.js";
import {
  readComposerPromptContexts,
  updateComposerPromptContexts,
  useComposerPromptContextStore,
} from "@/store/composerPromptContextStore.js";
import {
  WEB_ELEMENT_CONTEXT_ADD_TO_CHAT_EVENT,
  WEB_ELEMENT_CONTEXT_REMOVE_FROM_CHAT_EVENT,
  WEB_ELEMENT_CONTEXT_UPDATE_ONLY,
  dispatchWebElementContextsRemoved,
  createWebElementContextId,
  getWebElementContextWorkspaceKey,
  isWebElementContextAddToChatEvent,
  isWebElementContextPayload,
  isWebElementContextRemoveFromChatEvent,
  withOrdinalWebElements,
  type WebElementContextComposerAttachment,
} from "@/lib/webElementContext.js";
import { isComposerEditScopeId } from "@/composer-edit-mode/contract.js";

/** 进入编辑态前为 edit scope 预置待编辑消息的网页元素上下文。 */
export function seedWebElementContextsForScope(
  workspacePath: string,
  workspaceIdentity: string | undefined,
  scopeId: string,
  contexts: readonly WebElementContextComposerAttachment[],
) {
  const scopeKey = buildComposerScopeKey(workspacePath, workspaceIdentity, scopeId);
  updateComposerPromptContexts("web", scopeKey, () => [...contexts]);
}

interface WebElementContextRemovePayload {
  id: string;
  workspacePath: string;
  workspaceIdentity?: string;
}

interface UseWebElementContextsOptions {
  workspacePath: string;
  workspaceIdentity?: string;
  listenAddToChatEvents?: boolean;
  scopeId?: string | null;
}

interface UseWebElementContextsResult {
  contexts: readonly WebElementContextComposerAttachment[];
  hasContexts: boolean;
  removeContext: (id: string) => void;
  clearContexts: () => void;
  /** 用户在输入框里删掉（会通知浏览器取消选中） */
  removeContextByUser: (id: string) => void;
  clearContextsByUser: () => void;
  /** 随消息发出后清掉（通知浏览器忘掉这些引用） */
  removeSentContexts: (ids: string[]) => void;
}

function isRemovePayload(payload: unknown): payload is WebElementContextRemovePayload {
  const candidate = payload as WebElementContextRemovePayload;
  return (
    typeof payload === "object" &&
    payload !== null &&
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.workspacePath === "string" &&
    candidate.workspacePath.length > 0 &&
    (candidate.workspaceIdentity === undefined || typeof candidate.workspaceIdentity === "string")
  );
}

function toComposerAttachment(
  payload: Parameters<typeof isWebElementContextPayload>[0],
): WebElementContextComposerAttachment | null {
  if (!isWebElementContextPayload(payload)) {
    return null;
  }
  return {
    ...payload,
    id: payload.id ?? createWebElementContextId(),
  };
}

export function useWebElementContexts({
  workspacePath,
  workspaceIdentity,
  listenAddToChatEvents = true,
  scopeId = null,
}: UseWebElementContextsOptions): UseWebElementContextsResult {
  const scopeKey = buildComposerScopeKey(workspacePath, workspaceIdentity, scopeId ?? "__draft__");
  const contexts = useComposerPromptContextStore(() => readComposerPromptContexts("web", scopeKey));
  const contextsRef = useRef(contexts);
  contextsRef.current = contexts;
  const setContexts = useCallback(
    (
      update:
        | readonly WebElementContextComposerAttachment[]
        | ((
            items: readonly WebElementContextComposerAttachment[],
          ) => readonly WebElementContextComposerAttachment[]),
    ) => {
      updateComposerPromptContexts("web", scopeKey, (items) =>
        typeof update === "function" ? update(items) : update,
      );
    },
    [scopeKey],
  );
  const workspaceKey = getWebElementContextWorkspaceKey(workspacePath, workspaceIdentity);

  useEffect(
    () => () => {
      if (isComposerEditScopeId(scopeKey)) {
        updateComposerPromptContexts("web", scopeKey, () => []);
      }
    },
    [scopeKey],
  );

  const removeContext = useCallback(
    (id: string) => {
      setContexts((items) => items.filter((item) => item.id !== id));
    },
    [setContexts],
  );

  const clearContexts = useCallback(() => {
    setContexts([]);
  }, [setContexts]);

  useEffect(() => {
    if (!listenAddToChatEvents || typeof window === "undefined") {
      return;
    }

    const handleAdd = (event: Event) => {
      if (!isWebElementContextAddToChatEvent(event)) {
        return;
      }
      const updateOnly =
        (event.detail as unknown as Record<string, unknown>)[WEB_ELEMENT_CONTEXT_UPDATE_ONLY] ===
        true;
      const { [WEB_ELEMENT_CONTEXT_UPDATE_ONLY]: _marker, ...detail } =
        event.detail as unknown as Record<string, unknown>;
      const attachment = toComposerAttachment(detail as unknown as typeof event.detail);
      if (!attachment) {
        return;
      }
      if (updateOnly && !contextsRef.current.some((item) => item.id === attachment.id)) {
        return;
      }
      const eventWorkspaceKey = getWebElementContextWorkspaceKey(
        attachment.workspacePath,
        attachment.workspaceIdentity,
      );
      if (
        eventWorkspaceKey !== workspaceKey ||
        (attachment.draftScopeKey !== undefined && attachment.draftScopeKey !== scopeKey)
      ) {
        return;
      }
      event.preventDefault();
      setContexts((items) => withOrdinalWebElements(items, attachment));
    };

    const handleRemove = (event: Event) => {
      if (!isWebElementContextRemoveFromChatEvent(event)) {
        return;
      }
      if (!isRemovePayload(event.detail)) {
        return;
      }
      const eventWorkspaceKey = getWebElementContextWorkspaceKey(
        event.detail.workspacePath,
        event.detail.workspaceIdentity,
      );
      if (eventWorkspaceKey !== workspaceKey) {
        return;
      }
      event.preventDefault();
      removeContext(event.detail.id);
    };

    window.addEventListener(WEB_ELEMENT_CONTEXT_ADD_TO_CHAT_EVENT, handleAdd);
    window.addEventListener(WEB_ELEMENT_CONTEXT_REMOVE_FROM_CHAT_EVENT, handleRemove);
    return () => {
      window.removeEventListener(WEB_ELEMENT_CONTEXT_ADD_TO_CHAT_EVENT, handleAdd);
      window.removeEventListener(WEB_ELEMENT_CONTEXT_REMOVE_FROM_CHAT_EVENT, handleRemove);
    };
  }, [listenAddToChatEvents, removeContext, scopeKey, setContexts, workspaceKey]);

  // 用户在输入框里删掉引用 / 随消息发出：告诉浏览器（设计工具据此取消选中或忘掉引用）。
  const broadcastRemoved = useCallback(
    (ids: string[], reason: "user" | "sent") =>
      dispatchWebElementContextsRemoved({
        ids,
        reason,
        workspacePath,
        ...(workspaceIdentity ? { workspaceIdentity } : {}),
      }),
    [workspaceIdentity, workspacePath],
  );
  const removeContextByUser = useCallback(
    (id: string) => {
      removeContext(id);
      broadcastRemoved([id], "user");
    },
    [broadcastRemoved, removeContext],
  );
  const clearContextsByUser = useCallback(() => {
    broadcastRemoved(
      contextsRef.current.map((item) => item.id),
      "user",
    );
    clearContexts();
  }, [broadcastRemoved, clearContexts]);
  const removeSentContexts = useCallback(
    (ids: string[]) => {
      for (const id of ids) removeContext(id);
      broadcastRemoved(ids, "sent");
    },
    [broadcastRemoved, removeContext],
  );

  return useMemo(
    () => ({
      contexts,
      hasContexts: contexts.length > 0,
      removeContext,
      clearContexts,
      removeContextByUser,
      clearContextsByUser,
      removeSentContexts,
    }),
    [
      clearContexts,
      clearContextsByUser,
      contexts,
      removeContext,
      removeContextByUser,
      removeSentContexts,
    ],
  );
}
