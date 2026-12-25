import type { V4ConversationFileChangesResult } from "@tcode/shared/tcode-protocol-v4";
import type { TCodePersistedFileChange } from "@tcode/shared";
import type { AgentTurnReviewSource, CodeViewerSource } from "@/lib/codeViewer.js";
import type { CodeViewerWorkspaceScope } from "@/lib/codeViewerWorkspaceScope.js";

export function buildChangeSummaryDiffViewerSource({
  patch,
  path,
  snapshot,
  relativePath,
  workspacePath,
  workspaceIdentity,
  workspaceRemoteSessionId,
}: {
  patch?: string;
  path?: string;
  snapshot: TCodePersistedFileChange["snapshots"][number] | undefined;
  relativePath: string;
} & CodeViewerWorkspaceScope): CodeViewerSource | undefined {
  const workspaceScope = {
    ...(workspacePath ? { workspacePath } : {}),
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
    ...(workspaceRemoteSessionId ? { workspaceRemoteSessionId } : {}),
  };
  if (patch) {
    return {
      type: "patch",
      title: relativePath,
      path: path ?? snapshot?.path,
      patch,
      ...workspaceScope,
    };
  }

  if (!snapshot) {
    return undefined;
  }

  return {
    type: "multi-file-diff",
    title: relativePath,
    path: snapshot.path,
    beforeContent: snapshot.beforeContent ?? "",
    afterContent: snapshot.afterContent,
    ...workspaceScope,
  };
}

export function buildChangeSummaryFilePreviewSource(
  input: {
    path: string;
    relativePath: string;
    workspacePath: string;
  } & CodeViewerWorkspaceScope,
): CodeViewerSource {
  const { path, relativePath, workspacePath, workspaceIdentity, workspaceRemoteSessionId } = input;
  return {
    type: "file",
    title: relativePath,
    path,
    workspacePath,
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
    ...(workspaceRemoteSessionId ? { workspaceRemoteSessionId } : {}),
  };
}

export function openChangeSummaryDiffViewer(
  source: CodeViewerSource | undefined,
  onOpenCodeViewer: ((source: CodeViewerSource) => void) | undefined,
) {
  if (!source || !onOpenCodeViewer) {
    return false;
  }

  onOpenCodeViewer(source);
  return true;
}

export function formatConversationFilePatch(
  path: string,
  patches: V4ConversationFileChangesResult["items"][number]["patches"],
): string {
  if (patches.length === 0) return "";
  const lines = [`--- a/${path}`, `+++ b/${path}`];
  for (const patch of patches) {
    lines.push(
      `@@ -${patch.oldStart},${patch.oldLines} +${patch.newStart},${patch.newLines} @@`,
      ...patch.lines,
    );
  }
  return lines.join("\n");
}

/** 将一轮文件变更明细转换为本地 Review 协议的全量来源；没有可审阅 patch 时不生成入口。 */
export function buildConversationTurnReviewSource(input: {
  sessionId: string | null | undefined;
  messageId: string | null | undefined;
  title: string;
  items: V4ConversationFileChangesResult["items"];
  workspacePath: string;
  workspaceIdentity?: string;
  workspaceRemoteSessionId?: string;
}): AgentTurnReviewSource | null {
  const {
    sessionId,
    messageId,
    items,
    workspacePath,
    workspaceIdentity,
    workspaceRemoteSessionId,
  } = input;
  if (!sessionId || !messageId || !items.some((item) => item.patches.length > 0)) return null;
  return {
    type: "agent-turn-review",
    title: input.title,
    sessionId,
    messageId,
    items: items.map((item) => ({
      path: item.path,
      patch: formatConversationFilePatch(item.path, item.patches),
      additions: item.additions,
      deletions: item.deletions,
    })),
    workspacePath,
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
    ...(workspaceRemoteSessionId ? { workspaceRemoteSessionId } : {}),
  };
}
