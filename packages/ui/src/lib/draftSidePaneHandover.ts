import { isProjectDraftScope } from "@/lib/composerScope.js";
import {
  getVisibleSidePaneTabs,
  resolveBrowserTabMainScopeSessionId,
  type WorkspaceSidePaneState,
  type WorkspaceSidePaneTab,
} from "@/lib/workspaceSidePane.js";

/**
 * 草稿首发后右侧面板的交接规则（规格见 `app-shell/draftSidePaneHandover.spec.md`）。
 *
 * 草稿期间打开的标签归属于草稿，首条消息被接受后主视图归属 id 变成新会话 id，
 * 这些标签对新会话不可见，面板会被强制收起。本模块只提供无副作用的纯函数：
 * 判断一次归属变化是不是草稿提升，以及把草稿标签改写成新会话的标签。
 * 状态的唯一所有者仍是 `useAppPanels`，登记事实存放在工作区 UI Store。
 */

/**
 * 判断归属 id 是否属于草稿。
 *
 * 无项目草稿的归属是 null（或 undefined），项目草稿的归属是 `resolveProjectDraftScope(projectId)`；
 * 只有前缀、没有项目 id 的值不是合法的草稿归属。
 */
function isDraftSidePaneOwnerId(ownerId: string | null): boolean {
  return ownerId === null || isProjectDraftScope(ownerId);
}

interface DraftSidePaneHandoverDecision {
  /** 需要交接时为接收草稿标签的新会话 id；不需要交接时为 null。 */
  handoverSessionId: string | null;
  /** 这次归属变化是否用掉了登记；调用方据此清除 Store 里的登记。 */
  consumeRegistration: boolean;
}

/**
 * 根据归属变化与登记事实，决定是否交接草稿标签。
 *
 * - 没有登记，或归属没有变化：什么也不做，登记留到下一次归属变化再判断。
 * - 归属发生了变化：登记只对这一次变化有效，无论是否交接都要消费，避免后来的导航误用。
 * - 只有「变化前是草稿归属」且「变化后正好是登记的会话」才交接，其余变化（切到别的会话、
 *   从非草稿会话跳转）只消费登记。
 *
 * @param input.previousOwnerId 变化前的归属 id（null 表示无项目草稿）
 * @param input.nextOwnerId 变化后的归属 id
 * @param input.registeredSessionId 草稿首发被接受时登记的新会话 id；null 表示没有登记
 */
export function resolveDraftSidePaneHandover(input: {
  previousOwnerId: string | null;
  nextOwnerId: string | null;
  registeredSessionId: string | null;
}): DraftSidePaneHandoverDecision {
  const { previousOwnerId, nextOwnerId, registeredSessionId } = input;

  if (registeredSessionId === null || previousOwnerId === nextOwnerId) {
    return { handoverSessionId: null, consumeRegistration: false };
  }

  const shouldHandover =
    nextOwnerId === registeredSessionId && isDraftSidePaneOwnerId(previousOwnerId);

  return {
    handoverSessionId: shouldHandover ? registeredSessionId : null,
    consumeRegistration: true,
  };
}

interface DraftSidePaneHandoverResult {
  /** 交接后的面板状态；没有标签需要交接时是传入的同一份引用。 */
  sidePaneState: WorkspaceSidePaneState | null;
  /** 被交接的标签 id，按标签在面板里的顺序排列。 */
  handedOverTabIds: string[];
}

/**
 * 把草稿归属下的标签交给新会话。
 *
 * 交接对象由可见性定义：在草稿归属下可见、在新会话归属下不可见的标签。
 * 工作区级标签（Git 等）本来在两边都可见，插件面板、Agent 浏览器、子 Agent 等按会话 id
 * 绑定的标签在草稿归属下不可见，因此都不会被改动，返回时保持原对象引用。
 *
 * 被交接的标签只改写 `ownerTaskId`，活动标签 id 不变。浏览器标签在主进程里的 scope
 * 无法改写，所以同时把当前主进程 scope 固化到 `mainScopeSessionId`，已有冻结值时沿用。
 * 本函数不修改入参，也不做 IO。
 *
 * @param state 当前面板状态；null 表示没有任何标签
 * @param handover.workspaceKey 面板所在工作区的隔离 key，其他工作区的标签不参与交接
 * @param handover.draftOwnerId 交接前的草稿归属 id
 * @param handover.sessionId 草稿提升后的新会话 id
 */
export function promoteDraftOwnedSidePaneTabs(
  state: WorkspaceSidePaneState | null,
  handover: {
    workspaceKey: string | null;
    draftOwnerId: string | null;
    sessionId: string;
  },
): DraftSidePaneHandoverResult {
  if (!state) {
    return { sidePaneState: state, handedOverTabIds: [] };
  }

  const { workspaceKey, draftOwnerId, sessionId } = handover;
  const isVisibleForOwner = (tab: WorkspaceSidePaneTab, ownerTaskId: string | null) =>
    getVisibleSidePaneTabs([tab], { workspaceKey, ownerTaskId }).length > 0;

  const handedOverTabIds: string[] = [];
  const tabs = state.tabs.map((tab) => {
    if (!isVisibleForOwner(tab, draftOwnerId) || isVisibleForOwner(tab, sessionId)) {
      return tab;
    }

    handedOverTabIds.push(tab.id);
    return reassignTabToSession(tab, sessionId);
  });

  if (handedOverTabIds.length === 0) {
    return { sidePaneState: state, handedOverTabIds };
  }

  return { sidePaneState: { ...state, tabs }, handedOverTabIds };
}

function reassignTabToSession(tab: WorkspaceSidePaneTab, sessionId: string): WorkspaceSidePaneTab {
  if (tab.type === "browser") {
    // 必须先按改写前的归属换算主进程 scope，再覆盖 ownerTaskId。
    return {
      ...tab,
      ownerTaskId: sessionId,
      mainScopeSessionId: resolveBrowserTabMainScopeSessionId(tab),
    };
  }

  return { ...tab, ownerTaskId: sessionId };
}
