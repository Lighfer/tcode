import assert from "node:assert/strict";
import { mkdtemp, mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { afterEach } from "node:test";
import {
  HookEventName,
  HookOutcome,
  SessionEventType,
  createSessionId,
  createTraceId,
  createWorkspaceHookBundleSnapshot,
  type CanonicalWorkspaceHookEntry,
  type ExecutionPort,
  type HookExecutionDescriptor,
  type HookInput,
  type HookRunLifecyclePayload,
  type Logger,
  type SessionEvent,
  type WorkspaceHookBundleSnapshot,
  type WorkspaceHookPolicy,
  type WorkspaceHookScriptEntry,
  type WorkspaceHookTrustRecord,
} from "@tcode/contracts";
import {
  identifyWorkspaceHookScriptPath,
  readWorkspaceHookScriptState,
  type WorkspaceHookScriptState,
} from "@tcode/shared/workspace-hook-discovery";
import { createConfiguredHookRunner } from "./configured-runner.js";
import { createInMemoryHookRunner } from "./runner.js";
import { resolveHookRunAdmission } from "./runner-helpers.js";
import { createWorkspaceHookRuntimeAdmission } from "./workspace-hook-runtime-admission.js";
import { WorkspaceHookTrustCoordinator } from "./workspace-hook-trust-coordinator.js";
import { evaluateWorkspaceHookEntry, trustKey } from "./workspace-hook-trust-evaluation.js";
import { createWorkspaceHookTrustRecords } from "./workspace-hook-trust-records.js";
import type { WorkspaceHookTrustStoreStatus } from "./workspace-hook-trust-types.js";

const DIGEST_A = "a".repeat(64);
const BUNDLE_DIGEST = "c".repeat(64);
const FILE_SHA = "1".repeat(64);
const GRANTED_AT = "2026-12-24T00:00:00.000Z";
const SCRIPT_PATH = ".tcode/hooks/check.mjs";
const SCRIPT_COMMAND = "node .tcode/hooks/check.mjs";

const USER_DECIDES_POLICY: WorkspaceHookPolicy = {
  mode: "user_decides",
  policyRevision: "test:user-decides:v1",
};
const ALLOW_TRUSTED_ONLY_POLICY: WorkspaceHookPolicy = {
  mode: "allow_trusted_only",
  reason: "仅允许已持久信任的 Hook",
  policyRevision: "test:allow-trusted-only:v1",
};
const DENY_POLICY: WorkspaceHookPolicy = {
  mode: "deny",
  reason: "测试策略拒绝",
  policyRevision: "test:deny:v1",
};

const VISIBLE_DESCRIPTOR: HookExecutionDescriptor = {
  clientVisible: true,
  commandDisplay: "workspace-hook",
  executionMode: "foreground",
  executionType: "command",
  sourceKind: "project",
  timeoutMs: 60_000,
};

const tempWorkspaces: TempWorkspace[] = [];

afterEach(async () => {
  for (const workspace of tempWorkspaces.splice(0).reverse()) {
    await workspace.cleanup();
  }
});

class TempWorkspace {
  readonly root: string;
  private readonly files = new Set<string>();
  private readonly directories: string[] = [];

  private constructor(root: string) {
    this.root = root;
  }

  static async create(): Promise<TempWorkspace> {
    const root = await mkdtemp(join(tmpdir(), "tcode-workspace-hook-test-"));
    const workspace = new TempWorkspace(root);
    tempWorkspaces.push(workspace);
    await workspace.makeDir(".tcode");
    await workspace.makeDir(".tcode/hooks");
    return workspace;
  }

  async makeDir(relativePath: string): Promise<string> {
    const fullPath = join(this.root, relativePath);
    await mkdir(fullPath);
    this.directories.push(fullPath);
    return fullPath;
  }

  async writeText(relativePath: string, content: string): Promise<string> {
    const fullPath = join(this.root, relativePath);
    await writeFile(fullPath, content, "utf8");
    this.files.add(fullPath);
    return fullPath;
  }

  async removeFile(relativePath: string): Promise<void> {
    const fullPath = join(this.root, relativePath);
    await unlink(fullPath);
    this.files.delete(fullPath);
  }

  async cleanup(): Promise<void> {
    for (const file of [...this.files].reverse()) {
      try {
        await unlink(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    for (const directory of [...this.directories].reverse()) {
      try {
        await rmdir(directory);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    try {
      await rmdir(this.root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

function createSnapshot(
  workspace: TempWorkspace,
  input: {
    readonly scriptEntry?: WorkspaceHookScriptEntry;
    readonly event?: CanonicalWorkspaceHookEntry["event"];
    readonly type?: "command" | "process";
    readonly command?: string;
    readonly args?: readonly string[];
    readonly async?: boolean;
    readonly onError?: "deny";
    readonly configuredEnabled?: boolean;
    readonly digest?: string;
    readonly bundleDigest?: string;
  } = {},
): WorkspaceHookBundleSnapshot {
  const type = input.type ?? "command";
  const configuredEnabled = input.configuredEnabled ?? true;
  return createWorkspaceHookBundleSnapshot({
    schemaVersion: 1,
    workspaceIdentity: workspace.root,
    discoveredAt: GRANTED_AT,
    sourceFiles: [
      {
        canonicalPath: join(workspace.root, ".tcode", "config.json"),
        baseDir: workspace.root,
        discoveryOrder: 0,
        configFileKind: ".tcode/config.json",
        explicitProjectConfig: false,
        editable: true,
        hooksRoot: { enabled: true },
      },
    ],
    hooks: [
      {
        reviewItemId: "item-0",
        event: input.event ?? HookEventName.SessionStart,
        matcherIndex: 0,
        hookIndex: 0,
        sourceFileIndex: 0,
        sourceRelativePath: ".tcode/config.json",
        matcher: null,
        type,
        command: input.command ?? SCRIPT_COMMAND,
        ...(type === "process"
          ? input.args
            ? { args: [...input.args] }
            : {}
          : input.async === true
            ? { async: true }
            : {}),
        resolvedTimeoutMs: 60_000,
        resolvedMaxOutputBytes: 32_768,
        ...(input.onError ? { onError: input.onError } : {}),
        ...(input.scriptEntry ? { scriptEntry: input.scriptEntry } : {}),
        sourceRootEnabled: true,
        declarationEnabled: true,
        runtimeHooksEnabled: true,
        configuredEnabled,
        editable: true,
        declarationDigestAlgorithm: "sha256",
        hookDeclarationDigest: input.digest ?? DIGEST_A,
      },
    ],
    digestAlgorithm: "sha256",
    bundleDigest: input.bundleDigest ?? BUNDLE_DIGEST,
  });
}

function createPersistentRecords(
  snapshot: WorkspaceHookBundleSnapshot,
): Map<string, WorkspaceHookTrustRecord> {
  const records = createWorkspaceHookTrustRecords({
    snapshot,
    reviewItemIds: snapshot.hooks.map((entry) => entry.reviewItemId),
    grantedAt: GRANTED_AT,
  });
  return new Map(
    records.map((record) => [
      trustKey(record.workspaceIdentity, record.hookDeclarationDigest),
      record,
    ]),
  );
}

function trustedCoordinator(
  snapshot: WorkspaceHookBundleSnapshot,
  storeStatus: WorkspaceHookTrustStoreStatus = "ok",
): WorkspaceHookTrustCoordinator {
  const coordinator = new WorkspaceHookTrustCoordinator({
    coordinatorEpoch: "epoch-workspace-hook-test",
  });
  coordinator.replacePersistentTrustRecords(
    createWorkspaceHookTrustRecords({
      snapshot,
      reviewItemIds: snapshot.hooks.map((entry) => entry.reviewItemId),
      grantedAt: GRANTED_AT,
    }),
    { status: storeStatus },
  );
  return coordinator;
}

function createExecutionPort(commands: string[]): ExecutionPort {
  return {
    async run(request) {
      const display =
        request.command.mode === "shell"
          ? request.command.command
          : [request.command.file, ...(request.command.args ?? [])].join(" ");
      commands.push(display);
      const now = new Date(GRANTED_AT);
      return {
        status: "completed",
        exitCode: 0,
        stdout: { text: "", bytes: 0, truncated: false },
        stderr: { text: "", bytes: 0, truncated: false },
        durationMs: 1,
        timedOut: false,
        cancelled: false,
        startedAt: now,
        completedAt: now,
      };
    },
  };
}

function createTestLogger() {
  const entries: Array<{ level: string; message: string; context?: Record<string, unknown> }> = [];
  const logger: Logger = {
    debug(message, context) {
      entries.push({ level: "debug", message, ...(context ? { context } : {}) });
    },
    info(message, context) {
      entries.push({ level: "info", message, ...(context ? { context } : {}) });
    },
    warn(message, context) {
      entries.push({ level: "warn", message, ...(context ? { context } : {}) });
    },
    error(message, _error, context) {
      entries.push({ level: "error", message, ...(context ? { context } : {}) });
    },
    child() {
      return logger;
    },
  };
  return { entries, logger };
}

function sessionStartInput(cwd: string): HookInput {
  return {
    cwd,
    hookEventName: HookEventName.SessionStart,
    mode: "build",
    sessionId: createSessionId("workspace-hook-runtime-session"),
    source: "startup",
    timestamp: GRANTED_AT,
    traceId: createTraceId(),
  };
}

function preToolUseInput(cwd: string): HookInput {
  return {
    cwd,
    hookEventName: HookEventName.PreToolUse,
    mode: "build",
    riskLevel: "low",
    sessionId: createSessionId("workspace-hook-runtime-session"),
    timestamp: GRANTED_AT,
    toolCallId: "tool-call-1",
    toolInput: {},
    toolName: "Write",
    traceId: createTraceId(),
  };
}

function hookPayload(event: SessionEvent | undefined): HookRunLifecyclePayload {
  assert.ok(event, "应发布 Hook 生命周期事件");
  return event.payload as HookRunLifecyclePayload;
}

test("evaluateWorkspaceHookEntry：脚本缺失或不可读时阻断，匹配持久信任记录也不放行", async () => {
  const workspace = await TempWorkspace.create();

  const missingState = await readWorkspaceHookScriptState(workspace.root, SCRIPT_PATH);
  assert.deepEqual(missingState, { kind: "missing" });
  const missingSnapshot = createSnapshot(workspace, {
    scriptEntry: { path: SCRIPT_PATH, state: missingState },
  });
  const missingRecords = createPersistentRecords(missingSnapshot);
  assert.equal(missingRecords.size, 1);
  const missing = evaluateWorkspaceHookEntry({
    entry: missingSnapshot.hooks[0]!,
    snapshot: missingSnapshot,
    policy: USER_DECIDES_POLICY,
    persistentRecords: missingRecords,
    revokedKeys: new Set(),
    storeStatus: "ok",
  });
  assert.deepEqual(missing, {
    reviewItemId: "item-0",
    sourceRootEnabled: true,
    declarationEnabled: true,
    runtimeHooksEnabled: true,
    configuredEnabled: true,
    editable: true,
    trustState: "blocked_untrusted",
    admissionClass: "blocked",
    effectiveRunnable: false,
    workspaceIdentity: workspace.root,
    bundleDigest: BUNDLE_DIGEST,
    hookDeclarationDigest: DIGEST_A,
    sourcePaths: [join(workspace.root, ".tcode", "config.json")],
    reasonCode: "workspace_hook_script_unavailable",
  });

  const missingWithoutRecord = evaluateWorkspaceHookEntry({
    entry: missingSnapshot.hooks[0]!,
    snapshot: missingSnapshot,
    policy: USER_DECIDES_POLICY,
    persistentRecords: new Map(),
    revokedKeys: new Set(),
    storeStatus: "missing",
  });
  assert.equal(missingWithoutRecord.trustState, "blocked_untrusted");
  assert.equal(missingWithoutRecord.admissionClass, "blocked");
  assert.equal(missingWithoutRecord.reasonCode, "workspace_hook_script_unavailable");

  await workspace.makeDir(SCRIPT_PATH);
  const unverifiableState = await readWorkspaceHookScriptState(workspace.root, SCRIPT_PATH);
  assert.deepEqual(unverifiableState, { kind: "unverifiable" });
  const unverifiableSnapshot = createSnapshot(workspace, {
    scriptEntry: { path: SCRIPT_PATH, state: unverifiableState },
  });
  const unverifiable = evaluateWorkspaceHookEntry({
    entry: unverifiableSnapshot.hooks[0]!,
    snapshot: unverifiableSnapshot,
    policy: USER_DECIDES_POLICY,
    persistentRecords: createPersistentRecords(unverifiableSnapshot),
    revokedKeys: new Set(),
    storeStatus: "ok",
  });
  assert.equal(unverifiable.trustState, "blocked_untrusted");
  assert.equal(unverifiable.admissionClass, "blocked");
  assert.equal(unverifiable.effectiveRunnable, false);
  assert.equal(unverifiable.reasonCode, "workspace_hook_script_unavailable");
});

test("evaluateWorkspaceHookEntry：store corrupt 与脚本缺失并存时按优先级报告原因", async () => {
  const workspace = await TempWorkspace.create();
  const missingState = await readWorkspaceHookScriptState(workspace.root, SCRIPT_PATH);
  const snapshot = createSnapshot(workspace, {
    scriptEntry: { path: SCRIPT_PATH, state: missingState },
  });
  const entry = snapshot.hooks[0]!;
  const records = createPersistentRecords(snapshot);

  const corrupt = evaluateWorkspaceHookEntry({
    entry,
    snapshot,
    policy: USER_DECIDES_POLICY,
    persistentRecords: records,
    revokedKeys: new Set(),
    storeStatus: "corrupt",
  });
  assert.equal(corrupt.trustState, "blocked_untrusted");
  assert.equal(corrupt.admissionClass, "blocked");
  assert.equal(corrupt.effectiveRunnable, false);
  assert.equal(corrupt.reasonCode, "workspace_hooks_blocked_untrusted");

  const allowTrustedOnly = evaluateWorkspaceHookEntry({
    entry,
    snapshot,
    policy: ALLOW_TRUSTED_ONLY_POLICY,
    persistentRecords: records,
    revokedKeys: new Set(),
    storeStatus: "ok",
  });
  assert.equal(allowTrustedOnly.trustState, "blocked_untrusted");
  assert.equal(allowTrustedOnly.reasonCode, "workspace_hook_script_unavailable");

  const denied = evaluateWorkspaceHookEntry({
    entry,
    snapshot,
    policy: DENY_POLICY,
    persistentRecords: records,
    revokedKeys: new Set(),
    storeStatus: "corrupt",
  });
  assert.equal(denied.trustState, "blocked_policy");
  assert.equal(denied.admissionClass, "blocked");
  assert.equal(denied.reasonCode, "workspace_hooks_blocked_by_policy");

  const coordinator = trustedCoordinator(snapshot, "corrupt");
  const evaluation = coordinator.evaluateSnapshot({ snapshot });
  assert.equal(evaluation.storeStatus, "corrupt");
  assert.equal(evaluation.reasonCode, "workspace_hooks_trust_store_corrupt");
  assert.equal(evaluation.items[0]?.trustState, "blocked_untrusted");
  assert.equal(evaluation.items[0]?.reasonCode, "workspace_hooks_blocked_untrusted");

  const admission = createWorkspaceHookRuntimeAdmission({
    coordinator,
    ready: Promise.resolve(),
    snapshot,
    readScriptState: async () => {
      throw new Error("不应读取脚本");
    },
  });
  await admission.activate("startup");
  assert.deepEqual(
    admission.evaluateDispatch({ hookDeclarationDigest: DIGEST_A, reviewItemId: "item-0" }),
    { allowed: false, reasonCode: "workspace_hooks_blocked_untrusted" },
  );
});

test("verifyScriptEntry 按实际 cwd 复核真实脚本：一致放行，摘要变化、删除、变目录与错误 cwd 均拒绝", async () => {
  const workspace = await TempWorkspace.create();
  await workspace.writeText(SCRIPT_PATH, "export default 1;\n");
  const recordedState = await readWorkspaceHookScriptState(workspace.root, SCRIPT_PATH);
  assert.equal(recordedState.kind, "file");
  assert.match(recordedState.sha256, /^[a-f0-9]{64}$/u);

  const snapshot = createSnapshot(workspace, {
    scriptEntry: { path: SCRIPT_PATH, state: recordedState },
  });
  const log = createTestLogger();
  const admission = createWorkspaceHookRuntimeAdmission({
    coordinator: trustedCoordinator(snapshot),
    logger: log.logger,
    ready: Promise.resolve(),
    snapshot,
    readScriptState: readWorkspaceHookScriptState,
  });
  await admission.activate("startup");
  assert.deepEqual(
    admission.evaluateDispatch({ hookDeclarationDigest: DIGEST_A, reviewItemId: "item-0" }),
    { allowed: true },
  );
  assert.deepEqual(
    await admission.verifyScriptEntry({ reviewItemId: "item-0", cwd: workspace.root }),
    { allowed: true },
  );
  assert.equal(log.entries.length, 0);

  assert.deepEqual(
    await admission.verifyScriptEntry({
      reviewItemId: "item-0",
      cwd: join(workspace.root, ".tcode"),
    }),
    { allowed: false, reasonCode: "workspace_hook_script_unavailable" },
  );
  assert.equal(log.entries.at(-1)?.context?.currentState, "missing");

  await workspace.writeText(SCRIPT_PATH, "export default 2;\n");
  assert.deepEqual(
    await admission.verifyScriptEntry({ reviewItemId: "item-0", cwd: workspace.root }),
    { allowed: false, reasonCode: "workspace_hook_declaration_changed" },
  );
  const changedWarning = log.entries.at(-1);
  assert.ok(changedWarning);
  assert.equal(changedWarning.message, "Workspace Hook script verification blocked dispatch");
  assert.deepEqual(changedWarning.context, {
    event: "workspace_hook.script_verification_blocked",
    module: "core.hooks",
    reasonCode: "workspace_hook_declaration_changed",
    currentState: "file",
  });

  await workspace.removeFile(SCRIPT_PATH);
  assert.deepEqual(
    await admission.verifyScriptEntry({ reviewItemId: "item-0", cwd: workspace.root }),
    { allowed: false, reasonCode: "workspace_hook_script_unavailable" },
  );
  assert.equal(log.entries.at(-1)?.context?.currentState, "missing");
  assert.equal(log.entries.at(-1)?.context?.reasonCode, "workspace_hook_script_unavailable");

  await workspace.makeDir(SCRIPT_PATH);
  assert.deepEqual(
    await admission.verifyScriptEntry({ reviewItemId: "item-0", cwd: workspace.root }),
    { allowed: false, reasonCode: "workspace_hook_script_unavailable" },
  );
  assert.equal(log.entries.at(-1)?.context?.currentState, "unverifiable");
});

test("verifyScriptEntry：无 recorded 入口直接放行且不读脚本，记录非 file 或无读取端口时拒绝", async () => {
  const workspace = await TempWorkspace.create();
  const fileState: WorkspaceHookScriptState = { kind: "file", sha256: FILE_SHA };

  const unboundSnapshot = createSnapshot(workspace, { command: "echo unbound" });
  let unboundReads = 0;
  const unboundAdmission = createWorkspaceHookRuntimeAdmission({
    coordinator: trustedCoordinator(unboundSnapshot),
    ready: Promise.resolve(),
    snapshot: unboundSnapshot,
    readScriptState: async () => {
      unboundReads += 1;
      return fileState;
    },
  });
  await unboundAdmission.activate("startup");
  assert.deepEqual(
    await unboundAdmission.verifyScriptEntry({ reviewItemId: "item-0", cwd: workspace.root }),
    { allowed: true },
  );
  assert.equal(unboundReads, 0);
  assert.deepEqual(
    await unboundAdmission.verifyScriptEntry({
      reviewItemId: "missing-item",
      cwd: workspace.root,
    }),
    { allowed: false, reasonCode: "workspace_hooks_snapshot_mismatch" },
  );

  for (const state of [{ kind: "missing" }, { kind: "unverifiable" }] as const) {
    const snapshot = createSnapshot(workspace, {
      scriptEntry: { path: SCRIPT_PATH, state },
    });
    let stateReads = 0;
    const admission = createWorkspaceHookRuntimeAdmission({
      coordinator: trustedCoordinator(snapshot),
      ready: Promise.resolve(),
      snapshot,
      readScriptState: async () => {
        stateReads += 1;
        return fileState;
      },
    });
    await admission.activate("startup");
    assert.deepEqual(
      await admission.verifyScriptEntry({ reviewItemId: "item-0", cwd: workspace.root }),
      { allowed: false, reasonCode: "workspace_hook_script_unavailable" },
    );
    assert.equal(stateReads, 0, state.kind);
  }

  const fileSnapshot = createSnapshot(workspace, {
    scriptEntry: { path: SCRIPT_PATH, state: fileState },
  });
  const noReaderAdmission = createWorkspaceHookRuntimeAdmission({
    coordinator: trustedCoordinator(fileSnapshot),
    ready: Promise.resolve(),
    snapshot: fileSnapshot,
  });
  await noReaderAdmission.activate("startup");
  assert.deepEqual(
    await noReaderAdmission.verifyScriptEntry({ reviewItemId: "item-0", cwd: workspace.root }),
    { allowed: false, reasonCode: "workspace_hook_script_unavailable" },
  );
});

test("运行期准入：匹配持久信任记录但发现时脚本缺失或不可读仍拒绝，不读脚本、不计 pending、不执行", async () => {
  const workspace = await TempWorkspace.create();
  const states: Array<{ label: string; state: WorkspaceHookScriptState }> = [
    {
      label: "缺失",
      state: await readWorkspaceHookScriptState(workspace.root, SCRIPT_PATH),
    },
  ];
  await workspace.makeDir(SCRIPT_PATH);
  states.push({
    label: "不可读",
    state: await readWorkspaceHookScriptState(workspace.root, SCRIPT_PATH),
  });

  for (const item of states) {
    assert.ok(item.state.kind === "missing" || item.state.kind === "unverifiable", item.label);
    const snapshot = createSnapshot(workspace, {
      scriptEntry: { path: SCRIPT_PATH, state: item.state },
    });
    const pendingCounts: number[] = [];
    let readCalls = 0;
    const admission = createWorkspaceHookRuntimeAdmission({
      coordinator: trustedCoordinator(snapshot),
      ready: Promise.resolve(),
      snapshot,
      onAdmissionStateChanged: (state) => pendingCounts.push(state.pendingCount),
      readScriptState: async () => {
        readCalls += 1;
        throw new Error("不应读取脚本");
      },
    });
    const events: SessionEvent[] = [];
    const commands: string[] = [];
    const runner = createConfiguredHookRunner({
      config: { enabled: true, events: {}, maxOutputBytes: 32_768, timeoutMs: 60_000 },
      emitEvent: async (event) => {
        events.push(event);
      },
      executionPort: createExecutionPort(commands),
      getWorkingDirectory: () => workspace.root,
      workspaceHookAdmission: admission,
      workspaceHookSnapshot: snapshot,
    });
    assert.ok(runner);
    await admission.activate("startup");
    assert.deepEqual(pendingCounts, [0], item.label);
    assert.deepEqual(
      admission.evaluateDispatch({ hookDeclarationDigest: DIGEST_A, reviewItemId: "item-0" }),
      { allowed: false, reasonCode: "workspace_hook_script_unavailable" },
      item.label,
    );
    await runner.run(sessionStartInput(workspace.root), { matchValue: "startup" });
    assert.deepEqual(commands, [], item.label);
    assert.equal(events.length, 1, item.label);
    assert.equal(events[0]?.type, SessionEventType.HookRunBlocked, item.label);
    const payload = hookPayload(events[0]);
    assert.equal(payload.errorCode, "workspace_hook_script_unavailable", item.label);
    assert.equal(payload.outcome, HookOutcome.Blocked, item.label);
    assert.equal(payload.blockReason, "workspace_hook_script_unavailable", item.label);
    assert.equal(payload.hookCount, 1, item.label);
    assert.equal(payload.descriptor?.sourceKind, "project", item.label);
    assert.equal(readCalls, 0, item.label);
  }
});

test("runner 在派发前拒绝 admission 时不执行，允许后才执行；admission 异常 fail closed", async () => {
  const log = createTestLogger();
  const events: SessionEvent[] = [];
  let allowedRuns = 0;
  let deniedRuns = 0;
  let throwingRuns = 0;

  const direct = resolveHookRunAdmission(
    {
      admission: () => {
        throw new Error("direct admission failure");
      },
      callback: () => undefined,
      event: HookEventName.SessionStart,
    },
    sessionStartInput("/workspace"),
    log.logger,
  );
  assert.deepEqual(direct, {
    allowed: false,
    reasonCode: "workspace_hooks_blocked_untrusted",
  });

  const runner = createInMemoryHookRunner({
    emitEvent: async (event) => {
      events.push(event);
    },
    logger: log.logger,
    hooks: [
      {
        admission: () => ({ allowed: false, reasonCode: "workspace_hook_script_unavailable" }),
        callback: () => {
          deniedRuns += 1;
          return undefined;
        },
        descriptor: VISIBLE_DESCRIPTOR,
        event: HookEventName.SessionStart,
      },
      {
        admission: () => ({ allowed: true }),
        callback: () => {
          allowedRuns += 1;
          return { additionalContext: "from-allowed-hook" };
        },
        descriptor: VISIBLE_DESCRIPTOR,
        event: HookEventName.SessionStart,
      },
      {
        admission: () => {
          throw new Error("admission gate failed");
        },
        callback: () => {
          throwingRuns += 1;
          return undefined;
        },
        descriptor: VISIBLE_DESCRIPTOR,
        event: HookEventName.SessionStart,
      },
    ],
  });
  const result = await runner.run(sessionStartInput("/workspace"));
  assert.deepEqual(
    { allowedRuns, deniedRuns, throwingRuns },
    { allowedRuns: 1, deniedRuns: 0, throwingRuns: 0 },
  );
  assert.deepEqual(result.additionalContexts, ["from-allowed-hook"]);
  assert.deepEqual(
    events.map((event) => event.type),
    [
      SessionEventType.HookRunBlocked,
      SessionEventType.HookRunStarted,
      SessionEventType.HookRunCompleted,
      SessionEventType.HookRunBlocked,
    ],
  );
  const payloads = events.map((event) => event.payload as HookRunLifecyclePayload);
  assert.equal(payloads[0]?.errorCode, "workspace_hook_script_unavailable");
  assert.equal(payloads[0]?.blockReason, "workspace_hook_script_unavailable");
  assert.equal(payloads[0]?.outcome, HookOutcome.Blocked);
  assert.equal(payloads[1]?.hookCount, 3);
  assert.equal(payloads[2]?.outcome, HookOutcome.Success);
  assert.equal(payloads[3]?.errorCode, "workspace_hooks_blocked_untrusted");
  assert.equal(payloads[3]?.blockReason, "workspace_hooks_blocked_untrusted");
  assert.equal(payloads[3]?.outcome, HookOutcome.Blocked);
  const failedClosed = log.entries.find(
    (entry) => entry.context?.event === "hook.admission.failed_closed",
  );
  assert.equal(failedClosed?.message, "Hook admission gate failed closed");
});

test("已信任且脚本复核一致的 workspace Hook 交给 ExecutionPort 执行，脚本变化或删除后不再创建进程", async () => {
  const workspace = await TempWorkspace.create();
  await workspace.writeText(SCRIPT_PATH, "export default 1;\n");
  const recordedState = await readWorkspaceHookScriptState(workspace.root, SCRIPT_PATH);
  assert.equal(recordedState.kind, "file");
  const snapshot = createSnapshot(workspace, {
    scriptEntry: { path: SCRIPT_PATH, state: recordedState },
  });
  const admission = createWorkspaceHookRuntimeAdmission({
    coordinator: trustedCoordinator(snapshot),
    ready: Promise.resolve(),
    snapshot,
    readScriptState: readWorkspaceHookScriptState,
  });
  const events: SessionEvent[] = [];
  const commands: string[] = [];
  const runner = createConfiguredHookRunner({
    config: { enabled: true, events: {}, maxOutputBytes: 32_768, timeoutMs: 60_000 },
    emitEvent: async (event) => {
      events.push(event);
    },
    executionPort: createExecutionPort(commands),
    getWorkingDirectory: () => workspace.root,
    workspaceHookAdmission: admission,
    workspaceHookSnapshot: snapshot,
  });
  assert.ok(runner);
  await admission.activate("startup");

  const first = await runner.run(sessionStartInput(workspace.root), { matchValue: "startup" });
  assert.deepEqual(commands, [SCRIPT_COMMAND]);
  assert.deepEqual(first.additionalContexts, []);
  assert.deepEqual(
    events.map((event) => event.type),
    [SessionEventType.HookRunStarted, SessionEventType.HookRunCompleted],
  );

  events.length = 0;
  await workspace.writeText(SCRIPT_PATH, "export default 2;\n");
  await runner.run(sessionStartInput(workspace.root), { matchValue: "startup" });
  assert.deepEqual(commands, [SCRIPT_COMMAND]);
  assert.deepEqual(
    events.map((event) => event.type),
    [SessionEventType.HookRunBlocked],
  );
  assert.equal(hookPayload(events[0]).errorCode, "workspace_hook_declaration_changed");

  events.length = 0;
  await workspace.removeFile(SCRIPT_PATH);
  await runner.run(sessionStartInput(workspace.root), { matchValue: "startup" });
  assert.deepEqual(commands, [SCRIPT_COMMAND]);
  assert.deepEqual(
    events.map((event) => event.type),
    [SessionEventType.HookRunBlocked],
  );
  assert.equal(hookPayload(events[0]).errorCode, "workspace_hook_script_unavailable");
});

test(
  "runner-helpers 预派发复核：异常、取消与超时均 fail closed，迟到结果被忽略",
  { timeout: 5_000 },
  async () => {
    const thrownEvents: SessionEvent[] = [];
    let thrownRan = false;
    const log = createTestLogger();
    const throwingRunner = createInMemoryHookRunner({
      emitEvent: async (event) => {
        thrownEvents.push(event);
      },
      logger: log.logger,
      hooks: [
        {
          callback: () => {
            thrownRan = true;
            return undefined;
          },
          descriptor: VISIBLE_DESCRIPTOR,
          event: HookEventName.SessionStart,
          timeoutMs: 1_000,
          verifyBeforeDispatch: async () => {
            throw new Error("read exploded");
          },
        },
      ],
    });
    await throwingRunner.run(sessionStartInput("/workspace"));
    assert.equal(thrownRan, false);
    assert.deepEqual(
      thrownEvents.map((event) => event.type),
      [SessionEventType.HookRunBlocked],
    );
    const thrownPayload = hookPayload(thrownEvents[0]);
    assert.equal(thrownPayload.errorCode, "workspace_hook_script_unavailable");
    assert.equal(thrownPayload.blockReason, "workspace_hook_script_unavailable");
    assert.equal(thrownPayload.outcome, HookOutcome.Blocked);
    const verifyFailureLog = log.entries.find(
      (entry) => entry.context?.event === "hook.verify.failed_closed",
    );
    assert.equal(verifyFailureLog?.message, "Hook pre-dispatch verification failed closed");
    assert.equal(verifyFailureLog?.context?.error, "read exploded");

    const abortedEvents: SessionEvent[] = [];
    let abortedRan = false;
    let abortedVerifyCalled = false;
    const abortedController = new AbortController();
    abortedController.abort(new Error("stop before dispatch"));
    const abortedRunner = createInMemoryHookRunner({
      emitEvent: async (event) => {
        abortedEvents.push(event);
      },
      hooks: [
        {
          callback: () => {
            abortedRan = true;
            return undefined;
          },
          descriptor: VISIBLE_DESCRIPTOR,
          event: HookEventName.SessionStart,
          verifyBeforeDispatch: async () => {
            abortedVerifyCalled = true;
            return { allowed: true };
          },
        },
      ],
    });
    await abortedRunner.run(sessionStartInput("/workspace"), {
      signal: abortedController.signal,
    });
    assert.equal(abortedRan, false);
    assert.equal(abortedVerifyCalled, false);
    assert.deepEqual(
      abortedEvents.map((event) => event.type),
      [SessionEventType.HookRunBlocked],
    );
    assert.equal(hookPayload(abortedEvents[0]).errorCode, "workspace_hook_script_unavailable");

    const cancelEvents: SessionEvent[] = [];
    let cancelRan = false;
    let cancelObservedAbort = false;
    let verifyStarted: (() => void) | undefined;
    const verifyStartedPromise = new Promise<void>((resolve) => {
      verifyStarted = resolve;
    });
    const cancelController = new AbortController();
    const cancelRunner = createInMemoryHookRunner({
      emitEvent: async (event) => {
        cancelEvents.push(event);
      },
      hooks: [
        {
          callback: () => {
            cancelRan = true;
            return undefined;
          },
          descriptor: VISIBLE_DESCRIPTOR,
          event: HookEventName.SessionStart,
          timeoutMs: 5_000,
          verifyBeforeDispatch: (_input, signal) => {
            verifyStarted?.();
            return new Promise((resolve) => {
              signal.addEventListener(
                "abort",
                () => {
                  cancelObservedAbort = true;
                  resolve({ allowed: true });
                },
                { once: true },
              );
            });
          },
        },
      ],
    });
    const cancelRun = cancelRunner.run(sessionStartInput("/workspace"), {
      signal: cancelController.signal,
    });
    await verifyStartedPromise;
    cancelController.abort(new Error("user cancelled"));
    await cancelRun;
    assert.equal(cancelRan, false);
    assert.equal(cancelObservedAbort, true);
    assert.deepEqual(
      cancelEvents.map((event) => event.type),
      [SessionEventType.HookRunBlocked],
    );
    assert.equal(hookPayload(cancelEvents[0]).errorCode, "workspace_hook_script_unavailable");

    const timeoutEvents: SessionEvent[] = [];
    let timeoutRan = false;
    let timeoutObservedAbort = false;
    const timeoutRunner = createInMemoryHookRunner({
      emitEvent: async (event) => {
        timeoutEvents.push(event);
      },
      hooks: [
        {
          callback: () => {
            timeoutRan = true;
            return undefined;
          },
          descriptor: VISIBLE_DESCRIPTOR,
          event: HookEventName.SessionStart,
          timeoutMs: 25,
          verifyBeforeDispatch: (_input, signal) =>
            new Promise((resolve) => {
              signal.addEventListener(
                "abort",
                () => {
                  timeoutObservedAbort = true;
                  resolve({ allowed: true });
                },
                { once: true },
              );
            }),
        },
      ],
    });
    await timeoutRunner.run(sessionStartInput("/workspace"));
    assert.equal(timeoutRan, false);
    assert.equal(timeoutObservedAbort, true);
    assert.deepEqual(
      timeoutEvents.map((event) => event.type),
      [SessionEventType.HookRunBlocked],
    );
    assert.equal(hookPayload(timeoutEvents[0]).errorCode, "workspace_hook_script_unavailable");
  },
);

test(
  "runner 回调执行前取消与执行超时：回调不运行或按取消、超时结算",
  { timeout: 5_000 },
  async () => {
    const cancelEvents: SessionEvent[] = [];
    let cancelCallbackRan = false;
    const controller = new AbortController();
    controller.abort();
    const cancelRunner = createInMemoryHookRunner({
      emitEvent: async (event) => {
        cancelEvents.push(event);
      },
      hooks: [
        {
          callback: () => {
            cancelCallbackRan = true;
            return undefined;
          },
          descriptor: VISIBLE_DESCRIPTOR,
          event: HookEventName.SessionStart,
        },
      ],
    });
    const cancelResult = await cancelRunner.run(sessionStartInput("/workspace"), {
      signal: controller.signal,
    });
    assert.equal(cancelCallbackRan, false);
    assert.deepEqual(cancelResult.additionalContexts, []);
    assert.deepEqual(
      cancelEvents.map((event) => event.type),
      [SessionEventType.HookRunStarted, SessionEventType.HookRunFailed],
    );
    const cancelPayload = hookPayload(cancelEvents[1]);
    assert.equal(cancelPayload.outcome, HookOutcome.Cancelled);
    assert.equal(cancelPayload.errorCode, "TOOL_CANCELLED");
    assert.equal(cancelPayload.errorMessage, "Hook execution cancelled");

    const timeoutEvents: SessionEvent[] = [];
    let timeoutCallbackRuns = 0;
    const timeoutRunner = createInMemoryHookRunner({
      emitEvent: async (event) => {
        timeoutEvents.push(event);
      },
      hooks: [
        {
          callback: () => {
            timeoutCallbackRuns += 1;
            return new Promise(() => {});
          },
          descriptor: VISIBLE_DESCRIPTOR,
          event: HookEventName.SessionStart,
          timeoutMs: 25,
        },
      ],
    });
    await timeoutRunner.run(sessionStartInput("/workspace"));
    assert.equal(timeoutCallbackRuns, 1);
    assert.deepEqual(
      timeoutEvents.map((event) => event.type),
      [SessionEventType.HookRunStarted, SessionEventType.HookRunFailed],
    );
    const timeoutPayload = hookPayload(timeoutEvents[1]);
    assert.equal(timeoutPayload.outcome, HookOutcome.TimedOut);
    assert.equal(timeoutPayload.errorCode, "TOOL_TIMEOUT");
    assert.equal(timeoutPayload.errorMessage, "Hook timed out after 25ms");
  },
);

test("runner 在预派发复核返回后再次校验 admission：复核期间撤销立即阻断", async () => {
  const events: SessionEvent[] = [];
  let allowed = true;
  let callbackRan = false;
  let verifyCompleted = false;
  const runner = createInMemoryHookRunner({
    emitEvent: async (event) => {
      events.push(event);
    },
    hooks: [
      {
        admission: () => ({
          allowed,
          ...(allowed ? {} : { reasonCode: "workspace_hooks_revoked" }),
        }),
        callback: () => {
          callbackRan = true;
          return undefined;
        },
        descriptor: VISIBLE_DESCRIPTOR,
        event: HookEventName.SessionStart,
        verifyBeforeDispatch: async () => {
          allowed = false;
          verifyCompleted = true;
          return { allowed: true };
        },
      },
    ],
  });
  await runner.run(sessionStartInput("/workspace"));
  assert.equal(verifyCompleted, true);
  assert.equal(callbackRan, false);
  assert.deepEqual(
    events.map((event) => event.type),
    [SessionEventType.HookRunBlocked],
  );
  const payload = hookPayload(events[0]);
  assert.equal(payload.errorCode, "workspace_hooks_revoked");
  assert.equal(payload.blockReason, "workspace_hooks_revoked");
});

test("runner 派发前复核失败：PreToolUse onError=deny 拦截工具调用，未信任或 async Hook 不拦截", async () => {
  const failReason =
    'PreToolUse Hook 执行失败，按 onError="deny" 拦截本次工具调用： workspace_hook_script_unavailable';
  const denyEvents: SessionEvent[] = [];
  let denyCallbackRan = false;
  const denyRunner = createInMemoryHookRunner({
    emitEvent: async (event) => {
      denyEvents.push(event);
    },
    hooks: [
      {
        callback: () => {
          denyCallbackRan = true;
          return undefined;
        },
        descriptor: VISIBLE_DESCRIPTOR,
        event: HookEventName.PreToolUse,
        onError: "deny",
        timeoutMs: 1_000,
        verifyBeforeDispatch: async () => ({
          allowed: false,
          reasonCode: "workspace_hook_script_unavailable",
        }),
      },
    ],
  });
  const denyResult = await denyRunner.run(preToolUseInput("/workspace"));
  assert.equal(denyCallbackRan, false);
  assert.deepEqual(denyResult, {
    additionalContexts: [],
    blockRequested: true,
    stopReason: failReason,
    preventContinuation: true,
    permissionBehavior: "deny",
    hookPermissionDecisionReason: failReason,
  });
  assert.deepEqual(
    denyEvents.map((event) => event.type),
    [SessionEventType.HookRunBlocked],
  );
  const denyPayload = hookPayload(denyEvents[0]);
  assert.equal(denyPayload.errorCode, "workspace_hook_script_unavailable");
  assert.equal(denyPayload.outcome, HookOutcome.Blocked);
  assert.equal(denyPayload.blockReason, failReason);

  const untrustedEvents: SessionEvent[] = [];
  let untrustedCallbackRan = false;
  let untrustedVerifyCalls = 0;
  const untrustedRunner = createInMemoryHookRunner({
    emitEvent: async (event) => {
      untrustedEvents.push(event);
    },
    hooks: [
      {
        admission: () => ({ allowed: false, reasonCode: "workspace_hooks_pending_trust" }),
        callback: () => {
          untrustedCallbackRan = true;
          return undefined;
        },
        descriptor: VISIBLE_DESCRIPTOR,
        event: HookEventName.PreToolUse,
        onError: "deny",
        verifyBeforeDispatch: async () => {
          untrustedVerifyCalls += 1;
          return { allowed: true };
        },
      },
    ],
  });
  const untrustedResult = await untrustedRunner.run(preToolUseInput("/workspace"));
  assert.equal(untrustedCallbackRan, false);
  assert.equal(untrustedVerifyCalls, 0);
  assert.equal(untrustedResult.permissionBehavior, undefined);
  assert.equal(untrustedResult.blockRequested, undefined);
  assert.deepEqual(
    untrustedEvents.map((event) => event.type),
    [SessionEventType.HookRunBlocked],
  );
  const untrustedPayload = hookPayload(untrustedEvents[0]);
  assert.equal(untrustedPayload.errorCode, "workspace_hooks_pending_trust");
  assert.equal(untrustedPayload.blockReason, "workspace_hooks_pending_trust");

  const asyncEvents: SessionEvent[] = [];
  let asyncCallbackRan = false;
  const asyncRunner = createInMemoryHookRunner({
    emitEvent: async (event) => {
      asyncEvents.push(event);
    },
    hooks: [
      {
        admission: () => ({ allowed: true }),
        async: true,
        callback: () => {
          asyncCallbackRan = true;
          return undefined;
        },
        descriptor: { ...VISIBLE_DESCRIPTOR, executionMode: "background" },
        event: HookEventName.PreToolUse,
        onError: "deny",
        timeoutMs: 1_000,
        verifyBeforeDispatch: async () => ({
          allowed: false,
          reasonCode: "workspace_hook_script_unavailable",
        }),
      },
    ],
  });
  const asyncResult = await asyncRunner.run(preToolUseInput("/workspace"));
  assert.equal(asyncCallbackRan, false);
  assert.equal(asyncResult.permissionBehavior, undefined);
  assert.deepEqual(
    asyncEvents.map((event) => event.type),
    [SessionEventType.HookRunBlocked],
  );
  const asyncPayload = hookPayload(asyncEvents[0]);
  assert.equal(asyncPayload.errorCode, "workspace_hook_script_unavailable");
  assert.equal(asyncPayload.outcome, HookOutcome.Blocked);
});

test("Windows 上 process 绑定识别：解释器与带扩展名直接执行可绑定，command 与无扩展名不绑定", () => {
  for (const command of [
    "./hook.sh",
    "bash .tcode/hooks/check.sh",
    "node .tcode/hooks/check.mjs",
  ]) {
    assert.equal(
      identifyWorkspaceHookScriptPath({ type: "command", command }, "win32"),
      undefined,
      command,
    );
  }
  assert.equal(
    identifyWorkspaceHookScriptPath({ type: "command", command: "./hook.sh" }, "linux"),
    "hook.sh",
  );
  assert.equal(
    identifyWorkspaceHookScriptPath(
      { type: "process", command: "node", args: [SCRIPT_PATH] },
      "win32",
    ),
    SCRIPT_PATH,
  );
  assert.equal(
    identifyWorkspaceHookScriptPath(
      { type: "process", command: "bash", args: [".tcode/hooks/check.sh", "--log=.tcode/log"] },
      "win32",
    ),
    ".tcode/hooks/check.sh",
  );
  assert.equal(
    identifyWorkspaceHookScriptPath(
      { type: "process", command: "node", args: ["${TCODE_PROJECT_DIR}/hooks/check.mjs"] },
      "win32",
    ),
    "hooks/check.mjs",
  );
  assert.equal(
    identifyWorkspaceHookScriptPath(
      { type: "process", command: "node", args: ["${CLAUDE_PROJECT_DIR}/hooks/check.mjs"] },
      "win32",
    ),
    "hooks/check.mjs",
  );
  assert.equal(
    identifyWorkspaceHookScriptPath({ type: "process", command: "./tools/check.exe" }, "win32"),
    "tools/check.exe",
  );
  assert.equal(
    identifyWorkspaceHookScriptPath({ type: "process", command: "./tools/check.cmd" }, "win32"),
    "tools/check.cmd",
  );
  assert.equal(
    identifyWorkspaceHookScriptPath({ type: "process", command: "./tools/check" }, "win32"),
    undefined,
  );
  assert.equal(
    identifyWorkspaceHookScriptPath({ type: "process", command: "git", args: ["status"] }, "win32"),
    undefined,
  );
  assert.equal(
    identifyWorkspaceHookScriptPath(
      { type: "process", command: "node", args: ["--inspect", "check.mjs"] },
      "win32",
    ),
    undefined,
  );
});
