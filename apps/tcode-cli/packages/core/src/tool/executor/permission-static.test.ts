import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PermissionService, type PermissionToolCapability } from "../../permission/service.js";
import type { ToolEntry } from "../types.js";
import { checkStaticToolPermission } from "./permission-static.js";
import type { ToolExecutorDeps } from "./types.js";

const EDIT_PERMISSION = {
  permission: "edit",
  reason: "Write creates or overwrites files",
  riskLevel: "medium",
  sideEffectScope: "workspace",
  needsApproval: true,
  patternSources: ["path"],
  denyPriority: "beforeAsk",
} satisfies PermissionToolCapability["permission"];

function writeEntry(): ToolEntry {
  return {
    metadata: {
      name: "Write",
      readOnly: false,
      destructive: false,
      sideEffectScope: "workspace",
      riskLevel: "medium",
      needsApproval: true,
    },
    permission: EDIT_PERMISSION,
  } as unknown as ToolEntry;
}

function staticDecision(input: {
  workingDirectory: string;
  workspaceRoot: string;
  additionalDirectories: string[];
  filePath: string;
}) {
  const deps = {
    permissionService: new PermissionService(),
    getMode: () => "edit",
    getWorkingDirectory: () => input.workingDirectory,
    getWorkspaceRoot: () => input.workspaceRoot,
    getAdditionalDirectories: () => input.additionalDirectories,
  } as unknown as ToolExecutorDeps;
  return checkStaticToolPermission(deps, {
    context: {
      workingDirectory: input.workingDirectory,
      workspaceRoot: input.workspaceRoot,
    },
    entry: writeEntry(),
    executionInput: { file_path: input.filePath, content: "x" },
    mode: "edit",
    projectRules: null,
    toolName: "Write",
  }).decision;
}

test("静态权限判定传递工作区根目录与附加目录，edit 模式不误拦截范围内的合法编辑", () => {
  const workspaceRoot = join(tmpdir(), "tcode-static-permission", "workspace", "project");
  const workingDirectory = join(workspaceRoot, "packages", "app");
  const extraDirectory = join(tmpdir(), "tcode-static-permission", "shared");

  const rootTarget = staticDecision({
    workingDirectory,
    workspaceRoot,
    additionalDirectories: [extraDirectory],
    filePath: join(workspaceRoot, "README.md"),
  });
  assert.equal(rootTarget.decision, "allow");
  assert.equal(rootTarget.ruleId, "mode.edit.fileEdit");

  const extraTarget = staticDecision({
    workingDirectory,
    workspaceRoot,
    additionalDirectories: [extraDirectory],
    filePath: join(extraDirectory, "notes.txt"),
  });
  assert.equal(extraTarget.decision, "allow");
  assert.equal(extraTarget.ruleId, "mode.edit.fileEdit");

  const outsideTarget = staticDecision({
    workingDirectory,
    workspaceRoot,
    additionalDirectories: [extraDirectory],
    filePath: join(tmpdir(), "tcode-static-permission", "other", "notes.txt"),
  });
  assert.equal(outsideTarget.decision, "ask");
  assert.equal(outsideTarget.ruleId, "mode.build.sideEffect");
});
