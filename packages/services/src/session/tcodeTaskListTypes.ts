import type { WorkspacePurpose, TCodeTaskMeta } from "@tcode/shared";

export type TCodeTaskListKind = "pinned" | "archived" | "timeline" | "active";
export type TCodeTaskListSortBy = "created" | "updated";

export interface TCodeTaskListWorkspaceScope {
  workspacePath: string;
  workspaceIdentity?: string;
  workspacePurpose?: WorkspacePurpose;
}

export interface TCodeTaskListQuery {
  kind: TCodeTaskListKind;
  workspaceScopes: TCodeTaskListWorkspaceScope[];
  sortBy: TCodeTaskListSortBy;
  search?: string;
  limit?: number;
  /** 只返回这些会话（例如分享管理按来源会话 ID 解析跳转目标）；空数组返回空结果。 */
  taskIds?: readonly string[];
}

export type TCodeTaskListItem = TCodeTaskMeta & {
  searchSnippet?: string;
  searchSnippets?: string[];
};

export interface TCodeTaskListResult {
  items: TCodeTaskListItem[];
  total: number;
  hasMore: boolean;
}

export type TCodeTaskGroupColor =
  | "gray"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple";

export interface TCodeTaskGroup {
  id: string;
  title: string;
  color: TCodeTaskGroupColor;
  createdAt: number;
  updatedAt: number;
}

export interface TCodeGroupedTaskRef {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
}

export type TCodeGroupedTaskViewTopLevelNodeRef =
  | { type: "group"; groupId: string }
  | { type: "task"; task: TCodeGroupedTaskRef };

export type TCodeGroupedTaskViewNode =
  | {
      type: "group";
      group: TCodeTaskGroup;
      tasks: TCodeTaskListItem[];
      sortOrder?: number;
    }
  | {
      type: "task";
      task: TCodeTaskListItem;
      sortOrder?: number;
    };

export interface TCodeGroupedTaskView {
  nodes: TCodeGroupedTaskViewNode[];
}

export interface TCodeGroupedTaskViewQuery {
  workspaceScopes: TCodeTaskListWorkspaceScope[];
  includeAllWorkspaces?: boolean;
}

// ── grouped 原始结构（不 join tasks 表）──
// grouped 视图的任务数据源迁到 sessions-index 后，服务端只提供分组结构
// （task_groups / task_group_members / task_group_view_node_orders），
// 由客户端与 sessions-index 会话做 join。

/** 组成员引用（不含任务 meta；task 内容由 sessions-index 提供）。 */
export interface TCodeGroupedTaskViewStructureMember {
  groupId: string;
  /** 服务端口径 workspaceKey（resolveWorkspaceKey：identity ?? path），join 匹配键。 */
  workspaceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
  /** null = 尚未落 sort_order（新加入组）；客户端按 addedAt 降序补内存序。 */
  sortOrder: number | null;
  addedAt: number;
}

/** 顶层节点排序（task_group_view_node_orders，node_key 已解析为结构化引用）。 */
export type TCodeGroupedTaskViewStructureTopOrder =
  | { type: "group"; groupId: string; sortOrder: number }
  | { type: "task"; workspaceKey: string; taskId: string; sortOrder: number };

export interface TCodeGroupedTaskViewStructure {
  /** 已按 workspaceScopes 可见性过滤的 group（bootstrap workspace group 只在其 workspace 可见）。 */
  groups: TCodeTaskGroup[];
  /** 全量组成员（含不可见 group 的成员——顶层排除规则需要全量判断）。 */
  members: TCodeGroupedTaskViewStructureMember[];
  topLevelOrders: TCodeGroupedTaskViewStructureTopOrder[];
}

export interface TCodeGroupedTaskViewOrderInput {
  workspaceScopes: TCodeTaskListWorkspaceScope[];
  topLevelNodes: TCodeGroupedTaskViewTopLevelNodeRef[];
  groups: Array<{
    groupId: string;
    taskRefs: TCodeGroupedTaskRef[];
  }>;
}

export interface TCodeWorkspaceEventSubscriptionParams {
  workspacePath: string;
  workspaceIdentity?: string;
}
