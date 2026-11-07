import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, rmdir, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  areEditTargetsWithinScope,
  collectEditTargetPaths,
  findEditTargetsEscapingByLink,
} from "./edit-scope.js";
import { PermissionService, type PermissionToolCapability } from "./service.js";

const POSIX_SCOPE = {
  platform: "linux" as const,
  workingDirectory: "/ws/app",
  workspaceRoot: "/ws",
  additionalDirectories: ["/data/shared"],
};

const WIN32_SCOPE = {
  platform: "win32" as const,
  workingDirectory: "C:\\ws\\app",
  workspaceRoot: "C:\\ws",
  additionalDirectories: ["D:\\shared"],
};

function write(filePath: string) {
  return { toolName: "Write", input: { file_path: filePath, content: "x" } };
}

test("posix：工作区与附加目录内的目标在范围内", () => {
  for (const filePath of [
    "src/a.ts",
    "../b.txt",
    "/ws/app/src/a.ts",
    "/ws/..foo/x.txt",
    "/data/shared/x.txt",
  ]) {
    assert.equal(areEditTargetsWithinScope({ ...POSIX_SCOPE, ...write(filePath) }), true, filePath);
  }
});

test("posix：穿越、同前缀兄弟目录和系统目录不在范围内", () => {
  for (const filePath of [
    "../../outside.txt",
    "/ws-other/x.txt",
    "/etc/passwd",
    "/ws/app/../../etc/passwd",
    "/data/shared-other/x.txt",
  ]) {
    assert.equal(
      areEditTargetsWithinScope({ ...POSIX_SCOPE, ...write(filePath) }),
      false,
      filePath,
    );
  }
});

test("win32：盘符、大小写、正反斜杠按 Windows 语义判断", () => {
  for (const filePath of [
    "C:\\ws\\a.txt",
    "c:\\WS\\sub\\a.txt",
    "C:/ws/a.txt",
    "sub\\a.txt",
    "D:\\shared\\a.txt",
  ]) {
    assert.equal(areEditTargetsWithinScope({ ...WIN32_SCOPE, ...write(filePath) }), true, filePath);
  }
  for (const filePath of [
    "D:\\ws\\a.txt",
    "\\\\server\\share\\ws\\a.txt",
    "C:\\ws\\..\\other\\a.txt",
    "C:\\ws-other\\a.txt",
    "..\\..\\a.txt",
    "/c/ws/a.txt",
  ]) {
    assert.equal(
      areEditTargetsWithinScope({ ...WIN32_SCOPE, ...write(filePath) }),
      false,
      filePath,
    );
  }
});

test("缺少路径、没有工作区根目录或工具不在编辑范围时不放行", () => {
  assert.equal(
    areEditTargetsWithinScope({ ...POSIX_SCOPE, toolName: "Write", input: { content: "x" } }),
    false,
  );
  assert.equal(
    areEditTargetsWithinScope({
      platform: "linux",
      toolName: "Write",
      input: { file_path: "/ws/a.txt" },
    }),
    false,
  );
  assert.equal(
    areEditTargetsWithinScope({
      ...POSIX_SCOPE,
      toolName: "Bash",
      input: { command: "echo hi" },
    }),
    false,
  );
});

test("ApplyPatch 的全部目标和重命名目标都要在范围内", () => {
  const inside = [
    "*** Begin Patch",
    "*** Update File: src/a.ts",
    "@@",
    "-old",
    "+new",
    "*** Add File: src/b.ts",
    "+content",
    "*** End Patch",
  ].join("\n");
  const addOutside = [
    "*** Begin Patch",
    "*** Update File: src/a.ts",
    "@@",
    "-old",
    "+new",
    "*** Add File: ../../outside.txt",
    "+content",
    "*** End Patch",
  ].join("\n");
  const moveOutside = [
    "*** Begin Patch",
    "*** Update File: src/a.ts",
    "*** Move to: /etc/moved.ts",
    "@@",
    "-old",
    "+new",
    "*** End Patch",
  ].join("\n");

  assert.deepEqual(collectEditTargetPaths("ApplyPatch", { patch_text: inside }), [
    "src/a.ts",
    "src/b.ts",
  ]);
  assert.equal(
    areEditTargetsWithinScope({
      ...POSIX_SCOPE,
      toolName: "ApplyPatch",
      input: { patch_text: inside },
    }),
    true,
  );
  assert.equal(
    areEditTargetsWithinScope({
      ...POSIX_SCOPE,
      toolName: "ApplyPatch",
      input: { patch_text: addOutside },
    }),
    false,
  );
  assert.equal(
    areEditTargetsWithinScope({
      ...POSIX_SCOPE,
      toolName: "ApplyPatch",
      input: { patch_text: moveOutside },
    }),
    false,
  );
  assert.equal(
    areEditTargetsWithinScope({
      ...POSIX_SCOPE,
      toolName: "ApplyPatch",
      input: { patch_text: "不是补丁" },
    }),
    false,
  );
});

// Write/Edit/ApplyPatch 的工具声明：permission 名为 edit，副作用范围 workspace，需要审批。
const EDIT_TOOL_CAPABILITY: PermissionToolCapability = {
  readOnly: false,
  destructive: false,
  sideEffectScope: "workspace",
  riskLevel: "medium",
  needsApproval: true,
  permission: {
    permission: "edit",
    reason: "Write creates or overwrites files",
    riskLevel: "medium",
    sideEffectScope: "workspace",
    needsApproval: true,
    patternSources: ["path"],
    denyPriority: "beforeAsk",
  },
};

