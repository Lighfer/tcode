import { useCallback, useEffect, useMemo } from "react";
import { buildComposerScopeKey } from "@/lib/composerScope.js";
import {
  readComposerPromptContexts,
  updateComposerPromptContexts,
  useComposerPromptContextStore,
} from "@/store/composerPromptContextStore.js";
import {
  WEB_ELEMENT_CONTEXT_ADD_TO_CHAT_EVENT,
  WEB_ELEMENT_CONTEXT_REMOVE_FROM_CHAT_EVENT,
  createWebElementContextId,
  getWebElementContextWorkspaceKey,
  isWebElementContextAddToChatEvent,
  isWebElementContextPayload,
  isWebElementContextRemoveFromChatEvent,
  type WebElementContextComposerAttachment,
} from "@/lib/webElementContext.js";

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
      const attachment = toComposerAttachment(event.detail);
      if (!attachment) {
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
      setContexts((items) => {
        const existingIndex = items.findIndex((item) => item.id === attachment.id);
        if (existingIndex < 0) {
          return [...items, attachment];
        }
        return items.map((item) => (item.id === attachment.id ? attachment : item));
      });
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

  return useMemo(
    () => ({
      contexts,
      hasContexts: contexts.length > 0,
      removeContext,
      clearContexts,
    }),
    [clearContexts, contexts, removeContext],
  );
}
