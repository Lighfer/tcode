import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TCodeTaskMeta } from "@tcode/shared";
import type {
  V4SessionDeletionPreview,
  V4SessionDeletionResult,
} from "@tcode/shared/tcode-protocol-v4";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { deleteSingleArchivedTask } from "../src/lib/archivedTaskDeletion.js";
import { resolveTaskFileTreeTargetFromTabs } from "../src/lib/taskFileTreeTarget.js";
import { groupTaskTimelineItems } from "../src/lib/taskTimelineGroups.js";
import { fitComposerToolbar } from "../src/prompt-editor/useComposerToolbarFit.js";
import { UsageGroup } from "../src/resource-manager/resourceUsageParts.js";
import { formatMemoryUpdatedAt } from "../src/settings/memoryUpdatedAt.js";
import {
  clearBrowserRecentVisits,
  getBrowserVisitScopeKey,
  readBrowserRecentVisits,
  recordBrowserVisit,
} from "../src/store/browserRecentVisitsStore.js";
import type { ConfirmDialogRequest } from "../src/store/confirmDialogStore.js";
import type { WorkspaceTabState } from "../src/store/tabStore.js";

const UI_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "../src");

function createIntl(messages: Record<string, string>) {
  return {
    formatMessage: (descriptor: { id: string }, values?: Record<string, string | number>) =>
      (messages[descriptor.id] ?? descriptor.id).replace(/\{(\w+)\}/g, (_all, key: string) =>
        String(values?.[key] ?? `{${key}}`),
      ),
  };
}

function makeTaskMeta(overrides: Partial<TCodeTaskMeta> = {}): TCodeTaskMeta {
  return {
    taskId: "task-1",
    workspacePath: "/repos/my-app",
    title: "Test Task",
    status: "completed",
    createdAt: 100,
    updatedAt: 200,
    ...overrides,
  };
}

function makeTab(overrides: Partial<WorkspaceTabState> = {}): WorkspaceTabState {
  return {
    id: "tab-1",
    workspacePath: "/repos/my-app",
    label: "my-app",
    createdAt: 100,
    ...overrides,
  };
}

test("fitComposerToolbar 在宽度不足时先折叠 extension 插槽为纯图标再折叠 0..4 控件", () => {
  const makeControl = (priority: string, widthWhenExpanded: number) => {
    const el = {
      dataset: { composerCollapsePriority: priority } as Record<string, string>,
      getBoundingClientRect: () => ({
        width: el.dataset.composerCompact === "true" ? 28 : widthWhenExpanded,
      }),
    };
    return el;
  };
  // 刻意把数字控件放在前面、"extension" 放在中间，验证排序不受 DOM 顺序或 NaN 干扰。
  const controls = [
    makeControl("2", 72),
    makeControl("0", 90),
    makeControl("extension", 110),
    makeControl("1", 70),
    makeControl("3", 80),
    makeControl("4", 80),
  ];
  const leadingWidth = () =>
    controls.reduce((sum, item) => sum + item.getBoundingClientRect().width, 0);
  const availableWidth = 420;
  const root = {
    dataset: {} as Record<string, string>,
    style: { removeProperty() {}, setProperty() {} },
    getBoundingClientRect: () => ({ width: availableWidth }),
    querySelector: (selector: string) => {
      if (selector === "[data-composer-leading-actions]") {
        return { getBoundingClientRect: () => ({ width: availableWidth }) };
      }
      if (selector === "[data-composer-leading-content]") {
        return { getBoundingClientRect: () => ({ width: leadingWidth() }) };
      }
      return null;
    },
    querySelectorAll: (selector: string) =>
      selector === "[data-composer-collapse-priority]" ? controls : [],
  };
  const previousGetComputedStyle = (globalThis as { getComputedStyle?: unknown }).getComputedStyle;
  (globalThis as { getComputedStyle: () => { columnGap: string } }).getComputedStyle = () => ({
    columnGap: "0px",
  });
  try {
    fitComposerToolbar(root as unknown as HTMLElement);
  } finally {
    (globalThis as { getComputedStyle?: unknown }).getComputedStyle = previousGetComputedStyle;
  }

  assert.equal(
    controls.find((c) => c.dataset.composerCollapsePriority === "extension")?.dataset
      .composerCompact,
    "true",
  );
  assert.equal(
    controls.find((c) => c.dataset.composerCollapsePriority === "0")?.dataset.composerCompact,
    undefined,
  );
  assert.equal(
    controls.find((c) => c.dataset.composerCollapsePriority === "4")?.dataset.composerCompact,
    undefined,
  );
});

