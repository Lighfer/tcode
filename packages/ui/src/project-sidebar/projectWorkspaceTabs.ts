import { buildRemoteWorkspaceIdentity } from "@tcode/shared";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import type { ProjectSourceSnapshot } from "./contract.js";

/** 只为既有列表查询补充 scope，不写入 tabStore，也不打开目录或启动 Agent。 */
export function buildProjectWorkspaceTabs(
  snapshots: readonly ProjectSourceSnapshot[],
  retainedTabs: readonly WorkspaceTabState[] = [],
  sessionIdByWorkspaceIdentity: Readonly<Record<string, string>> = {},
): WorkspaceTabState[] {
  const scopes = new Map<string, WorkspaceTabState>(
    retainedTabs.map((tab) => [tab.workspaceIdentity?.trim() || tab.workspacePath, tab]),
  );
  for (const { source, tree } of snapshots) {
    const targets = [
      ...tree.tasks,
      ...tree.projects.flatMap((project) =>
        project.roots.map((root) => ({
          workspacePath: root.rootPath,
          workspaceIdentity:
            root.workspaceIdentity ??
            (source.target
              ? buildRemoteWorkspaceIdentity(root.rootPath, source.target)
              : undefined),
        })),
      ),
    ];
    for (const target of targets) {
      if (source.key === "local" && target.workspaceIdentity?.trim()) continue;
      const key = target.workspaceIdentity?.trim() || target.workspacePath;
      if (!scopes.has(key))
        scopes.set(key, {
          id: key,
          kind: "workspace",
          workspacePath: target.workspacePath,
          workspaceIdentity: target.workspaceIdentity,
          label: target.workspacePath,
          // Host 项目树可来自另一目录的 attachment，只能使用该完整身份自己的逻辑连接。
          remoteSessionId: target.workspaceIdentity
            ? sessionIdByWorkspaceIdentity[target.workspaceIdentity]
            : undefined,
          remoteTarget: source.target,
        });
    }
  }
  return [...scopes.values()];
}
