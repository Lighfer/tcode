import assert from "node:assert/strict";
import { register } from "node:module";
import test, { after } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import type { CommandAck } from "@tcode/shared/tcode-protocol-v4";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "getContext", {
  configurable: true,
  value: () => null,
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  MutationObserver: dom.window.MutationObserver,
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, nextLoad) {
  if (/\\.(png|svg|jpe?g|webp|gif)$/.test(url)) {
    return { format: "module", shortCircuit: true, source: 'export default "data:image/png;base64,";' };
  }
  if (url.endsWith(".css")) {
    return { format: "module", shortCircuit: true, source: "export {};" };
  }
  return nextLoad(url, context);
}`,
  )}`,
);

const { createRoot } = await import("react-dom/client");
const { useComposerEditMode } = await import("../src/composer-edit-mode/useComposerEditMode.js");
const { ComposerEditBar } = await import("../src/composer-edit-mode/ComposerEditBar.js");
const { composerEditSessionKey, getComposerEditSession, useComposerEditStore } =
  await import("../src/composer-edit-mode/index.js");
const { TCodeIntlProvider } = await import("../src/i18n/IntlProvider.js");
const { TooltipProvider } = await import("../src/components/ui/tooltip.js");
const { TID_V4_COMPOSER_EDIT_CANCEL, TID_V4_EDIT_REWIND_WORKSPACE, testId } =
  await import("@tcode/shared/test-ids");

const WORKSPACE_PATH = "/repo";
const WORKSPACE_KEY = WORKSPACE_PATH;
const SESSION_ID = "session-edit-submit";
const EDIT_SESSION_KEY = composerEditSessionKey(WORKSPACE_KEY, SESSION_ID);

after(async () => {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 3400));
  });
  dom.window.close();
});

type EditModeParams = Parameters<typeof useComposerEditMode>[0];
type EditMode = ReturnType<typeof useComposerEditMode>;
type EditDispatch = EditModeParams["dispatchCommand"];

let latestEditMode: EditMode | undefined;
let scopeSequence = 1;

function requireEditMode(): EditMode {
  assert.ok(latestEditMode, "编辑态 hook 应完成挂载");
  return latestEditMode;
}

function seedEditSession(kind: "userQuery" | "queueItem"): string {
  const scopeId = `${SESSION_ID}::composer-edit:${scopeSequence++}`;
  useComposerEditStore.getState().begin(EDIT_SESSION_KEY, {
    target:
      kind === "userQuery"
        ? { kind: "userQuery", rowId: 1, entityId: "entity-1" }
        : { kind: "queueItem", queueItemId: "queue-1" },
    scopeId,
    inputKind: "sendText",
    loadedText: "原消息",
    lockConfirmed: true,
    ...(kind === "userQuery" ? { workspaceRewind: { enabled: true, reason: "available" } } : {}),
  });
  return scopeId;
}

function makeEditModeParams(dispatchCommand: EditDispatch): EditModeParams {
  return {
    sessionId: SESSION_ID,
    workspacePath: WORKSPACE_PATH,
    workspaceKey: WORKSPACE_KEY,
    snapshot: null,
    snapshotRef: { current: null },
    composerDraftStateRef: { current: { hasContent: true, busy: false } },
    composerTextRef: { current: "原消息" },
    readCurrentDraftConfig: () => ({
      mode: "build",
      planEnabled: false,
      modelSelection: { providerId: "provider-1", modelId: "model-1" },
    }),
    dispatchCommand,
    intl: { formatMessage: ({ id }) => id },
  };
}

function EditModeProbe({ params }: { params: EditModeParams }) {
  latestEditMode = useComposerEditMode(params);
  return null;
}

function acceptedAck(commandId: string): CommandAck {
  return {
    commandId,
    status: "accepted",
    revisionAtDecision: 1,
  };
}