test("resolveTaskFileTreeTargetFromTabs 在 Worktree 任务存在 cwd 时打开 cwd 目录并更新默认叶子名", () => {
  const worktreeCwd = "/home/dev/.tcode/worktrees/w-01/wt-branch";
  const tab = makeTab({ workspacePath: "/repos/my-app", label: "MainRepo" });
  const worktreeTask = makeTaskMeta({
    workspacePath: "/repos/my-app",
    cwd: worktreeCwd,
  });

  const target = resolveTaskFileTreeTargetFromTabs(worktreeTask, [tab]);
  assert.deepEqual(target, {
    workspacePath: worktreeCwd,
    workspaceName: "wt-branch",
  });

  const blankCwdTask = makeTaskMeta({ workspacePath: "/repos/my-app", cwd: "   " });
  assert.deepEqual(resolveTaskFileTreeTargetFromTabs(blankCwdTask, [tab]), {
    workspacePath: "/repos/my-app",
    workspaceName: "MainRepo",
  });

  const remoteIdentity = "remote:ssh:dev:/srv/app";
  const remoteTab = makeTab({
    workspacePath: "/srv/app",
    workspaceIdentity: remoteIdentity,
    remoteSessionId: "rs-1",
    label: "app",
  });
  const remoteWorktree = makeTaskMeta({
    workspacePath: "/srv/app",
    workspaceIdentity: remoteIdentity,
    cwd: "/srv/.tcode/worktrees/w-2/wt-remote",
  });
  assert.deepEqual(resolveTaskFileTreeTargetFromTabs(remoteWorktree, [remoteTab]), {
    workspacePath: "/srv/.tcode/worktrees/w-2/wt-remote",
    workspaceName: "wt-remote",
    workspaceIdentity: remoteIdentity,
    workspaceRemoteSessionId: "rs-1",
  });
});