function checkEditMode(filePath: string, workspaceRoot: string, additional: string[] = []) {
  return new PermissionService().checkPermission(
    {
      toolName: "Write",
      input: { file_path: filePath, content: "x" },
      riskLevel: "medium",
      mode: "edit",
      workingDirectory: workspaceRoot,
      workspaceRoot,
      additionalDirectories: additional,
    },
    EDIT_TOOL_CAPABILITY,
  );
}

test("帮我批准：工作区内写入自动放行，工作区外回到常规确认", () => {
  const root = join(tmpdir(), "tcode-edit-scope-service", "ws");
  const extra = join(tmpdir(), "tcode-edit-scope-service", "extra");
  const outside = join(tmpdir(), "tcode-edit-scope-service", "elsewhere", "a.txt");

  const inside = checkEditMode(join(root, "src", "a.txt"), root);
  assert.equal(inside.decision, "allow");
  assert.equal(inside.ruleId, "mode.edit.fileEdit");

  const relative = checkEditMode("src/a.txt", root);
  assert.equal(relative.ruleId, "mode.edit.fileEdit");

  const additional = checkEditMode(join(extra, "a.txt"), root, [extra]);
  assert.equal(additional.ruleId, "mode.edit.fileEdit");

  const escaped = checkEditMode(outside, root, [extra]);
  assert.equal(escaped.decision, "ask");
  assert.equal(escaped.ruleId, "mode.build.sideEffect");

  const traversal = checkEditMode(join("..", "elsewhere", "a.txt"), root);
  assert.equal(traversal.decision, "ask");
  assert.equal(traversal.ruleId, "mode.build.sideEffect");
});

test("帮我批准：没有工作目录信息时不放行写入", () => {
  const decision = new PermissionService().checkPermission(
    {
      toolName: "Write",
      input: { file_path: join(tmpdir(), "a.txt"), content: "x" },
      riskLevel: "medium",
      mode: "edit",
    },
    EDIT_TOOL_CAPABILITY,
  );
  assert.equal(decision.decision, "ask");
  assert.equal(decision.ruleId, "mode.build.sideEffect");
});

test("工作流草稿目录与 build 模式的既有判定不变", () => {
  const root = join(tmpdir(), "tcode-edit-scope-draft", "ws");
  const draft = new PermissionService().checkPermission(
    {
      toolName: "Write",
      input: { file_path: join(root, ".tcode", "workflow-drafts", "demo.ts"), content: "x" },
      riskLevel: "medium",
      mode: "build",
      workingDirectory: root,
      workspaceRoot: root,
    },
    EDIT_TOOL_CAPABILITY,
  );
  assert.equal(draft.decision, "allow");
  assert.equal(draft.ruleId, "tool.workflowDraft.preapproved");

  const build = new PermissionService().checkPermission(
    {
      toolName: "Write",
      input: { file_path: join(root, "a.txt"), content: "x" },
      riskLevel: "medium",
      mode: "build",
      workingDirectory: root,
      workspaceRoot: root,
    },
    EDIT_TOOL_CAPABILITY,
  );
  assert.equal(build.decision, "ask");
  assert.equal(build.ruleId, "mode.build.sideEffect");
});

test("链接或目录联接指向范围外时识别为逃逸，不存在的新目录按词法位置判断", async () => {
  const base = await mkdtemp(join(tmpdir(), "tcode-edit-scope-link-"));
  const workspace = join(base, "ws");
  const outside = join(base, "outside");
  const link = join(workspace, "link");
  await mkdir(join(workspace, "real"), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(workspace, "real", "keep.txt"), "keep");
  await symlink(outside, link, "junction");

  try {
    const base_ = { workingDirectory: workspace, workspaceRoot: workspace };

    // 经由链接写入：词法上在工作区内，真实位置在范围外。
    const viaLink = await findEditTargetsEscapingByLink({
      ...base_,
      toolName: "Write",
      input: { file_path: join(link, "evil.txt"), content: "x" },
    });
    assert.deepEqual(viaLink, [join(link, "evil.txt")]);

    // 工作区内真实目录里的已有文件与不存在的新子目录都在范围内。
    const real = await findEditTargetsEscapingByLink({
      ...base_,
      toolName: "Write",
      input: { file_path: join(workspace, "real", "keep.txt"), content: "x" },
    });
    assert.deepEqual(real, []);

    const fresh = await findEditTargetsEscapingByLink({
      ...base_,
      toolName: "Write",
      input: { file_path: join(workspace, "new", "deep", "a.txt"), content: "x" },
    });
    assert.deepEqual(fresh, []);

    // 链接目标被登记为附加目录时，经链接写入属于范围内。
    const allowedLink = await findEditTargetsEscapingByLink({
      ...base_,
      additionalDirectories: [outside],
      toolName: "Write",
      input: { file_path: join(link, "ok.txt"), content: "x" },
    });
    assert.deepEqual(allowedLink, []);
  } finally {
    // 先移除目录联接本身，避免递归清理时触达联接指向的目录。
    await unlink(link).catch(async () => rmdir(link));
    await rm(base, { recursive: true, force: true });
  }
});