test("编辑提交从入口同步占用会话，等待与成功结算期间取消与回退均不提前退出", async () => {
  const scopeId = seedEditSession("queueItem");
  const releases: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const dispatchCommand: EditDispatch = async (type, payload) => {
    releases.push({ type, payload });
    return acceptedAck(`ack-${type}`);
  };
  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  let resolveSubmission!: (value: "sent" | "blocked" | "confirmationRequired") => void;
  let pendingSubmission!: Promise<"sent" | "blocked" | "confirmationRequired">;
  let submitCalls = 0;

  try {
    await act(async () => {
      root.render(
        createElement(EditModeProbe, {
          params: makeEditModeParams(dispatchCommand),
        }),
      );
    });
    const initialMode = requireEditMode();
    assert.ok(initialMode.editSession, "应存在待提交的编辑会话");
    assert.equal(initialMode.submitting, false);

    await act(async () => {
      pendingSubmission = initialMode.runSubmission(scopeId, () => {
        submitCalls += 1;
        return new Promise((resolve) => {
          resolveSubmission = resolve;
        });
      });
      assert.equal(
        getComposerEditSession(EDIT_SESSION_KEY)?.submitting,
        true,
        "runSubmission 必须在回调进入 await 前同步占用编辑会话",
      );
      assert.equal(initialMode.guardBusy(), true, "同一所有者应立即视当前会话为忙碌");
      initialMode.cancelEdit();
      assert.equal(
        getComposerEditSession(EDIT_SESSION_KEY)?.scopeId,
        scopeId,
        "等待提交时取消不得结束当前编辑 scope",
      );
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });

    assert.equal(submitCalls, 1);
    assert.equal(requireEditMode().submitting, true);
    assert.equal(releases.length, 0, "等待提交时取消不得释放排队消息编辑锁");

    let duplicateCalls = 0;
    const duplicateResult = await requireEditMode().runSubmission(scopeId, async () => {
      duplicateCalls += 1;
      return "sent";
    });
    assert.equal(duplicateResult, "blocked");
    assert.equal(duplicateCalls, 0, "已有提交在途时不得并发进入第二次提交");

    await act(async () => {
      resolveSubmission("sent");
      await pendingSubmission;
    });
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY)?.submitting, true);
    assert.equal(requireEditMode().submitting, true, "发送成功后应继续保持占用到附件结算回调");
    await act(async () => {
      requireEditMode().cancelEdit();
      assert.equal(
        getComposerEditSession(EDIT_SESSION_KEY)?.scopeId,
        scopeId,
        "附件 adopt/清理完成前不得通过取消释放编辑 scope",
      );
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(releases.length, 0);

    act(() => {
      requireEditMode().finishEdit();
    });
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY), undefined);
    assert.equal(requireEditMode().submitting, false);
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    useComposerEditStore.setState({ sessions: {} });
  }
});