test("deleteSingleArchivedTask 覆盖预检阻止、确认删除与清理、缺失/旧远端降级", async () => {
  const intl = createIntl(zhCN);
  const workspacePath = "/repos/archive-test";
  const taskId = "arch-1";
  const visitScope = getBrowserVisitScopeKey({ workspaceKey: workspacePath });
  assert.ok(visitScope);

  // 1) 预检被占用阻止：保持 confirmDisabled=true，且绝不执行永久删除或清理最近访问。
  recordBrowserVisit(visitScope, {
    url: "http://127.0.0.1:3000/preview",
    title: "Preview",
    faviconUrl: null,
    lastVisitedAt: 100,
  });
  try {
    let executedPermanentDelete = false;
    let removedFromCache = false;
    let latestConfirmDisabled: boolean | undefined;
    const blockedPreview: V4SessionDeletionPreview = {
      sessionId: taskId,
      revision: "rev-1",
      sessionIds: [taskId],
      forks: [],
      retainedArtifacts: [],
      deletedFiles: 2,
      blockedReason: "running",
      incomplete: false,
      completed: false,
    };
    const blockedResult = await deleteSingleArchivedTask({
      task: { taskId, workspacePath },
      taskTitle: "Running Task",
      intl,
      taskService: {
        previewArchivedTaskDeletion: async () => blockedPreview,
        permanentlyDeleteArchivedTask: async () => {
          executedPermanentDelete = true;
          throw new Error("should not run");
        },
        deleteTask: async () => {
          throw new Error("should not fallback");
        },
      },
      confirmDialog: async (payload: ConfirmDialogRequest) => {
        latestConfirmDisabled = payload.confirmDisabled;
        await payload.prepare?.({
          signal: new AbortController().signal,
          update: (patch) => {
            if (patch.confirmDisabled !== undefined) latestConfirmDisabled = patch.confirmDisabled;
          },
        });
        assert.equal(latestConfirmDisabled, true);
        return false;
      },
      onDeleted: () => {
        removedFromCache = true;
      },
    });
    assert.deepEqual(blockedResult, { status: "cancelled" });
    assert.equal(executedPermanentDelete, false);
    assert.equal(removedFromCache, false);
    assert.equal(readBrowserRecentVisits(visitScope).length, 1);

    // 2) 预检放行后确认删除：带 revision/operationId 执行并清理任务缓存；访问历史按工作区保留。
    const deletedCacheIds: string[] = [];
    const executeCalls: Array<{ revision: string; operationId: string }> = [];
    const okPreview: V4SessionDeletionPreview = {
      sessionId: taskId,
      revision: "rev-2",
      sessionIds: [taskId, "child-1"],
      forks: [],
      retainedArtifacts: [],
      deletedFiles: 3,
      incomplete: false,
      completed: false,
    };
    const okExec: V4SessionDeletionResult = {
      sessionId: taskId,
      status: "deleted",
      sessionIds: [taskId, "child-1"],
      retainedArtifacts: 0,
    };
    const okResult = await deleteSingleArchivedTask({
      task: { taskId, workspacePath },
      taskTitle: "Archived Task",
      intl,
      createOperationId: () => "op-fixed-1",
      taskService: {
        previewArchivedTaskDeletion: async () => okPreview,
        permanentlyDeleteArchivedTask: async (params) => {
          executeCalls.push({ revision: params.revision, operationId: params.operationId });
          return okExec;
        },
        deleteTask: async () => {
          throw new Error("should not fallback");
        },
      },
      confirmDialog: async (payload) => {
        let disabled = payload.confirmDisabled;
        await payload.prepare?.({
          signal: new AbortController().signal,
          update: (patch) => {
            if (patch.confirmDisabled !== undefined) disabled = patch.confirmDisabled;
          },
        });
        assert.equal(disabled, false);
        return true;
      },
      onDeleted: (target) => deletedCacheIds.push(target.taskId),
    });
    assert.deepEqual(executeCalls, [{ revision: "rev-2", operationId: "op-fixed-1" }]);
    assert.deepEqual(okResult, {
      status: "deleted",
      legacy: false,
      deletedTaskIds: [taskId, "child-1"],
      retainedArtifacts: 0,
    });
    assert.deepEqual(deletedCacheIds, [taskId, "child-1"]);
    assert.equal(
      readBrowserRecentVisits(visitScope).some(
        (visit) => visit.url === "http://127.0.0.1:3000/preview",
      ),
      true,
    );

    // 3) 服务端执行返回 blocked 时不清理缓存与访问记录，并透出明确原因提示。
    const notices: string[] = [];
    recordBrowserVisit(visitScope, {
      url: "http://127.0.0.1:3000/still-kept",
      title: "Kept",
      faviconUrl: null,
      lastVisitedAt: 100,
    });
    const execBlockedResult = await deleteSingleArchivedTask({
      task: { taskId, workspacePath },
      taskTitle: "Changed Task",
      intl,
      taskService: {
        previewArchivedTaskDeletion: async () => okPreview,
        permanentlyDeleteArchivedTask: async () => ({
          sessionId: taskId,
          status: "blocked",
          sessionIds: [],
          retainedArtifacts: 0,
          reason: "in-use",
        }),
        deleteTask: async () => {},
      },
      confirmDialog: async (payload) => {
        await payload.prepare?.({
          signal: new AbortController().signal,
          update: () => {},
        });
        return true;
      },
      onDeleted: () => {
        throw new Error("should not remove cache when blocked");
      },
      onNotice: (message) => notices.push(message),
    });
    assert.equal(execBlockedResult.status, "blocked");
    assert.deepEqual(notices, [zhCN["archives.reason.in-use"]!]);
    assert.equal(
      readBrowserRecentVisits(visitScope).some(
        (visit) => visit.url === "http://127.0.0.1:3000/still-kept",
      ),
      true,
    );

    // 4) 缺少新接口的 mock、旧 Host RPC 与旧 CLI v4 RPC Method not found 均优雅降级为旧 deleteTask 并清理缓存；
    // session-data.unavailable 则保持阻止而不误降级。
    const modes = [
      "missing-method",
      "rpc-not-found",
      "v4-preview-not-found",
      "v4-execute-not-found",
    ] as const;
    for (const mode of modes) {
      const legacyId = `${taskId}-${mode}`;
      const legacyDeleted: string[] = [];
      const fallbackCalls: string[] = [];
      const fallbackService =
        mode === "missing-method"
          ? {
              deleteTask: async (params: { taskId: string }) => {
                fallbackCalls.push(params.taskId);
              },
            }
          : mode === "rpc-not-found"
            ? {
                previewArchivedTaskDeletion: async () => {
                  throw new Error("Method not found: previewArchivedTaskDeletion");
                },
                permanentlyDeleteArchivedTask: async () => {
                  throw new Error("Method not found: permanentlyDeleteArchivedTask");
                },
                deleteTask: async (params: { taskId: string }) => {
                  fallbackCalls.push(params.taskId);
                },
              }
            : mode === "v4-preview-not-found"
              ? {
                  previewArchivedTaskDeletion: async () => {
                    throw new Error("Method not found: v4/storage/sessionData/deletionPreview");
                  },
                  permanentlyDeleteArchivedTask: async () => {
                    throw new Error("Method not found: v4/storage/sessionData/deletionExecute");
                  },
                  deleteTask: async (params: { taskId: string }) => {
                    fallbackCalls.push(params.taskId);
                  },
                }
              : {
                  previewArchivedTaskDeletion: async () => ({
                    ...okPreview,
                    sessionIds: [legacyId],
                  }),
                  permanentlyDeleteArchivedTask: async () => {
                    throw new Error("Method not found: v4/storage/sessionData/deletionExecute");
                  },
                  deleteTask: async (params: { taskId: string }) => {
                    fallbackCalls.push(params.taskId);
                  },
                };

      const fallbackResult = await deleteSingleArchivedTask({
        task: { taskId: legacyId, workspacePath },
        taskTitle: "Legacy Task",
        intl,
        taskService: fallbackService,
        confirmDialog: async (payload) => {
          let disabled = payload.confirmDisabled;
          await payload.prepare?.({
            signal: new AbortController().signal,
            update: (patch) => {
              if (patch.confirmDisabled !== undefined) disabled = patch.confirmDisabled;
            },
          });
          assert.notEqual(disabled, true);
          return true;
        },
        onDeleted: (target) => legacyDeleted.push(target.taskId),
      });
      assert.deepEqual(fallbackCalls, [legacyId]);
      assert.deepEqual(legacyDeleted, [legacyId]);
      assert.equal(fallbackResult.status, "deleted");
    }

    const unavailableNotices: string[] = [];
    const unavailableResult = await deleteSingleArchivedTask({
      task: { taskId: `${taskId}-unavailable`, workspacePath },
      taskTitle: "Unavailable Task",
      intl,
      taskService: {
        previewArchivedTaskDeletion: async () => {
          throw new Error("session-data.unavailable");
        },
        permanentlyDeleteArchivedTask: async () => {
          throw new Error("should not execute");
        },
        deleteTask: async () => {
          throw new Error("session-data.unavailable must not fallback to deleteTask");
        },
      },
      confirmDialog: async (payload) => {
        let disabled = payload.confirmDisabled;
        await payload.prepare?.({
          signal: new AbortController().signal,
          update: (patch) => {
            if (patch.confirmDisabled !== undefined) disabled = patch.confirmDisabled;
          },
        });
        assert.equal(disabled, true);
        return true;
      },
      onDeleted: () => {
        throw new Error("should not delete");
      },
      onNotice: (message) => unavailableNotices.push(message),
    });
    assert.deepEqual(unavailableResult, {
      status: "blocked",
      reason: "unavailable",
      message: zhCN["archives.reason.unavailable"]!,
    });
    assert.deepEqual(unavailableNotices, [zhCN["archives.reason.unavailable"]!]);
  } finally {
    await clearBrowserRecentVisits();
  }
});

