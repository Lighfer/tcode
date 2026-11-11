import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TCODE_AGENT_PROVIDER } from "@tcode/shared";
import { createProjectStack, type ProjectStack } from "./fixtures/projectStack.js";

async function withProjectStack(
  run: (context: { root: string; stack: ProjectStack }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "tcode-session-project-name-"));
  const stack = createProjectStack(root);
  try {
    await run({ root, stack });
  } finally {
    stack.close();
    await rm(root, { recursive: true, force: true });
  }
}

test("首发预留归属于项目时，按任务返回项目名", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "demo-app");
    await mkdir(directory);
    const project = await stack.service.saveProject({ roots: [directory], name: "智能文档解析" });
    const repository = await stack.storage.repository();
    const task = { workspacePath: directory, taskId: "session-reserved" };

    repository.reserveCreatedTask({ task, projectId: project.id });

    const directories = repository.resolveSessionDirectories(task);
    assert.equal(directories.projectId, project.id);
    assert.equal(directories.projectName, "智能文档解析");
  });
});

test("首发预留为未归类时项目名为空，不回退到按目录匹配项目", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "loose");
    await mkdir(directory);
    // 目录恰好属于某个项目，但这条会话由用户明确创建在项目之外。
    await stack.service.saveProject({ roots: [directory], name: "同目录项目" });
    const repository = await stack.storage.repository();
    const task = { workspacePath: directory, taskId: "session-unassigned" };

    repository.reserveCreatedTask({ task, projectId: null });

    const directories = repository.resolveSessionDirectories(task);
    assert.equal(directories.projectId, null);
    assert.equal(directories.projectName, null);
  });
});

test("不存在的任务项目名为空", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const repository = await stack.storage.repository();

    const directories = repository.resolveSessionDirectories({
      workspacePath: join(root, "nowhere"),
      taskId: "unknown-session",
    });

    assert.equal(directories.projectName, null);
  });
});

test("项目改名后，同一任务返回新名称", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "rename");
    await mkdir(directory);
    const project = await stack.service.saveProject({ roots: [directory], name: "旧名称" });
    const repository = await stack.storage.repository();
    const task = { workspacePath: directory, taskId: "session-rename" };
    repository.reserveCreatedTask({ task, projectId: project.id });

    await stack.service.saveProject({ id: project.id, name: "新名称" });

    assert.equal(repository.resolveSessionDirectories(task).projectName, "新名称");
  });
});

test("任务移动到另一个项目后，返回新项目的名称", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const first = join(root, "first");
    const second = join(root, "second");
    await mkdir(first);
    await mkdir(second);
    const source = await stack.service.saveProject({ roots: [first], name: "来源项目" });
    const target = await stack.service.saveProject({ roots: [first, second], name: "目标项目" });
    const repository = await stack.storage.repository();
    const task = { workspacePath: first, taskId: "session-move" };
    repository.reserveCreatedTask({ task, projectId: source.id });
    // 与线上一致：会话创建后由任务索引写入任务行，并沿用首发预留的归属。
    await stack.taskIndex.syncTaskMeta({
      meta: {
        taskId: task.taskId,
        traceId: "trace-session-move",
        workspacePath: task.workspacePath,
        title: "移动前的会话",
        mode: "build",
        provider: TCODE_AGENT_PROVIDER,
        createdAt: 1,
        updatedAt: 2,
      },
    });
    assert.equal(repository.resolveSessionDirectories(task).projectName, "来源项目");

    repository.moveTask({ task, projectId: target.id });

    assert.equal(repository.resolveSessionDirectories(task).projectName, "目标项目");
  });
});

test("项目被删除（仅隐藏）后，会话仍属于该项目，返回原名称", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "soft-deleted");
    await mkdir(directory);
    const project = await stack.service.saveProject({ roots: [directory], name: "已隐藏项目" });
    const repository = await stack.storage.repository();
    const task = { workspacePath: directory, taskId: "session-soft-deleted" };
    repository.reserveCreatedTask({ task, projectId: project.id });

    repository.deleteProject(project.id);

    assert.equal(repository.resolveSessionDirectories(task).projectName, "已隐藏项目");
  });
});
