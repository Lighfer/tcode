import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import type {
  DesignRuntimeCommand,
  DesignSelectedElement,
  PageElementRect,
} from "@tcode/design-runtime";
import { toast } from "@/components/ui/toast.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import {
  createWebElementContextId,
  dispatchWebElementContextAddToChat,
  dispatchWebElementContextRemoveFromChat,
  subscribeWebElementContextsRemoved,
} from "@/lib/webElementContext.js";
import { logger } from "@/logger.js";

export interface DesignChipTarget {
  workspacePath: string;
  workspaceIdentity?: string;
}

const selectorOf = (selection: DesignSelectedElement) => selection.element.selector ?? "";
const PAGE_COMMAND_DEADLINE_MS = 3_000;
const CAPTURE_DEADLINE_MS = 20_000;

function withDeadline<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/** 维护设计点选元素到 Composer 内联元素引用（及串行截图补充）的对账队列。 */
export function useBrowserDesignChipReconciler({
  captureElement,
  chipTarget,
  latestSelectionsRef,
  runLatest,
}: {
  captureElement?: (rect: PageElementRect) => Promise<ArrayBuffer | null>;
  chipTarget: DesignChipTarget | null;
  latestSelectionsRef: MutableRefObject<readonly DesignSelectedElement[]>;
  runLatest: (command: DesignRuntimeCommand) => Promise<unknown>;
}) {
  const { intl } = useTCodeIntl();
  const chipsRef = useRef(new Map<string, string>());
  const noTargetNotifiedRef = useRef(false);
  const chipQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const chipGenerationRef = useRef(0);

  const enqueueChips = useCallback((task: (alive: () => boolean) => Promise<void>) => {
    const generation = chipGenerationRef.current;
    chipQueueRef.current = chipQueueRef.current
      .then(() => task(() => chipGenerationRef.current === generation))
      .catch((error: unknown) => {
        logger.warn("[BrowserDesign] 元素引用对账失败", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }, []);

  const resetChipQueue = useCallback(() => {
    chipGenerationRef.current += 1;
    chipQueueRef.current = Promise.resolve();
  }, []);

  const captureSelection = useCallback(
    async (selector: string): Promise<ArrayBuffer | null> => {
      if (!captureElement || !selector) return null;
      try {
        const rect = (await runLatest({
          type: "locate-for-capture",
          selector,
        })) as PageElementRect | null;
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        return await captureElement(rect);
      } catch (error) {
        logger.warn("[BrowserDesign] 元素截图失败，只附加文字", {
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      } finally {
        await runLatest({ type: "end-capture" });
      }
    },
    [captureElement, runLatest],
  );

  const reconcileChips = useCallback(() => {
    const notifyNoTarget = () => {
      if (noTargetNotifiedRef.current) return;
      noTargetNotifiedRef.current = true;
      toast(intl.formatMessage({ id: "browser.design.contextUnavailable" }), {
        variant: "warning",
        position: "bottom-center",
        dedupeKey: "browser-design-context-unavailable",
      });
    };
    if (!chipTarget) {
      if (latestSelectionsRef.current.length > 0) notifyNoTarget();
      return;
    }
    const wanted = new Set(latestSelectionsRef.current.map(selectorOf));
    for (const [selector, id] of chipsRef.current) {
      if (wanted.has(selector)) continue;
      dispatchWebElementContextRemoveFromChat({ id, ...chipTarget });
      chipsRef.current.delete(selector);
    }
    let accepted = false;
    let rejected = false;
    for (const selection of latestSelectionsRef.current) {
      const selector = selectorOf(selection);
      if (!selector || chipsRef.current.has(selector)) continue;
      const id = createWebElementContextId();
      const payload = { ...selection.element, id, ...chipTarget, inline: true };
      if (!dispatchWebElementContextAddToChat(payload)) {
        rejected = true;
        notifyNoTarget();
        continue;
      }
      accepted = true;
      chipsRef.current.set(selector, id);
      enqueueChips(async (alive) => {
        const readToken = () =>
          withDeadline(runLatest({ type: "read-document-token" }), PAGE_COMMAND_DEADLINE_MS, null);
        const token = await readToken();
        if (!alive() || chipsRef.current.get(selector) !== id) return;
        const screenshot = await withDeadline(
          captureSelection(selector),
          CAPTURE_DEADLINE_MS,
          null,
        );
        if (!alive() || !screenshot || chipsRef.current.get(selector) !== id) return;
        if (typeof token !== "string" || (await readToken()) !== token) return;
        if (!alive() || chipsRef.current.get(selector) !== id) return;
        dispatchWebElementContextAddToChat(
          { ...payload, screenshot: { data: screenshot, mimeType: "image/png" } },
          { updateOnly: true },
        );
      });
    }
    if (accepted && !rejected) noTargetNotifiedRef.current = false;
  }, [captureSelection, chipTarget, enqueueChips, intl, latestSelectionsRef, runLatest]);

  const detachChips = useCallback(() => {
    chipsRef.current.clear();
    noTargetNotifiedRef.current = false;
  }, []);

  useEffect(() => {
    if (!chipTarget) return;
    return subscribeWebElementContextsRemoved(chipTarget, (ids, reason) => {
      const removed = new Set<string>();
      for (const [selector, id] of chipsRef.current) {
        if (ids.includes(id)) removed.add(selector);
      }
      if (removed.size === 0) return;
      for (const selector of removed) chipsRef.current.delete(selector);
      if (reason !== "user") return;
      const selectors = latestSelectionsRef.current
        .map(selectorOf)
        .filter((selector) => !removed.has(selector));
      void runLatest({ type: "set-selection", selectors });
    });
  }, [chipTarget, latestSelectionsRef, runLatest]);

  return { detachChips, reconcileChips, resetChipQueue };
}