test("en-US、ja-JP、ko-KR 的本周第一天为周日，zh-CN、ru-RU 为周一", () => {
  // 2026-11-25 为周三；2026-11-21 之前（例如 2026-11-15 周日已跨过周起始边界，改用 2026-11-22 周日且 daysAgo > 3 需测周四 2026-11-26）
  // 2026-11-26 为周四（本地时间 12:00），2026-11-22 为周日（距今 4 天，越过 daysAgo<=3，直接落入本周/上周判断）。
  const thursdayNow = new Date(2026, 10, 26, 12, 0, 0).getTime();
  const sundayTarget = new Date(2026, 10, 22, 12, 0, 0).getTime();
  const item = { createdAt: sundayTarget, updatedAt: sundayTarget };

  for (const locale of ["en-US", "ja-JP", "ko-KR"] as const) {
    const groups = groupTaskTimelineItems([item], {
      sortBy: "updated",
      now: thursdayNow,
      locale,
    });
    assert.equal(groups[0]?.label.kind, "thisWeek", `${locale} 周日应属于本周`);
  }
  for (const locale of ["zh-CN", "ru-RU"] as const) {
    const groups = groupTaskTimelineItems([item], {
      sortBy: "updated",
      now: thursdayNow,
      locale,
    });
    assert.equal(groups[0]?.label.kind, "lastWeek", `${locale} 周日应属于上周`);
  }

  const formatWithCapture = (messages: Record<string, string>) => {
    const ids: string[] = [];
    const base = createIntl(messages);
    return {
      ids,
      formatMessage: (descriptor: { id: string }, values?: Record<string, string | number>) => {
        ids.push(descriptor.id);
        return base.formatMessage(descriptor, values);
      },
    };
  };

  for (const locale of ["en-US", "ja-JP", "ko-KR"] as const) {
    const capture = formatWithCapture(enUS);
    const out = formatMemoryUpdatedAt({
      formatMessage: capture.formatMessage,
      locale,
      now: thursdayNow,
      updatedAt: sundayTarget,
    });
    assert.ok(
      capture.ids.includes("settings.memory.viewer.updated.weekday"),
      `${locale} 周日应走 weekday 分支，实际: ${capture.ids.join(",")} (${out})`,
    );
  }
  for (const locale of ["zh-CN", "ru-RU"] as const) {
    const capture = formatWithCapture(zhCN);
    const out = formatMemoryUpdatedAt({
      formatMessage: capture.formatMessage,
      locale,
      now: thursdayNow,
      updatedAt: sundayTarget,
    });
    assert.ok(
      capture.ids.includes("settings.memory.viewer.updated.date"),
      `${locale} 周日应走 date 分支，实际: ${capture.ids.join(",")} (${out})`,
    );
    if (locale === "zh-CN") {
      assert.equal(out, "11 月 22 日 12:00");
    }
  }
});

