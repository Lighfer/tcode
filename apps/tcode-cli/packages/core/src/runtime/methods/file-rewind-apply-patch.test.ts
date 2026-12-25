import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import {
  RewindScope,
  SessionEventType,
  createFileSystemError,
  type FileSystemPort,
  type ToolExecutionResult,
} from "@tcode/contracts";
import { applyPatchHandler } from "../../tool/handlers/apply-patch.js";
import {
  getFileMutationCheckpointCandidates,
  stringifyWorkspaceCheckpointArtifact,
} from "../helpers/rewind.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { applyWorkspaceFileRewind, previewWorkspaceFileRewind } from "./file-rewind.js";

const WORKSPACE_ROOT = resolve("/ws-file-rewind-apply-patch-test");
const USER_MESSAGE_ID = "message_user_1";
const SNAPSHOT_REF = "artifact://checkpoint-apply-patch";

function abs(relativePath: string): string {
  return resolve(WORKSPACE_ROOT, relativePath);
}

/** 内存文件系统，覆盖 ApplyPatch 与 rewind 用到的 stat、读、写、删。 */
function createMemoryFileSystem(initial: Record<string, string>) {
  const files = new Map<string, string>(
    Object.entries(initial).map(([path, content]) => [abs(path), content]),
  );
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
      return { path, bytesWritten: content.length };
    },
    async removeFile({ path, missingOk }: { path: string; missingOk?: boolean }) {
      const existed = files.delete(path);
      if (!existed && !missingOk) throw notFound(path);
      return { path, removed: existed };
    },
  } as unknown as FileSystemPort;

  return { files, port };
}

/** 真实执行一次 ApplyPatch，并按运行时同样的路径生成检查点工件和事件，再搭出最小的 rewind 运行时。 */
async function applyPatchAndCheckpoint(
  fs: ReturnType<typeof createMemoryFileSystem>,
  patchText: string,
) {
  const output = await applyPatchHandler({ patch_text: patchText }, {
    toolCallId: "call_apply_patch",
    traceId: "trace_rewind_test",
    sessionId: "session_rewind_test",
    abortSignal: new AbortController().signal,
    fileSystemPort: fs.port,
    workingDirectory: WORKSPACE_ROOT,
    workspaceRoot: WORKSPACE_ROOT,
  } as unknown as Parameters<typeof applyPatchHandler>[1]);

  const candidates = getFileMutationCheckpointCandidates(output);
  assert.ok(candidates.length > 0, "ApplyPatch 的结果必须能生成检查点候选");
  const artifactContent = stringifyWorkspaceCheckpointArtifact(candidates, {
    toolCallId: "call_apply_patch",
    toolName: "ApplyPatch",
  } as unknown as ToolExecutionResult);

  const appended: unknown[] = [];
  const runtime = {
    sessionId: "session_rewind_test",
    workspaceRoot: WORKSPACE_ROOT,
    rootTraceContext: { traceId: "trace_rewind_test" },
    fileSystemPort: fs.port,
    currentTurnFileChanges: new Map(),
    activeTurn: undefined,
    artifactStore: {
      async readToolResultArtifact({ uri }: { uri: string }) {
        assert.equal(uri, SNAPSHOT_REF);
        return { content: artifactContent };
      },
    },
    eventStore: {
      async getEvents() {
        return [
          {
            type: SessionEventType.CheckpointCreated,
            turnId: "turn_1",
            payload: {
              checkpointId: "checkpoint_1",
              messageId: USER_MESSAGE_ID,
              targetMessageId: USER_MESSAGE_ID,
              scope: RewindScope.Workspace,
              snapshotRef: SNAPSHOT_REF,
              fileCount: candidates.length,
            },
          },
        ];
      },
    },
    createEvent: (type: string, payload: unknown) => ({ type, payload }),
    appendEvent: async (event: unknown) => {
      appended.push(event);
    },
  } as unknown as AgentRuntimeInternal;

  return { appended, runtime };
}

const MIXED_PATCH = [
  "*** Begin Patch",
  "*** Add File: created.txt",
  "+hello",
  "*** Update File: update.txt",
  "@@",
  " one",
  "-two",
  "+TWO",
  "*** Delete File: gone.txt",
  "*** Update File: from.txt",
  "*** Move to: to.txt",
  "@@",
  "-alpha",
  "+ALPHA",
  "*** End Patch",
].join("\n");

const INITIAL_FILES = {
  "update.txt": "one\ntwo\n",
  "gone.txt": "bye\n",
  "from.txt": "alpha\n",
};

test("撤销一次含新增、更新、删除、移动的 ApplyPatch，所有文件回到补丁之前", async () => {
  const fs = createMemoryFileSystem(INITIAL_FILES);
  const { runtime } = await applyPatchAndCheckpoint(fs, MIXED_PATCH);
  assert.equal(fs.files.get(abs("update.txt")), "one\nTWO\n");
  assert.equal(fs.files.has(abs("gone.txt")), false);
  assert.equal(fs.files.get(abs("to.txt")), "ALPHA\n");

  const preview = await previewWorkspaceFileRewind.call(runtime, {
    targetMessageId: USER_MESSAGE_ID as never,
  });
  assert.equal(preview.canApply, true, JSON.stringify(preview.unsafeFiles));
  assert.deepEqual(
    preview.safeFiles.map((file) => [file.path, file.action]),
    [
      [abs("created.txt"), "delete"],
      [abs("from.txt"), "restore"],
      [abs("gone.txt"), "restore"],
      [abs("to.txt"), "delete"],
      [abs("update.txt"), "restore"],
    ],
  );

  const result = await applyWorkspaceFileRewind.call(runtime, {
    targetMessageId: USER_MESSAGE_ID as never,
  });
  assert.equal(result.applied, true, JSON.stringify(result.preview.unsafeFiles));

  assert.equal(fs.files.has(abs("created.txt")), false, "新增的文件撤销后应被删除");
  assert.equal(fs.files.get(abs("update.txt")), "one\ntwo\n");
  assert.equal(fs.files.get(abs("gone.txt")), "bye\n", "被删除的文件撤销后应恢复原内容");
  assert.equal(fs.files.get(abs("from.txt")), "alpha\n", "被移动的源文件撤销后应恢复");
  assert.equal(fs.files.has(abs("to.txt")), false, "移动产生的目标文件撤销后应被删除");
});

test("补丁之后文件又被外部改动时，整批撤销被拒绝且不写任何文件", async () => {
  const fs = createMemoryFileSystem(INITIAL_FILES);
  const { runtime } = await applyPatchAndCheckpoint(fs, MIXED_PATCH);
  fs.files.set(abs("update.txt"), "edited by someone else\n");

  const result = await applyWorkspaceFileRewind.call(runtime, {
    targetMessageId: USER_MESSAGE_ID as never,
  });

  assert.equal(result.applied, false);
  assert.deepEqual(
    result.preview.unsafeFiles.map((file) => [file.path, file.reason]),
    [[abs("update.txt"), "external_modified"]],
  );
  assert.equal(fs.files.get(abs("update.txt")), "edited by someone else\n");
  assert.equal(fs.files.has(abs("gone.txt")), false, "整批拒绝时其他文件也不能被还原");
  assert.equal(fs.files.get(abs("created.txt")), "hello\n");
});
