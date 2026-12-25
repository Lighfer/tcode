import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { ProjectTaskRef } from "@/project-sidebar/contract.js";
import { buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { useTabStoreApi } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab } from "@/store/tabStore.js";
import { useTCodeSessionStore } from "@/store/tcodeSessionStore.js";

export type SidebarTaskViewMode = "workspace" | "grouped" | "timeline" | "archived" | "unread";

/** 草稿正式提升后的一次性侧栏定位请求；编号区分连续请求，旧结果不能消费新请求。 */
export interface TaskRevealRequest {
  requestId: number;
  target: ProjectTaskRef;
  view: SidebarTaskViewMode;
}

export interface TaskRevealDirectory {
  request: TaskRevealRequest | null;
  revealTask(target: ProjectTaskRef): void;
  finishReveal(request: TaskRevealRequest): void;
  syncView(view: SidebarTaskViewMode): void;
}

export const TaskRevealDirectoryContext = createContext<TaskRevealDirectory | null>(null);

export function useTaskRevealDirectory(): TaskRevealDirectory | null {
  return useContext(TaskRevealDirectoryContext);
}

/**
 * 侧栏定位状态的唯一所有者。请求只在活动任务与侧栏当前视图仍匹配时发布，
 * 标签页或会话切换后立即作废，避免迟到结果定位到另一个任务。
 */
export function useTaskRevealController(): TaskRevealDirectory {
  const tabs = useTabStoreApi();
  const [request, setRequest] = useState<TaskRevealRequest | null>(null);
  const revealSequence = useRef(0);
  const sidebarViewRef = useRef<SidebarTaskViewMode>("workspace");
  const isActiveRevealTarget = useCallback(
    (target: ProjectTaskRef) => {
      const { activeTabId, tabs: openTabs } = tabs.getState();
      const tab = openTabs.find((item) => item.id === activeTabId);
      if (!tab || !isWorkspaceTab(tab)) return false;
      const activeTaskId = useTCodeSessionStore
        .getState()
        .getWorkspaceState(tab.workspacePath, tab.workspaceIdentity).activeTaskId;
      return Boolean(
        activeTaskId &&
        matchesRevealTask(
          {
            taskId: activeTaskId,
            workspacePath: tab.workspacePath,
            ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
          },
          target,
        ),
      );
    },
    [tabs],
  );
  const finishReveal = useCallback((completed: TaskRevealRequest) => {
    setRequest((current) => (current?.requestId === completed.requestId ? null : current));
  }, []);
  const revealTask = useCallback(
    (target: ProjectTaskRef) => {
      const view = sidebarViewRef.current;
      if (!isActiveRevealTarget(target) || view === "unread" || view === "archived") return;
      setRequest({ requestId: ++revealSequence.current, target, view });
    },
    [isActiveRevealTarget],
  );
  const syncView = useCallback((view: SidebarTaskViewMode) => {
    if (sidebarViewRef.current === view) return;
    sidebarViewRef.current = view;
    setRequest((current) => (current && current.view !== view ? null : current));
  }, []);
  useLayoutEffect(() => {
    if (!request) return;
    const check = () => {
      if (!isActiveRevealTarget(request.target) || sidebarViewRef.current !== request.view) {
        finishReveal(request);
      }
    };
    const unsubscribeTabs = tabs.subscribe(check);
    const unsubscribeSessions = useTCodeSessionStore.subscribe(check);
    check();
    return () => {
      unsubscribeTabs();
      unsubscribeSessions();
    };
  }, [finishReveal, isActiveRevealTarget, request, tabs]);
  return useMemo(
    () => ({ request, revealTask, finishReveal, syncView }),
    [finishReveal, request, revealTask, syncView],
  );
}

/** WorkspaceSidebar 把当前有效的定位目标传给项目/分组节点，消费后自动恢复 null。 */
export const TaskRevealContext = createContext<ProjectTaskRef | null>(null);

export function useTaskRevealTarget(): ProjectTaskRef | null {
  return useContext(TaskRevealContext);
}

function taskKey(task: ProjectTaskRef): string {
  return `${buildTaskWorkspaceKey(task.workspacePath, task.workspaceIdentity)}\u0000${task.taskId}`;
}

export function matchesRevealTask(task: ProjectTaskRef, target: ProjectTaskRef): boolean {
  return (
    task.taskId === target.taskId &&
    buildTaskWorkspaceKey(task.workspacePath, task.workspaceIdentity) ===
      buildTaskWorkspaceKey(target.workspacePath, target.workspaceIdentity)
  );
}

function findRow(viewport: HTMLElement, target: ProjectTaskRef) {
  const normalKey = `${buildTaskWorkspaceKey(target.workspacePath, target.workspaceIdentity)}:${target.taskId}`;
  const groupedKey = encodeURIComponent(taskKey(target));
  return viewport.querySelector<HTMLElement>(
    `[data-task-item-key="${CSS.escape(normalKey)}"], [data-task-item-key="${CSS.escape(groupedKey)}"]`,
  );
}