test("UsageGroup 仅对插件分类渲染 groupLabel，非插件任务不误显次级标签", () => {
  const html = renderToStaticMarkup(
    createElement(UsageGroup, {
      group: {
        category: "task",
        processCount: 2,
        cpuPercent: 5,
        memoryBytes: 2048,
        hasUnsampled: false,
        processes: [
          {
            pid: 101,
            name: "task-worker",
            category: "task",
            groupLabel: "should-not-render",
            cpuPercent: 3,
            memoryBytes: 1024,
            sampled: true,
          },
          {
            pid: 102,
            name: "plugin-worker",
            category: "builtin-plugin",
            groupLabel: "plugin-group-visible",
            cpuPercent: 2,
            memoryBytes: 1024,
            sampled: true,
          },
        ],
      },
      metric: "cpu",
      title: "Tasks",
      expanded: true,
      onToggle: () => {},
      emptyText: "Empty",
      samplingText: "Sampling",
      columns: { process: "Process", pid: "PID", cpu: "CPU", memory: "Memory" },
    }),
  );
  assert.doesNotMatch(html, /should-not-render/u);
  assert.match(html, /plugin-group-visible/u);
});

test("useComposerEditMode、conversationTurnRenderUnit 与 WorkspaceArchivedTasksFlatSection 契约对齐", async () => {
  const [editModeSource, selectorSource, typesSource, archivedSectionSource] = await Promise.all([
    readFile(join(UI_SRC_DIR, "composer-edit-mode/useComposerEditMode.ts"), "utf8"),
    readFile(join(UI_SRC_DIR, "v4/conversationTurnRenderUnitSelector.ts"), "utf8"),
    readFile(join(UI_SRC_DIR, "v4/conversationTurnRenderUnitTypes.ts"), "utf8"),
    readFile(join(UI_SRC_DIR, "WorkspaceArchivedTasksFlatSection.tsx"), "utf8"),
  ]);

  assert.match(
    editModeSource,
    /lockConfirmed:\s*latest\?\.editLock\?\.editorId\s*===\s*confirmedEditorId/u,
  );
  assert.match(selectorSource, /@\/plugin-ui\/domain\/pluginUiRowPolicy\.js/u);
  assert.doesNotMatch(selectorSource, /@\/plugin-ui\/index\.js/u);
  assert.match(typesSource, /@\/plugin-ui\/domain\/pluginUiRowPolicy\.js/u);
  assert.doesNotMatch(typesSource, /@\/plugin-ui\/index\.js/u);
  assert.match(
    archivedSectionSource,
    /deleteSingleArchivedTask\([\s\S]*?\.catch\([\s\S]*?toast\(intl\.formatMessage\(\{\s*id:\s*"archives\.reason\.unavailable"\s*\}\),\s*\{\s*variant:\s*"warning",\s*\}\)/u,
  );
});

test("ComposerEditBar 在提交等待期间禁用取消按钮", async () => {
  const { ComposerEditBar } = await import("../src/composer-edit-mode/ComposerEditBar.js");
  const { TCodeIntlProvider } = await import("../src/i18n/IntlProvider.js");
  const { TooltipProvider } = await import("../src/components/ui/tooltip.js");
  const renderBar = (submitting: boolean) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(
          TCodeIntlProvider,
          { initialLocale: "zh-CN" },
          createElement(ComposerEditBar, {
            target: { kind: "userQuery", rowId: 1, entityId: "entity-1" },
            invalidReason: null,
            submitting,
            onRewindWorkspace: () => {},
            onCancel: () => {},
          }),
        ),
      ),
    );
  const submittingButton = renderBar(true).match(
    /<button[^>]*data-testid="v4-composer-edit-cancel"[^>]*>/u,
  )?.[0];
  assert.ok(submittingButton);
  assert.match(submittingButton, /\bdisabled=""/u);
  const idleButton = renderBar(false).match(
    /<button[^>]*data-testid="v4-composer-edit-cancel"[^>]*>/u,
  )?.[0];
  assert.ok(idleButton);
  assert.doesNotMatch(idleButton, /\bdisabled=""/u);
});