test("编辑提交失败、拒绝或待确认后恢复可重试，空闲取消仍释放锁并退出", async () => {
  const scopeId = seedEditSession("queueItem");
  const releases: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const dispatchCommand: EditDispatch = async (type, payload) => {
    releases.push({ type, payload });
    return acceptedAck(`ack-${type}`);
  };
  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  let rejectSubmission!: (error: Error) => void;
  let pendingSubmission!: Promise<"sent" | "blocked" | "confirmationRequired">;

  try {
    await act(async () => {
      root.render(
        createElement(EditModeProbe, {
          params: makeEditModeParams(dispatchCommand),
        }),
      );
    });
    const initialMode = requireEditMode();
    assert.ok(initialMode.editSession);

    act(() => {
      pendingSubmission = initialMode.runSubmission(
        scopeId,
        () =>
          new Promise((_resolve, reject) => {
            rejectSubmission = reject;
          }),
      );
    });
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY)?.submitting, true);
    await act(async () => {
      rejectSubmission(new Error("dispatch transport failed"));
      await assert.rejects(pendingSubmission, /dispatch transport failed/u);
    });
    assert.equal(
      getComposerEditSession(EDIT_SESSION_KEY)?.submitting,
      false,
      "提交异常后必须清除同步占用",
    );
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY)?.scopeId, scopeId);
    assert.equal(requireEditMode().submitting, false);
    assert.equal(requireEditMode().guardBusy(), false, "失败后取消与回退应恢复可用");

    await act(async () => {
      const blocked = await requireEditMode().runSubmission(scopeId, async () => "blocked");
      assert.equal(blocked, "blocked");
    });
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY)?.submitting, false);

    await act(async () => {
      const confirmation = await requireEditMode().runSubmission(
        scopeId,
        async () => "confirmationRequired",
      );
      assert.equal(confirmation, "confirmationRequired");
    });
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY)?.submitting, false);

    let retryCalls = 0;
    let retryResult!: "sent" | "blocked" | "confirmationRequired";
    await act(async () => {
      retryResult = await requireEditMode().runSubmission(scopeId, async () => {
        retryCalls += 1;
        return "sent";
      });
    });
    assert.equal(retryResult, "sent");
    assert.equal(retryCalls, 1, "失败后必须允许再次提交");
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY)?.submitting, true);

    await act(async () => {
      requireEditMode().cancelEdit();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(
      getComposerEditSession(EDIT_SESSION_KEY)?.scopeId,
      scopeId,
      "重试成功后仍需等待结算才可释放",
    );
    act(() => {
      requireEditMode().finishEdit();
    });
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY), undefined);

    await act(async () => {
      seedEditSession("queueItem");
      requireEditMode().cancelEdit();
      await Promise.resolve();
    });
    assert.equal(getComposerEditSession(EDIT_SESSION_KEY), undefined, "空闲取消应结束编辑态");
    assert.deepEqual(releases, [
      {
        type: "releaseQueueItemEdit",
        payload: { queueItemId: "queue-1" },
      },
    ]);
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    useComposerEditStore.setState({ sessions: {} });
  }
});

test("ComposerEditBar 空闲真实点击保留取消与回退，提交等待时点击不触发回调", async () => {
  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  let cancelCalls = 0;
  let rewindCalls = 0;

  const renderBar = async (submitting: boolean) => {
    await act(async () => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(
            TCodeIntlProvider,
            { initialLocale: "zh-CN" },
            createElement(ComposerEditBar, {
              target: { kind: "userQuery", rowId: 1, entityId: "entity-1" },
              invalidReason: null,
              workspaceRewind: { enabled: true, reason: "available" },
              submitting,
              onRewindWorkspace: () => {
                rewindCalls += 1;
              },
              onCancel: () => {
                cancelCalls += 1;
              },
            }),
          ),
        ),
      );
    });
  };

  const click = async (button: HTMLButtonElement) => {
    await act(async () => {
      button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
  };

  try {
    await renderBar(false);
    const idleCancel = container.querySelector<HTMLButtonElement>(
      `[data-testid="${TID_V4_COMPOSER_EDIT_CANCEL}"]`,
    );
    const idleRewind = container.querySelector<HTMLButtonElement>(
      `[data-testid="${testId(TID_V4_EDIT_REWIND_WORKSPACE, "1")}"]`,
    );
    assert.ok(idleCancel);
    assert.ok(idleRewind);
    assert.equal(idleCancel.disabled, false);
    assert.equal(idleRewind.disabled, false);
    await click(idleCancel);
    await click(idleRewind);
    assert.equal(cancelCalls, 1, "空闲取消必须保留正常行为");
    assert.equal(rewindCalls, 1, "空闲回退必须保留正常行为");

    await renderBar(true);
    const busyCancel = container.querySelector<HTMLButtonElement>(
      `[data-testid="${TID_V4_COMPOSER_EDIT_CANCEL}"]`,
    );
    const busyRewind = container.querySelector<HTMLButtonElement>(
      `[data-testid="${testId(TID_V4_EDIT_REWIND_WORKSPACE, "1")}"]`,
    );
    assert.ok(busyCancel);
    assert.ok(busyRewind);
    assert.equal(busyCancel.disabled, true);
    assert.equal(busyRewind.disabled, true);

    busyCancel.removeAttribute("disabled");
    busyRewind.removeAttribute("disabled");
    await click(busyCancel);
    await click(busyRewind);
    assert.equal(cancelCalls, 1, "提交等待时回调必须再次拦截取消");
    assert.equal(rewindCalls, 1, "提交等待时回调必须再次拦截回退");
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});