/** 优先保留最近的父标题，再尝试纳入更上层标题；空间不足时只保证目标行。 */
function revealRow(viewport: HTMLElement, row: HTMLElement) {
  const viewportRect = viewport.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  const height = viewport.clientHeight;
  const margin = 24; // 与 ScrollFadeViewport 的渐隐区域一致。
  let top = rowRect.top;
  const bottom = rowRect.bottom;
  const headers = [
    row
      .closest("[data-project-id]")
      ?.querySelector('[data-testid="virtual-project-toggle"], [data-project-reveal-toggle]'),
    row.closest("[data-grouped-group-item-id]")?.querySelector("[data-grouped-group-header-id]"),
    row
      .closest('[data-testid="project-section"], [data-testid="conversation-section"]')
      ?.querySelector("[data-purpose-section-drag-trigger]"),
  ];
  for (const header of headers) {
    if (!header) continue;
    const candidate = Math.min(top, header.getBoundingClientRect().top);
    if (bottom - candidate <= height) top = candidate;
  }
  // 两者已完整可见时不移动；必须滚动时尽可能避开两端渐隐，但不能牺牲父标题。
  const inset = Math.min(margin, Math.max(0, (height - (bottom - top)) / 2));
  const current = viewport.scrollTop;
  const maxScrollTop = Math.max(0, viewport.scrollHeight - height);
  const min = Math.max(
    0,
    Math.min(maxScrollTop, current + bottom - viewportRect.top - height + inset),
  );
  const max = Math.max(0, Math.min(maxScrollTop, current + top - viewportRect.top - inset));
  const next = Math.min(max, Math.max(min, current));
  if (Math.abs(next - current) <= 0.5) return false;
  viewport.scrollTop = next;
  return Math.abs(viewport.scrollTop - current) > 0.5;
}

/** 等真实 DOM 与展开动画完成，不用定时器猜项目何时刷新，也不滚动其它容器。 */
export function useRevealTaskInViewport(
  sidebarRef: RefObject<HTMLElement | null>,
  viewportRef: RefObject<HTMLDivElement | null>,
  task: ProjectTaskRef | null,
  pending: boolean,
  finish: () => void,
) {
  useLayoutEffect(() => {
    const element = viewportRef.current;
    const sidebar = sidebarRef.current;
    if (!pending || !element || !sidebar) return;
    const viewport = element;
    let frame = 0;
    let done = false;
    let scrolled = false;
    let stableGeometry: string | null = null;
    const complete = () => {
      if (done) return;
      done = true;
      finish();
    };
    const schedule = () => {
      if (!frame && !done) frame = requestAnimationFrame(attempt);
    };
    function attempt() {
      frame = 0;
      if (done || !task || !viewport.clientHeight) return;
      const row = findRow(viewport, task);
      if (!row || !row.getBoundingClientRect().height) return;
      for (
        let parent = row.parentElement;
        parent && parent !== viewport;
        parent = parent.parentElement
      ) {
        // 真实 E2E 中任务行的 ContextMenuTrigger 始终带 data-state=closed；
        // 只有折叠内容容器的状态和高度动画才会影响定位布局。
        if (!parent.matches('[data-slot="collapsible-content"], [data-grouped-group-content-id]'))
          continue;
        if (
          parent.getAttribute("data-state") === "closed" ||
          parent.getAttribute("aria-hidden") === "true"
        )
          return;
        if (parent.getAnimations().some((animation) => animation.playState === "running")) {
          schedule();
          return;
        }
      }
      // 虚拟列表会在滚动后挂载并测量附近行，估算高度可能让目标行再次偏出视口。
      // 保留本次定位的渲染资格，下一布局帧复核实测位置；位置满足后才消费，不持续跟随。
      if (revealRow(viewport, row)) {
        scrolled = true;
        stableGeometry = null;
        schedule();
        return;
      }
      if (scrolled) {
        // scroll 事件会先于虚拟器的新行测量提交。帧采样曾看到首次到达目标位置，
        // 下一帧仍旧，随后总高度改变 58px，目标行又露出视口。确认实测布局稳定再释放 rangeExtractor。
        const rect = row.getBoundingClientRect();
        const geometry = JSON.stringify([
          viewport.scrollTop,
          viewport.scrollHeight,
          viewport.clientHeight,
          rect.top,
          rect.bottom,
        ]);
        if (stableGeometry !== geometry) {
          stableGeometry = geometry;
          schedule();
          return;
        }
      }
      complete();
    }
    const observer = new MutationObserver(schedule);
    if (task)
      observer.observe(viewport, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-state", "aria-hidden", "style"],
      });
    const resize = new ResizeObserver(schedule);
    if (task) {
      resize.observe(viewport);
      if (viewport.firstElementChild) resize.observe(viewport.firstElementChild);
    }
    const events = ["wheel", "pointerdown", "keydown"] as const;
    // 吸顶分组头部通过 portal 挂在 viewport 之外；用户在整个侧栏的操作都取消定位。
    for (const event of events) sidebar.addEventListener(event, complete, { capture: true });
    schedule();
    return () => {
      done = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      for (const event of events) sidebar.removeEventListener(event, complete, { capture: true });
    };
  }, [sidebarRef, viewportRef, task, pending, finish]);
}

export function resolveActiveTaskRevealTarget(input: {
  request: { target: ProjectTaskRef } | null | undefined;
  activeTaskId: string | null;
  workspacePath: string;
  workspaceIdentity?: string;
  viewMode: "workspace" | "grouped" | "timeline" | "archived" | "unread";
}): ProjectTaskRef | null {
  if (!input.request || !input.activeTaskId) return null;
  if (input.viewMode === "unread" || input.viewMode === "archived") return null;
  return matchesRevealTask(
    {
      taskId: input.activeTaskId,
      workspacePath: input.workspacePath,
      workspaceIdentity: input.workspaceIdentity,
    },
    input.request.target,
  )
    ? input.request.target
    : null;
}

export function findRevealTaskGroupId(
  nodes: readonly (
    | { type: "task"; task: { taskId: string; workspacePath: string; workspaceIdentity?: string } }
    | {
        type: "group";
        group: { id: string };
        tasks: readonly {
          taskId: string;
          workspacePath: string;
          workspaceIdentity?: string;
        }[];
      }
  )[],
  target: ProjectTaskRef,
): string | null {
  for (const node of nodes) {
    if (node.type !== "group") continue;
    if (node.tasks.some((task) => matchesRevealTask(task, target))) return node.group.id;
  }
  return null;
}
