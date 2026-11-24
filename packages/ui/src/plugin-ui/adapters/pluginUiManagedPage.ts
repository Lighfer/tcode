import { createPluginUiPageToolFeed } from "./pluginUiPageToolFeed.js";
import {
  buildInitialPluginUiPageView,
  clampPluginUiCardHeight,
} from "../domain/pluginUiPageView.js";
import { createPluginUiPageExecution } from "./pluginUiPageExecution.js";
import { readPluginUiHostCapabilities } from "./readPluginUiHostCapabilities.js";
import { pluginUiStateKey } from "./pluginUiStateKey.js";
import { retainPluginUiSession } from "./pluginUiPaneSession.js";
import { clearPluginUiModelContexts } from "./pluginUiModelContextEvents.js";
import { logger } from "@/logger.js";
import { createPluginUiMessagePortTransport } from "@/plugin-ui/adapters/messagePortTransport.js";
import { createPluginUiDownloadInteraction } from "@/plugin-ui/adapters/pluginUiDownloads.js";
import { readPluginUiHostContext, pluginUiHostContextInputs } from "./readPluginUiHostContext.js";
import {
  createPluginUiHostController,
  type PluginUiHostController,
  type PluginUiHostPhase,
} from "@/plugin-ui/app/pluginUiHostController.js";
import { createPluginUiResourceNotificationRegistrar } from "@/plugin-ui/app/pluginUiResourceNotificationBus.js";
import {
  clearPluginUiWidgetState,
  getPluginUiWidgetState,
  setPluginUiWidgetState,
} from "@/plugin-ui/app/pluginUiWidgetStateStore.js";
import type { McpUiAppCapabilities } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { PluginSandboxHandle } from "@tcode/shared/mcp-apps";
import { buildPluginSandboxScopeId } from "@tcode/shared/mcp-apps";
import { clearPluginUiSurfaceFeed } from "../app/pluginUiSurfaceFeedStore.js";
import { acquirePluginUiRuntimeLease } from "./acquirePluginUiRuntimeLease.js";
import type { IServiceAccessor } from "@tcode/services";
import type { IPlatformService } from "@tcode/shared";
import { buildPluginUiSessionKey } from "../contract.js";
import type { Page, UsePluginUiHostInput, UsePluginUiHostResult } from "./pluginUiHostTypes.js";
import { createPluginUiPagePlane } from "./pluginUiPagePlane.js";
import { pluginUiPages } from "./pluginUiPageRegistry.js";
import { MCP_APPS_HOST_VISIBILITY_CONTEXT_KEY } from "@tcode/shared/mcp-apps";
/** 窗口页面的controller、订阅与租约唯一owner；视图只绑定锚点，异步释放完成后才能重建。 */
export function createPage(
  key: string,
  input: UsePluginUiHostInput,
  platform: IPlatformService,
  services: IServiceAccessor,
): Page {
  const bridge = services.pluginUiBridgeService!;
  const sandboxPlatform = platform.pluginSandbox!;
  const latest = { current: input };
  const listeners = new Set<() => void>();
  let controller: PluginUiHostController | null = null;
  let releaseLease: (() => void) | undefined;
  let releaseDraft: (() => void) | undefined;
  let disposed = false;
  let starting = false;
  let incarnation = 0;
  let releasing: Promise<unknown> = Promise.resolve();
  let contextInputs = "";
  let recycling: Promise<boolean> | undefined;
  let lastContext = "";
  let appIdentity: string | undefined;
  let surfaceStateKey: string | undefined;
  let snapshot: UsePluginUiHostResult = buildInitialPluginUiPageView(key, () => {
    clearPluginUiWidgetState(key);
    void page.suspend(true).then(ensure);
  });
  const patch = (value: Partial<UsePluginUiHostResult>) => {
    snapshot = { ...snapshot, ...value };
    for (const listener of listeners) listener();
  };
  const setPhase = (phase: PluginUiHostPhase) => {
    patch({ phase });
    execution.sync();
  };
  const setHandle = (handle: PluginSandboxHandle) => {
    if (appIdentity && appIdentity !== handle.instance.appIdentity) clearPluginUiWidgetState(key);
    appIdentity = handle.instance.appIdentity;
    const fresh =
      snapshot.handle?.sandboxId !== handle.sandboxId || snapshot.handle?.initId !== handle.initId;
    patch({ handle });
    if (fresh) pluginUiPages.prepared(page, handle.resourceMeta?.backgroundRetention === true);
    plane.mount(handle);
    execution.sync();
  };
  const setHeight = (height: number) => patch({ height });
  const setAppCapabilities = (appCapabilities: McpUiAppCapabilities | undefined) => {
    execution.capabilities(appCapabilities);
    patch({ appCapabilities });
  };
  const plane = createPluginUiPagePlane({
    onVisibility(visible) {
      if (page.visible !== visible) pluginUiPages.visibility(page, visible);
      controller?.updateHostContext({ [MCP_APPS_HOST_VISIBILITY_CONTEXT_KEY]: { visible } });
      if (visible) ensure();
      execution.sync();
    },
    onCrash() {
      void page.suspend(true);
      patch({ phase: "error", error: "MCP App page stopped" });
    },
  });
  const execution = createPluginUiPageExecution({
    plane,
    platform: sandboxPlatform,
    read: () => ({
      controller: controller !== null,
      snapshot,
      visible: page.visible,
      preferredDisplayMode: latest.current.presentation.preferredDisplayMode,
    }),
    ensure: () => void ensure(),
  });
  const updateToolFeed = createPluginUiPageToolFeed({
    latest,
    controller: () => controller,
    disposed: () => disposed,
    activity: () => {
      pluginUiPages.activity(page);
      void ensure();
    },
  });
  async function ensure() {
    if (disposed || controller || starting || snapshot.phase === "error") return;
    starting = true;
    const epoch = ++incarnation;
    try {
      await releasing;
      surfaceStateKey = await pluginUiStateKey(key);
      if (disposed || epoch !== incarnation) return;
      await pluginUiPages.reserve(page);
    } catch (error) {
      starting = false;
      patch({ phase: "error", error: String(error) });
      return;
    }
    if (disposed || epoch !== incarnation) {
      pluginUiPages.released(page);
      return;
    }
    starting = false;
    try {
      retainDraft();
      releaseLease = acquirePluginUiRuntimeLease({
        scope: latest.current.scope,
        services,
        mediaUrl: platform.createLocalMediaPreviewUrl,
        onStopped: () => {
          releaseDraft?.();
          releaseDraft = undefined;
          void page.suspend(true);
          patch({ phase: "error", error: "MCP App runtime is no longer available" });
        },
      });
      patch({ phase: "preparing", error: null, handle: null });
      createController();
    } catch (error) {
      void page.suspend(true);
      patch({ phase: "error", error: String(error) });
    }
  }
  function createController() {
    const initialHostContext = readPluginUiHostContext(latest.current, page.visible);
    const scope = latest.current.scope;
    const presentation = latest.current.presentation;
    // 平台交互（downloadFile）与调用方注入的会话交互合成一份；能力声明按合成后的回调是否存在。
    const platformInteractions = createPluginUiDownloadInteraction({
      platform,
      bridge,
      scope,
      presentation,
      getInstance: () => {
        if (!snapshot.handle) throw new Error("MCP App is not prepared");
        return snapshot.handle.instance;
      },
    });
    const nextController = createPluginUiHostController({
      bridge,
      sampling: services?.pluginUiSamplingService,
      ...(services?.pluginUiAppToolsService ? { appTools: services.pluginUiAppToolsService } : {}),
      createTransport: createPluginUiMessagePortTransport,
      platform: sandboxPlatform,
      scope,
      presentation,
      // 按代际登记到路由表；该会话的投影 store 收到 pluginUi.* 增量后按 (scopeId, generation) 投递。
      resourceNotifications: createPluginUiResourceNotificationRegistrar(
        scope,
        presentation.serverName,
      ),
      initialHostContext,
      getPreferredDisplayMode: () => latest.current.presentation.preferredDisplayMode,
      hostVersion: latest.current.hostVersion,
      getToolFeed: () => ({
        ...(latest.current.toolInput ? { toolInput: { arguments: latest.current.toolInput } } : {}),
        ...(latest.current.toolResult ? { toolResult: latest.current.toolResult } : {}),
        ...(latest.current.toolCancelled ? { toolCancelled: true } : {}),
      }),
      // widgetState 初值直接读宿主内存 store（唯一 owner），不经 props 再缓存一份；
      // 端口投递时才读，离屏回收后重建也拿到页面最近一次主动保存的值。
      getWidgetState: () => getPluginUiWidgetState(key),
      getHostCapabilities: () =>
        readPluginUiHostCapabilities(
          latest.current,
          services,
          scope,
          Boolean(platformInteractions?.onDownloadFile),
          surfaceStateKey,
        ),
      ...platformInteractions,
      // 经 latest ref 转调，回调 identity 变化不触发 controller 重建；缺省回 -32601（端口层翻译成 ProtocolError）。
      onSendFollowUpMessage: (payload, context) =>
        latest.current.interactions?.onSendFollowUpMessage
          ? latest.current.interactions.onSendFollowUpMessage(payload, context)
          : Promise.reject(Object.assign(new Error("Not supported"), { code: -32601 })),
      onUpdateModelContext: (payload) =>
        latest.current.interactions?.onUpdateModelContext
          ? latest.current.interactions.onUpdateModelContext(payload)
          : Promise.reject(Object.assign(new Error("Not supported"), { code: -32601 })),
      onUpdateWidgetState: async (widgetState) => {
        setPluginUiWidgetState(key, widgetState);
      },
      onPhase: (next, detail) => {
        if (controller !== nextController) return;
        // 生命周期事件每个沙箱只有几条，走 lifecycle 才能进主日志（排查用户现场用）。
        logger.lifecycle.info("[plugin-ui] lifecycle", {
          phase: next,
          sessionId: latest.current.scope.sessionId,
          pluginId: latest.current.presentation.pluginId,
          scopeId: buildPluginSandboxScopeId(latest.current.scope.scope),
          ...(detail?.error ? { error: detail.error } : {}),
        });
        if (next === "error") {
          void page.suspend(true);
          patch({ phase: "error", error: detail?.error ?? "MCP App failed" });
          return;
        }
        setPhase(next);
        if (detail?.handle) {
          setHandle(detail.handle);
          const hint = detail.handle.resourceMeta?.heightHint;
          if (hint !== undefined) setHeight(clampPluginUiCardHeight(hint, detail.handle));
          const permissions = detail.handle.resourceMeta?.permissions;
          if (permissions?.length) {
            nextController.updateHostContext({
              permissions: Object.fromEntries(permissions.map((item) => [item, {}])),
            });
          }
        }
        if (detail?.error) patch({ error: detail.error });
      },
      onInstanceClosed: () => {
        releaseDraft?.();
        releaseDraft = undefined;
        void page.suspend(true);
        clearPluginUiWidgetState(key);
        patch({ phase: "error", error: "MCP App connection is no longer available" });
      },
      onActivity: () => {
        if (controller === nextController) pluginUiPages.activity(page);
      },
      onBusyChange: () => {
        if (controller === nextController) pluginUiPages.settled(page);
      },
      onAppCapabilities: setAppCapabilities,
      onHeight: (next) => setHeight(clampPluginUiCardHeight(next, snapshot.handle)),
      onDisplayModeRequest: (mode) => latest.current.onDisplayModeRequest?.(mode) ?? mode,
      onOpenExternal: (url) => latest.current.onOpenExternal?.(url),
      log: (message, detail) => logger.warn(message, detail),
    });

    controller = nextController;
    controller.start();
  }
  const task = buildPluginUiSessionKey(input.scope);
  const workspaceEvents = services.tcodeTaskService.onDynamicWorkspaceEvent({
    workspacePath: input.scope.workspacePath,
    workspaceIdentity: input.scope.workspaceIdentity,
  })((event) => {
    if (
      event.type === "workspace_task_list_changed" &&
      event.reason === "task_deleted" &&
      event.taskId === input.scope.sessionId
    )
      pluginUiPages.removeTask(task);
  });
  const page: Page = {
    kind: "mcp",
    key,
    task,
    visible: false,
    snapshot: () => snapshot,
    start: () => void ensure(),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    busy: () => controller?.isBusy() ?? false,
    running: () => controller !== null || starting,
    callPanelTool(toolName, args) {
      if (!controller) return Promise.reject(new Error("MCP App page is not running"));
      return controller.callPanelTool(toolName, args);
    },
    notifyPanelToolResult(result) {
      controller?.notifyToolResult(result);
    },
    bind(node, sidebar) {
      const off = plane.bind({
        node,
        kind: sidebar ? "sidebar" : "inline",
        container: node.closest<HTMLElement>("[data-sandbox-page-container]") ?? undefined,
      });
      ensure();
      return off;
    },
    update(next) {
      // 背景内联锚点不能覆盖侧栏当前的交互上下文。
      if (next.enabled === false) return;
      latest.current = next;
      execution.capabilities(snapshot.appCapabilities);
      const nextContextInputs = pluginUiHostContextInputs(next);
      if (nextContextInputs !== contextInputs) {
        contextInputs = nextContextInputs;
        const context = readPluginUiHostContext(next, page.visible);
        const contextKey = JSON.stringify(context);
        if (contextKey !== lastContext) {
          lastContext = contextKey;
          controller?.updateHostContext(context);
        }
      }
      page.updateToolFeed(next);
    },
    updateToolFeed,
    async suspend(force = false) {
      if (!force) {
        if (recycling) return recycling;
        if (starting || !pluginUiPages.claimRecycle(page)) return false;
        const candidate = controller;
        const attempt = (async () => {
          if (candidate && !(await candidate.tryRecycle().catch(() => false))) return false;
          if (candidate !== controller || disposed) return false;
          await page.suspend(true);
          if (!document.hidden && !disposed && plane.hasVisibleAnchor()) void ensure();
          return true;
        })();
        recycling = attempt;
        try {
          return await attempt;
        } finally {
          if (recycling === attempt) recycling = undefined;
          pluginUiPages.finishRecycle(page);
        }
      }
      incarnation++;
      starting = false;
      const previous = controller;
      controller = null;
      execution.reset();
      const previousHandle = snapshot.handle;
      const offLease = releaseLease;
      releaseLease = undefined;
      patch({ phase: "idle", handle: null, appCapabilities: undefined });
      // 先前释放未完成时不能重新预备；反复重试也只等待同一个释放链。
      // Main 主动导航到 about:blank 会触发 navigation；先解除旧代际观察，避免回收被误报为崩溃。
      if (previousHandle) plane.prepareUnmount(previousHandle.sandboxId);
      const closing = previous?.dispose();
      releasing = Promise.all([releasing, closing]).then(() => {
        if (previousHandle) plane.unmount(previousHandle.sandboxId);
        offLease?.();
        pluginUiPages.released(page);
      });
      await releasing;
      return true;
    },
    destroy() {
      if (disposed) return;
      execution.dispose();
      workspaceEvents.dispose();
      clearPluginUiSurfaceFeed(key);
      disposed = true;
      void page.suspend(true).finally(() => {
        plane.dispose();
        releaseDraft?.();
        releaseDraft = undefined;
      });
      clearPluginUiWidgetState(key);
      listeners.clear();
    },
  };
  // 页面只持有协调器既有会话引用；真正换代会撤销页面，提升仍保留同一session。
  function retainDraft() {
    releaseDraft ??= retainPluginUiSession(input.scope, () => {
      clearPluginUiModelContexts(input.scope);
      pluginUiPages.removeTask(task);
    });
  }
  retainDraft();
  execution.capabilities(undefined);
  return page;
}
