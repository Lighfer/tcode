import assert from "node:assert/strict";
import test from "node:test";
import {
  getVisibleSidePaneTabs,
  openAttachmentPreviewSidePane,
  stampSidePaneTabsOwnership,
  type WorkspaceSidePaneState,
} from "../src/lib/workspaceSidePane.js";

test("输入框附件按附件 id 去重，同身份重复点击只激活原标签", () => {
  const request = {
    workspaceKey: "remote:ssh:dev:/repo",
    workspacePath: "/repo",
    workspaceIdentity: "remote:ssh:dev:/repo",
    remoteSessionId: "remote-session-1",
    filename: "report.pdf",
    mediaType: "application/pdf",
    source: {
      kind: "composer" as const,
      attachmentId: "attachment-1",
      localPath: "/tmp/report.pdf",
    },
  };
  const first = openAttachmentPreviewSidePane(null, request);
  assert.equal(first.tabs.length, 1);
  assert.equal(first.tabs[0]?.type, "attachment-preview");
  assert.equal(first.activeTabId, first.tabs[0]?.id);
  assert.equal(first.tabs[0]?.workspaceKey, "remote:ssh:dev:/repo");
  assert.equal(first.tabs[0]?.remoteSessionId, "remote-session-1");

  const second = openAttachmentPreviewSidePane(first, request);
  assert.equal(second.tabs.length, 1);
  assert.equal(second.tabs[0], first.tabs[0]);
  assert.equal(second.activeTabId, first.activeTabId);
});

test("已发送附件以会话和 ref 区分身份，不同工作区与附件互不复用标签", () => {
  const base = {
    workspacePath: "/repo",
    filename: "notes.md",
    mediaType: "text/markdown",
    source: { kind: "sent" as const, sessionId: "session-1", ref: "attachment-a" },
  };
  const first = stampSidePaneTabsOwnership(
    openAttachmentPreviewSidePane(null, {
      ...base,
      workspaceKey: "/repo",
    }),
    { ownerTaskId: null, workspaceKey: "/repo" },
  );
  const sameIdentity = stampSidePaneTabsOwnership(
    openAttachmentPreviewSidePane(first, {
      ...base,
      workspaceKey: "/repo",
    }),
    { ownerTaskId: null, workspaceKey: "/repo" },
  );
  assert.equal(sameIdentity.tabs.length, 1);

  const otherRef = stampSidePaneTabsOwnership(
    openAttachmentPreviewSidePane(sameIdentity, {
      ...base,
      workspaceKey: "/repo",
      source: { kind: "sent", sessionId: "session-1", ref: "attachment-b" },
    }),
    { ownerTaskId: null, workspaceKey: "/repo" },
  );
  assert.equal(otherRef.tabs.length, 2);
  assert.notEqual(otherRef.tabs[0]?.id, otherRef.tabs[1]?.id);

  const otherWorkspace = stampSidePaneTabsOwnership(
    openAttachmentPreviewSidePane(otherRef, {
      ...base,
      workspaceKey: "remote:ssh:dev:/repo",
      workspaceIdentity: "remote:ssh:dev:/repo",
    }),
    {
      ownerTaskId: "task-1",
      workspaceKey: "remote:ssh:dev:/repo",
      remoteSessionId: "remote-session-1",
    },
  ) as WorkspaceSidePaneState;
  assert.equal(otherWorkspace.tabs.length, 3);
  const visible = getVisibleSidePaneTabs(otherWorkspace, {
    workspaceKey: "remote:ssh:dev:/repo",
    ownerTaskId: "task-1",
  });
  assert.deepEqual(
    visible.map((tab) => tab.type),
    ["attachment-preview"],
  );
  assert.equal(visible[0]?.id, otherWorkspace.tabs[2]?.id);
  assert.equal(otherWorkspace.activeTabId, otherWorkspace.tabs[2]?.id);
});
