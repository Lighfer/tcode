import { useCallback, useEffect, useMemo } from "react";
import { buildComposerScopeKey } from "@/lib/composerScope.js";
import {
  readComposerPromptContexts,
  updateComposerPromptContexts,
  useComposerPromptContextStore,
} from "@/store/composerPromptContextStore.js";
import {
  PPTX_ELEMENT_REFERENCE_ADD_TO_CHAT_EVENT,
  addPptxElementReference,
  getPptxElementReferenceWorkspaceKey,
  isPptxElementReferenceInWorkspaceScope,
  isPptxElementReferenceAddToChatEvent,
  type PptxElementReference,
} from "@/lib/pptxElementReference.js";

export function usePptxElementReferences(options: {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  listenAddToChatEvents?: boolean;
  scopeId?: string | null;
}) {
  const {
    workspacePath,
    workspaceIdentity,
    remoteSessionId,
    listenAddToChatEvents = true,
    scopeId = null,
  } = options;
  const scopeKey = buildComposerScopeKey(workspacePath, workspaceIdentity, scopeId ?? "__draft__");
  const references = useComposerPromptContextStore(() =>
    readComposerPromptContexts("pptx", scopeKey),
  );
  const setReferences = useCallback(
    (
      update:
        | readonly PptxElementReference[]
        | ((items: readonly PptxElementReference[]) => readonly PptxElementReference[]),
    ) => {
      updateComposerPromptContexts("pptx", scopeKey, (items) =>
        typeof update === "function" ? update(items) : update,
      );
    },
    [scopeKey],
  );
  const workspaceKey = getPptxElementReferenceWorkspaceKey(workspacePath, workspaceIdentity);

  const removeReference = useCallback(
    (id: string) => {
      setReferences((items) => items.filter((item) => item.id !== id));
    },
    [setReferences],
  );
  const clearReferences = useCallback(() => setReferences([]), [setReferences]);

  useEffect(() => {
    if (!listenAddToChatEvents || typeof window === "undefined") {
      return;
    }
    const handleAdd = (event: Event) => {
      if (!isPptxElementReferenceAddToChatEvent(event)) {
        return;
      }
      const reference = event.detail;
      if (reference.draftScopeKey !== undefined && reference.draftScopeKey !== scopeKey) return;
      if (
        !isPptxElementReferenceInWorkspaceScope(reference, {
          workspacePath,
          workspaceIdentity,
          remoteSessionId,
        })
      ) {
        return;
      }
      event.preventDefault();
      setReferences((items) => addPptxElementReference(items, reference));
    };
    window.addEventListener(PPTX_ELEMENT_REFERENCE_ADD_TO_CHAT_EVENT, handleAdd);
    return () => window.removeEventListener(PPTX_ELEMENT_REFERENCE_ADD_TO_CHAT_EVENT, handleAdd);
  }, [
    listenAddToChatEvents,
    remoteSessionId,
    scopeKey,
    setReferences,
    workspaceIdentity,
    workspaceKey,
    workspacePath,
  ]);

  return useMemo(
    () => ({
      references,
      hasReferences: references.length > 0,
      removeReference,
      clearReferences,
    }),
    [clearReferences, references, removeReference],
  );
}
