import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import {
  ApplyPatchErrorCode,
  ApplyPatchOutputSchema,
  createFileSystemError,
  type ApplyPatchOutput,
  type FileSystemPort,
} from "@tcode/contracts";
import { applyPatchHandler, applyPatchToolEntry } from "./apply-patch.js";

const WORKSPACE_ROOT = resolve("/ws-apply-patch-test");

/** 路径统一按工作区根解析，和 handler 里的 resolveWorkspacePath 保持一致。 */
function abs(relativePath: string): string {
  return resolve(WORKSPACE_ROOT, relativePath);
}

/**
 * 内存文件系统：只实现 ApplyPatch 用到的 stat、读、写、删，并记录写入与删除顺序，
 * 用来断言被拒绝的补丁没有写任何文件。
 */
function createMemoryFileSystem(initial: Record<string, string>) {
  const files = new Map<string, string>(
    Object.entries(initial).map(([path, content]) => [abs(path), content]),
  );
  const writes: string[] = [];
  const removes: string[] = [];
  const notFound = (path: string) =>
    createFileSystemError({ code: "not_found", path, message: `not found: ${path}` });

  const port = {
    async stat({ path }: { path: string }) {
      const content = files.get(path);
      if (content === undefined) throw notFound(path);
      return { path, kind: "file", sizeBytes: content.length };
    },
    async readTextFile({ path }: { path: string }) {
      const content = files.get(path);
      if (content === undefined) throw notFound(path);
      return {
        path,
        content,
        encoding: "utf8",
        lineEndings: "LF",
        bytesRead: content.length,
        sizeBytes: content.length,
        truncated: false,
        revision: { id: `revision:${path}` },
      };
    },
    async writeTextFile({ path, content }: { path: string; content: string }) {
      files.set(path, content);
      writes.push(path);
      return { path, bytesWritten: content.length };
    },
    async removeFile({ path, missingOk }: { path: string; missingOk?: boolean }) {
      const existed = files.delete(path);
      if (!existed && !missingOk) throw notFound(path);
      removes.push(path);
      return { path, removed: existed };
    },
  } as unknown as FileSystemPort;

  return { files, port, removes, writes };
}

function createContext(port: FileSystemPort): Parameters<typeof applyPatchHandler>[1] {
  return {
    toolCallId: "call_apply_patch_test",
    traceId: "trace_apply_patch_test",
    sessionId: "session_apply_patch_test",
    abortSignal: new AbortController().signal,
    fileSystemPort: port,
    workingDirectory: WORKSPACE_ROOT,
    workspaceRoot: WORKSPACE_ROOT,
  } as unknown as Parameters<typeof applyPatchHandler>[1];
}

async function runPatch(port: FileSystemPort, patchText: string): Promise<ApplyPatchOutput> {
  const output = await applyPatchHandler({ patch_text: patchText }, createContext(port));
  return ApplyPatchOutputSchema.parse(output);
}

function patchOf(...sections: string[]): string {
  return ["*** Begin Patch", ...sections, "*** End Patch"].join("\n");
}

/** 断言 handler 以指定的 ApplyPatch 错误码拒绝，且错误信息里带着相关路径。 */
async function assertRejected(
  port: FileSystemPort,
  patchText: string,
  code: string,
  messagePart: string,
) {
  await assert.rejects(
    () => applyPatchHandler({ patch_text: patchText }, createContext(port)),
    (error: unknown) => {
      const coreError = error as { context?: { code?: string }; message: string };
      assert.equal(coreError.context?.code, code, `错误码不符，实际信息：${coreError.message}`);
      assert.ok(
        coreError.message.includes(messagePart),
        `错误信息应包含 ${messagePart}，实际：${coreError.message}`,
      );
      return true;
    },
  );
}

