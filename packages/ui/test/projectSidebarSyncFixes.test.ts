import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { IServiceAccessor, ProjectTask, ProjectTree, VirtualProject } from "@tcode/services";
import type { ProjectSourceSnapshot } from "../src/project-sidebar/contract.js";
import { formatCountMessage } from "../src/project-sidebar/project-management-view.js";
import {
  collectAutoArchivedTasksToClean,
  countUnreadTasksSinceBaseline,
  mergeBaselineForHosts,
  projectUnreadProjection,
  type UnreadAtBaseline,
} from "../src/project-sidebar/view.js";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";

const SIDEBAR_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src/project-sidebar");

function makeProject(overrides: Partial<VirtualProject> = {}): VirtualProject {
  return {
    id: "proj-1",
    hostId: "local",
    name: "Demo Project",
    pinned: false,
    position: 0,
    deleted: false,
    createdAt: 100,
    updatedAt: 100,
    roots: [{ rootPath: "/repos/demo", position: 0 }],
    ...overrides,
  };
}

function makeTask(overrides: Partial<ProjectTask> = {}): ProjectTask {
  return {
    hostId: "local",
    workspacePath: "/repos/demo",
    taskId: "task-1",
    title: "Task 1",
    status: "completed",
    createdAt: 100,
    updatedAt: 200,
    pinned: false,
    archived: false,
    projectId: "proj-1",
    ...overrides,
  };
}

function makeSnapshot(
  sourceKey: string,
  tree: ProjectTree,
  overrides: Partial<ProjectSourceSnapshot> = {},
): ProjectSourceSnapshot {
  return {
    source: {
      key: sourceKey,
      label: sourceKey,
      services: {} as IServiceAccessor,
      retainedRoots: [],
    },
    tree: { snapshotVersion: 1, ...tree },
    loading: false,
    online: true,
    ...overrides,
  };
}

test("启动未读基线吸收历史未读、延迟上线远端历史与已归档未读，仅对新增及已读后再未读任务点亮角标", () => {
  const baseline: UnreadAtBaseline = new Map();
  const project = makeProject();
  const initialLocal = makeSnapshot("local", {
    projects: [project],
    tasks: [
      makeTask({ taskId: "hist-1", unreadAt: 100 }),
      makeTask({ taskId: "archived-unread", archived: true, unreadAt: 150 }),
    ],
  });

  // 首帧到达时尚未写入基线：计数和投影均不得误亮历史未读。
  assert.equal(countUnreadTasksSinceBaseline([initialLocal], baseline), 0);
  assert.deepEqual(projectUnreadProjection([initialLocal], baseline), {
    sources: [{ sourceKey: "local", snapshotVersion: 1, taskKeys: [] }],
  });

  // 合并首读基线后仍为 0，且恢复归档不触发角标。
  mergeBaselineForHosts([initialLocal], baseline);
  assert.equal(countUnreadTasksSinceBaseline([initialLocal], baseline), 0);

  const unarchivedHistorical = makeSnapshot("local", {
    snapshotVersion: 2,
    projects: [project],
    tasks: [
      makeTask({ taskId: "hist-1", unreadAt: 100 }),
      makeTask({ taskId: "archived-unread", archived: false, unreadAt: 150 }),
    ],
  });
  assert.equal(countUnreadTasksSinceBaseline([unarchivedHistorical], baseline), 0);

  // 启动后新产生的未读计入角标与投影。
  const withNewUnread = makeSnapshot("local", {
    snapshotVersion: 3,
    projects: [project],
    tasks: [
      makeTask({ taskId: "hist-1", unreadAt: 100 }),
      makeTask({ taskId: "new-1", unreadAt: 300 }),
    ],
  });
  assert.equal(countUnreadTasksSinceBaseline([withNewUnread], baseline), 1);
  assert.deepEqual(projectUnreadProjection([withNewUnread], baseline), {
    sources: [
      {
        sourceKey: "local",
        snapshotVersion: 3,
        taskKeys: [JSON.stringify(["/repos/demo", "new-1"])],
      },
    ],
  });

  // 打开已读清除 unreadAt 后更新基线，后续即使同任务再次完成也重新点亮。
  const readHist = makeSnapshot("local", {
    snapshotVersion: 4,
    projects: [project],
    tasks: [
      makeTask({ taskId: "hist-1", unreadAt: undefined }),
      makeTask({ taskId: "new-1", unreadAt: 300 }),
    ],
  });
  mergeBaselineForHosts([readHist], baseline);
  assert.equal(baseline.get("local")?.has(JSON.stringify(["/repos/demo", "hist-1"])), false);

  const histUnreadAgain = makeSnapshot("local", {
    snapshotVersion: 5,
    projects: [project],
    tasks: [
      makeTask({ taskId: "hist-1", unreadAt: 100 }),
      makeTask({ taskId: "new-1", unreadAt: 300 }),
    ],
  });
  assert.equal(countUnreadTasksSinceBaseline([histUnreadAgain], baseline), 2);

  // 空树主机首读成功即建立空基线，其后的第一个新未读立即计入；延迟上线的远端主机历史未读被吸收。
  const emptyHost = makeSnapshot("empty-host", { snapshotVersion: 1, projects: [], tasks: [] });
  const remotePending = makeSnapshot(
    "ssh:dev",
    { snapshotVersion: 1, projects: [], tasks: [] },
    { loading: true },
  );
  mergeBaselineForHosts([emptyHost, remotePending], baseline);
  assert.equal(baseline.has("empty-host"), true);
  assert.equal(baseline.has("ssh:dev"), false);

  const emptyHostNewTask = makeSnapshot("empty-host", {
    snapshotVersion: 2,
    projects: [makeProject({ id: "ep-1", hostId: "empty-host" })],
    tasks: [makeTask({ hostId: "empty-host", projectId: "ep-1", taskId: "e-1", unreadAt: 400 })],
  });
  const remoteFirstLoaded = makeSnapshot("ssh:dev", {
    snapshotVersion: 2,
    projects: [makeProject({ id: "rp-1", hostId: "ssh:dev" })],
    tasks: [
      makeTask({
        hostId: "ssh:dev",
        projectId: "rp-1",
        workspacePath: "/srv/app",
        workspaceIdentity: "remote:ssh:dev:/srv/app",
        taskId: "r-old",
        unreadAt: 50,
      }),
    ],
  });
  assert.equal(countUnreadTasksSinceBaseline([emptyHostNewTask, remoteFirstLoaded], baseline), 1);
  mergeBaselineForHosts([emptyHostNewTask, remoteFirstLoaded], baseline);
  assert.equal(countUnreadTasksSinceBaseline([emptyHostNewTask, remoteFirstLoaded], baseline), 1);
});

