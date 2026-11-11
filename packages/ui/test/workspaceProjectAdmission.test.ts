import assert from "node:assert/strict";
import test from "node:test";
import type { IProjectService } from "@tcode/services";
import {
  admitWorkspaceProject,
  shouldAdmitInitialWorkspace,
} from "../src/root/workspaceProjectAdmission.js";

/** 与 `--open-workspace` 冷启动一致的输入：桌面端、project 用途、无 identity 与 taskId、非刷新。 */
const explicitOpenInput = {
  isDesktop: true,
  initialWorkspaceAbsPath: "D:\\work\\demo",
  initialWorkspacePurpose: "project" as const,
  isRendererReload: false,
};

test("冷启动目录入口：只有显式打开目录的启动才做项目接纳", () => {
  assert.equal(shouldAdmitInitialWorkspace(explicitOpenInput), true);
});

test("冷启动目录入口：首次启动的 conversation 主目录不新建项目", () => {
  assert.equal(
    shouldAdmitInitialWorkspace({ ...explicitOpenInput, initialWorkspacePurpose: "conversation" }),
    false,
  );
});

test("冷启动目录入口：远端工作区、带 taskId 的启动和 Renderer 刷新保持原路径", () => {
  assert.equal(
    shouldAdmitInitialWorkspace({ ...explicitOpenInput, initialWorkspaceIdentity: "ssh://host" }),
    false,
  );
  assert.equal(
    shouldAdmitInitialWorkspace({ ...explicitOpenInput, initialTaskId: "task-1" }),
    false,
  );
  assert.equal(
    shouldAdmitInitialWorkspace({ ...explicitOpenInput, isRendererReload: true }),
    false,
  );
});

test("冷启动目录入口：非桌面端或没有目录时不接纳", () => {
  assert.equal(shouldAdmitInitialWorkspace({ ...explicitOpenInput, isDesktop: false }), false);
  assert.equal(
    shouldAdmitInitialWorkspace({ ...explicitOpenInput, initialWorkspaceAbsPath: undefined }),
    false,
  );
  assert.equal(
    shouldAdmitInitialWorkspace({ ...explicitOpenInput, initialWorkspaceAbsPath: "" }),
    false,
  );
});

test("项目接纳：向项目服务发出单目录的 reuseExistingRoot 请求并返回项目 ID", async () => {
  const calls: unknown[] = [];
  const projects = {
    async saveProject(input: unknown) {
      calls.push(input);
      return { id: "project-1" };
    },
  } as unknown as Pick<IProjectService, "saveProject">;

  const projectId = await admitWorkspaceProject(projects, "D:\\work\\demo");

  assert.equal(projectId, "project-1");
  assert.deepEqual(calls, [{ roots: ["D:\\work\\demo"], reuseExistingRoot: true }]);
});

test("项目接纳：同一目录属于多个项目时返回 null，不擅选项目", async () => {
  const projects = {
    async saveProject() {
      throw new Error("project.ambiguous-existing-root");
    },
  } as unknown as Pick<IProjectService, "saveProject">;

  assert.equal(await admitWorkspaceProject(projects, "D:\\work\\shared"), null);
});

test("项目接纳：其他失败原样抛出，不被当成歧义吞掉", async () => {
  const projects = {
    async saveProject() {
      throw new Error("project.directory-required");
    },
  } as unknown as Pick<IProjectService, "saveProject">;

  await assert.rejects(
    () => admitWorkspaceProject(projects, "D:\\work\\missing"),
    /project\.directory-required/,
  );
});

test("项目接纳：没有项目服务时返回 undefined 且不报错", async () => {
  assert.equal(await admitWorkspaceProject(undefined, "D:\\work\\demo"), undefined);
});