test("每个文件项带变更前后内容：新增前为 null、删除后为 null、移动记录源与目标", async () => {
  const fs = createMemoryFileSystem({
    "update.txt": "one\ntwo\nthree\n",
    "gone.txt": "bye\n",
    "from.txt": "alpha\nbeta\n",
  });

  const output = await runPatch(
    fs.port,
    patchOf(
      "*** Add File: created.txt",
      "+hello",
      "+world",
      "*** Update File: update.txt",
      "@@",
      " one",
      "-two",
      "+TWO",
      " three",
      "*** Delete File: gone.txt",
      "*** Update File: from.txt",
      "*** Move to: to.txt",
      "@@",
      " alpha",
      "-beta",
      "+BETA",
    ),
  );

  const byPath = new Map(output.files.map((file) => [file.filePath, file]));

  const created = byPath.get(abs("created.txt"));
  assert.equal(created?.type, "add");
  assert.equal(created?.originalFile, null);
  assert.equal(created?.content, fs.files.get(abs("created.txt")));

  const updated = byPath.get(abs("update.txt"));
  assert.equal(updated?.type, "update");
  assert.equal(updated?.originalFile, "one\ntwo\nthree\n");
  assert.equal(updated?.content, "one\nTWO\nthree\n");

  const deleted = byPath.get(abs("gone.txt"));
  assert.equal(deleted?.type, "delete");
  assert.equal(deleted?.originalFile, "bye\n");
  assert.equal(deleted?.content, null);

  const moved = byPath.get(abs("from.txt"));
  assert.equal(moved?.type, "move");
  assert.equal(moved?.movePath, abs("to.txt"));
  assert.equal(moved?.originalFile, "alpha\nbeta\n");
  assert.equal(moved?.content, "alpha\nBETA\n");
  assert.equal(fs.files.get(abs("to.txt")), "alpha\nBETA\n", "目标文件必须真的写成了 content");
  assert.equal(fs.files.has(abs("from.txt")), false, "移动后源文件必须被删除");
});

test("模型可见的结果仍然只有摘要文本，不带文件内容", async () => {
  const fs = createMemoryFileSystem({ "a.txt": "x\n" });
  const output = await runPatch(
    fs.port,
    patchOf("*** Update File: a.txt", "@@", "-x", "+secret-new-content"),
  );

  const modelContent = applyPatchToolEntry.formatModelContent?.(output) ?? "";

  assert.match(String(modelContent), /^Patch applied successfully\./);
  assert.ok(!String(modelContent).includes("secret-new-content"));
});

test("同一个文件在一次补丁里出现多次时，写入任何文件之前就被拒绝", async () => {
  const fs = createMemoryFileSystem({ "a.txt": "1\n2\n3\n", "b.txt": "b\n" });

  await assertRejected(
    fs.port,
    patchOf(
      "*** Update File: b.txt",
      "@@",
      "-b",
      "+B",
      "*** Update File: a.txt",
      "@@",
      "-1",
      "+one",
      "*** Update File: a.txt",
      "@@",
      "-3",
      "+three",
    ),
    ApplyPatchErrorCode.INVALID_PATCH,
    abs("a.txt"),
  );

  assert.deepEqual(fs.writes, [], "被拒绝的补丁不能写任何文件，包括排在前面的 b.txt");
  assert.deepEqual(fs.removes, []);
});

test("移动的目标同时是同一补丁里的删除对象时按重复路径拒绝", async () => {
  const fs = createMemoryFileSystem({ "from.txt": "f\n", "to.txt": "t\n" });

  await assertRejected(
    fs.port,
    patchOf(
      "*** Delete File: to.txt",
      "*** Update File: from.txt",
      "*** Move to: to.txt",
      "@@",
      "-f",
      "+F",
    ),
    ApplyPatchErrorCode.INVALID_PATCH,
    abs("to.txt"),
  );

  assert.deepEqual(fs.writes, []);
  assert.deepEqual(fs.removes, []);
});

test("移动目标已存在时拒绝，源文件与目标文件都保持原样", async () => {
  const fs = createMemoryFileSystem({ "from.txt": "f\n", "to.txt": "keep me\n" });

  await assertRejected(
    fs.port,
    patchOf("*** Update File: from.txt", "*** Move to: to.txt", "@@", "-f", "+F"),
    ApplyPatchErrorCode.FILE_EXISTS,
    abs("to.txt"),
  );

  assert.equal(fs.files.get(abs("to.txt")), "keep me\n");
  assert.equal(fs.files.get(abs("from.txt")), "f\n");
  assert.deepEqual(fs.writes, []);
});