test("后台读取期已打开的任务在归档清理判定中跳过，避免过期快照撤回当前会话", () => {
  const previous: ProjectTree = {
    projects: [makeProject()],
    tasks: [
      makeTask({ taskId: "task-opened", archived: false }),
      makeTask({ taskId: "task-auto-archived", archived: false }),
    ],
  };
  const next: ProjectTree = {
    projects: [makeProject()],
    tasks: [
      makeTask({ taskId: "task-opened", archived: true }),
      makeTask({ taskId: "task-auto-archived", archived: true }),
    ],
  };
  const navigated = new Set([JSON.stringify(["/repos/demo", "task-opened"])]);

  const toClean = collectAutoArchivedTasksToClean(previous, next, navigated);
  assert.deepEqual(
    toClean.map((task) => task.taskId),
    ["task-auto-archived"],
  );
});

test("侧栏项目节点挂载 Worktree 创建中占位行，且远端项目不透传本地 Worktree 入口", async () => {
  const [nodeSource, logicalSource, unreadSource] = await Promise.all([
    readFile(join(SIDEBAR_DIR, "ProjectNode.tsx"), "utf8"),
    readFile(join(SIDEBAR_DIR, "LogicalProjects.tsx"), "utf8"),
    readFile(join(SIDEBAR_DIR, "ProjectUnreadTasksSection.tsx"), "utf8"),
  ]);

  assert.match(
    nodeSource,
    /<ManagedWorktreeCreatingRows\s+projectId=\{project\.id\}\s+onOpenProjectDraft=\{/u,
  );
  assert.match(nodeSource, /msg\("workspaceSidebar\.showFileTree"\)/u);
  assert.match(
    logicalSource,
    /onOpenWorktrees=\{\s*canManageWorktrees && snapshot\.source\.key === "local"\s*\?\s*setWorktreeProject\s*:\s*undefined/u,
  );
  assert.match(unreadSource, /renameOnDoubleClick=\{false\}/u);
});

test("ProjectRemovalDialog 按项目数量切换单复数确认描述文案", async () => {
  const dialogSource = await readFile(join(SIDEBAR_DIR, "ProjectRemovalDialog.tsx"), "utf8");
  assert.match(
    dialogSource,
    /count\("confirm\.description",\s*shown\.length,\s*\{\s*sessions:\s*summary\.sessions\s*\}\)/u,
  );

  for (const [locale, messages] of [
    ["en-US", enUS],
    ["zh-CN", zhCN],
  ] as const) {
    const intl = {
      formatMessage: (descriptor: { id: string }, values?: Record<string, string | number>) =>
        (messages[descriptor.id] ?? descriptor.id).replace(/\{(\w+)\}/g, (_all, key: string) =>
          String(values?.[key] ?? `{${key}}`),
        ),
    };
    const single = formatCountMessage(intl, "projectManagement.confirm.description", 1, {
      sessions: 3,
    });
    const plural = formatCountMessage(intl, "projectManagement.confirm.description", 2, {
      sessions: 3,
    });
    assert.equal(
      single,
      messages["projectManagement.confirm.descriptionOne"]!.replace("{sessions}", "3"),
      `${locale} 单数应命中 confirm.descriptionOne`,
    );
    assert.equal(
      plural,
      messages["projectManagement.confirm.description"]!.replace("{sessions}", "3"),
      `${locale} 复数应命中 confirm.description`,
    );
  }
});
