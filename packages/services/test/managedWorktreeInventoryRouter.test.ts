import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { Emitter } from "@tcode/rpc";
import {
  buildRemoteWorkspaceIdentity,
  type ManagedWorktreeCreation,
  type ManagedWorktreeCreationSettlement,
  type ManagedWorktreeUsage,
  type RemoteTarget,
} from "@tcode/shared";
import type { CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";
import type { GitWorktreeRepo } from "../src/git/managed-worktree/contract.js";
import { createGitWorktreeRepo } from "../src/git/managed-worktree/index.js";
import { createGitCommandProvider } from "../src/git/providers/gitCommandProvider.js";
import type {
  IManagedWorktreeService,
  StartManagedWorktreeCreationResult,
} from "../src/managed-worktree-tasks/contract.js";
import {
  createManagedWorktreeRouter,
  createManagedWorktreeServices,
  createWorktreeRemovalGate,
  managedWorktreeDeviceKeyForTarget,
  managedWorktreeDeviceKeyForWorkspaceIdentity,
  type ManagedWorktreeRouter,
} from "../src/managed-worktree-tasks/index.js";
import type { ManagedWorktreeServicePorts } from "../src/managed-worktree-tasks/ports.js";
import { resolveWorktreePlacement } from "../src/project-storage/worktreePlacement.js";
import { createProjectStack, openDirectory } from "./fixtures/projectStack.js";

const execFileAsync = promisify(execFile);
const BUCKET = "3f2a";
const REPO = "repo";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function flushTasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function makeCreation(overrides: Partial<ManagedWorktreeCreation> & { id: string }) {
  return {
    kind: "new-task" as const,
    projectId: "project-1",
    workspacePath: "/srv/app",
    phase: "creating" as const,
    ref: null,
    worktreePath: `/data/worktrees/${overrides.id}`,
    output: "",
    error: null,
    promptText: "创建任务",
    parentSessionId: null,
    createdAt: 1,
    ...overrides,
  } satisfies ManagedWorktreeCreation;
}

function createFakeWorktreeService(tag: string, initialCreations: ManagedWorktreeCreation[] = []) {
  const calls: string[] = [];
  let creations = initialCreations;
  let disposedCreationsSubscriptions = 0;
  let disposedSettleSubscriptions = 0;
  const creationsEmitter = new Emitter<ManagedWorktreeCreation[]>();
  const settleEmitter = new Emitter<ManagedWorktreeCreationSettlement>();
  const service: IManagedWorktreeService = {
    async startNewTask(params): Promise<StartManagedWorktreeCreationResult> {
      calls.push(`startNewTask:${params.workspaceIdentity ?? "local"}`);
      return { ok: true, creationId: `${tag}-new` };
    },
    async forkToWorktree(params): Promise<StartManagedWorktreeCreationResult> {
      calls.push(`forkToWorktree:${params.workspaceIdentity ?? "local"}`);
      return { ok: true, creationId: `${tag}-fork` };
    },
    async retryCreation(params) {
      calls.push(`retry:${params.creationId}`);
    },
    async continueWithoutWorktree(params) {
      calls.push(`continue:${params.creationId}`);
    },
    async dismissCreation(params) {
      calls.push(`dismiss:${params.creationId}`);
    },
    async listCreations() {
      calls.push("listCreations");
      return creations;
    },
    onDidChangeCreations(listener) {
      const subscription = creationsEmitter.event(listener);
      return {
        dispose() {
          disposedCreationsSubscriptions += 1;
          subscription.dispose();
        },
      };
    },
    onDidSettleCreation(listener) {
      const subscription = settleEmitter.event(listener);
      return {
        dispose() {
          disposedSettleSubscriptions += 1;
          subscription.dispose();
        },
      };
    },
    async listStartRefs(params) {
      calls.push(`listStartRefs:${params.projectId}:${params.workspaceIdentity ?? "local"}`);
      return null;
    },
    async isWorktreeAvailable(params) {
      calls.push(`isAvailable:${params.workspaceIdentity ?? "local"}`);
      return true;
    },
    async supportsWorktreeCwd(params) {
      calls.push(`supports:${params.workspaceIdentity ?? "local"}`);
      return true;
    },
  };
  return {
    service,
    calls,
    setCreations(next: ManagedWorktreeCreation[]) {
      creations = next;
      creationsEmitter.fire(next);
    },
    settle(settlement: ManagedWorktreeCreationSettlement) {
      settleEmitter.fire(settlement);
    },
    disposeEmitters() {
      creationsEmitter.dispose();
      settleEmitter.dispose();
    },
    get disposedCreationsSubscriptions() {
      return disposedCreationsSubscriptions;
    },
    get disposedSettleSubscriptions() {
      return disposedSettleSubscriptions;
    },
  };
}

function sshTarget(host: string, port = 22, username = "coder"): RemoteTarget {
  return { kind: "ssh", host, port, username };
}

test("设备键按共享远程身份覆盖 SSH/WSL/Docker 与旧 server 格式，且不混淆同名路径", () => {
  const sshA = sshTarget("Dev.Example", 2222, "alice");
  const sshB = sshTarget("other.example", 2222, "alice");
  const wslDefault: RemoteTarget = { kind: "wsl", distro: "Ubuntu" };
  const wslUser: RemoteTarget = { kind: "wsl", distro: "Ubuntu", user: "dev" };
  const docker: RemoteTarget = { kind: "docker", container: "tcode-dev" };

  for (const target of [sshA, sshB, wslDefault, wslUser, docker]) {
    const identity = buildRemoteWorkspaceIdentity("/srv/app", target);
    assert.equal(
      managedWorktreeDeviceKeyForWorkspaceIdentity(identity),
      managedWorktreeDeviceKeyForTarget(target),
    );
  }
  assert.equal(managedWorktreeDeviceKeyForTarget(sshA), "remote:ssh:dev.example:2222:alice:");
  assert.equal(managedWorktreeDeviceKeyForTarget(wslDefault), "remote:wsl:Ubuntu:");
  assert.equal(managedWorktreeDeviceKeyForTarget(wslUser), "remote:wsl:Ubuntu:dev:");
  assert.equal(managedWorktreeDeviceKeyForTarget(docker), "remote:docker:tcode-dev:");

  const samePathA = buildRemoteWorkspaceIdentity("/srv/app", sshA);
  const samePathB = buildRemoteWorkspaceIdentity("/srv/app", sshB);
  assert.notEqual(
    managedWorktreeDeviceKeyForWorkspaceIdentity(samePathA),
    managedWorktreeDeviceKeyForWorkspaceIdentity(samePathB),
  );
  assert.notEqual(
    managedWorktreeDeviceKeyForWorkspaceIdentity(
      buildRemoteWorkspaceIdentity("/srv/app", wslDefault),
    ),
    managedWorktreeDeviceKeyForWorkspaceIdentity(buildRemoteWorkspaceIdentity("/srv/app", wslUser)),
  );

  assert.equal(managedWorktreeDeviceKeyForWorkspaceIdentity(undefined), "");
  assert.equal(managedWorktreeDeviceKeyForWorkspaceIdentity("   "), "");
  assert.equal(
    managedWorktreeDeviceKeyForWorkspaceIdentity("remote:server:abc-123:/srv/app"),
    "remote:server:abc-123",
  );
  const unknown = "remote:custom:device:/srv/app";
  assert.equal(managedWorktreeDeviceKeyForWorkspaceIdentity(unknown), unknown);
});

test("resolveWorktreePlacement 对远程 identity 使用同一规则，并拒绝缺失项目与越界 cwd", () => {
  const workspaceIdentity = buildRemoteWorkspaceIdentity("/srv/app", sshTarget("dev.example"));
  const worktreeRoot = "/data/.tcode/worktrees/3f2a/app";
  const cwd = `${worktreeRoot}/packages/core`;
  assert.deepEqual(
    resolveWorktreePlacement({
      task: { workspaceIdentity },
      projectId: "project-1",
      cwd,
      worktreeRoot,
    }),
    { cwd, worktreeRoot },
  );
  assert.throws(
    () =>
      resolveWorktreePlacement({
        task: { workspaceIdentity },
        projectId: null,
        cwd,
        worktreeRoot,
      }),
    /project\.worktree-requires-project/u,
  );
  assert.throws(
    () =>
      resolveWorktreePlacement({
        task: { workspaceIdentity },
        projectId: "project-1",
        cwd: "/data/other/app",
        worktreeRoot,
      }),
    /project\.worktree-cwd-outside-root/u,
  );
});

test("router 按设备身份转发、合并创建记录并隔离跨设备同名路径", async () => {
  const sshA = sshTarget("a.example");
  const sshB = sshTarget("b.example");
  const wsl: RemoteTarget = { kind: "wsl", distro: "Ubuntu" };
  const docker: RemoteTarget = { kind: "docker", container: "dev" };
  const identityA = buildRemoteWorkspaceIdentity("/srv/app", sshA);
  const identityB = buildRemoteWorkspaceIdentity("/srv/app", sshB);
  const identityWsl = buildRemoteWorkspaceIdentity("/srv/app", wsl);
  const identityDocker = buildRemoteWorkspaceIdentity("/srv/app", docker);
  const keyA = managedWorktreeDeviceKeyForTarget(sshA);
  const keyB = managedWorktreeDeviceKeyForTarget(sshB);
  const keyWsl = managedWorktreeDeviceKeyForTarget(wsl);
  const keyDocker = managedWorktreeDeviceKeyForTarget(docker);

  const local = createFakeWorktreeService("local", [makeCreation({ id: "local-1" })]);
  const remoteA = createFakeWorktreeService("a", [
    makeCreation({ id: "a-1", workspaceIdentity: identityA }),
  ]);
  const remoteB = createFakeWorktreeService("b", [
    makeCreation({ id: "b-1", workspaceIdentity: identityB }),
  ]);
  const remoteWsl = createFakeWorktreeService("wsl", [
    makeCreation({ id: "wsl-1", workspaceIdentity: identityWsl }),
  ]);
  const remoteDocker = createFakeWorktreeService("docker", [
    makeCreation({ id: "docker-1", workspaceIdentity: identityDocker }),
  ]);
  let sources = new Map<string, IManagedWorktreeService>([
    [keyA, remoteA.service],
    [keyB, remoteB.service],
    [keyWsl, remoteWsl.service],
    [keyDocker, remoteDocker.service],
  ]);
  const changes: ManagedWorktreeCreation[][] = [];
  const settlements: ManagedWorktreeCreationSettlement[] = [];
  const router = createManagedWorktreeRouter({
    local: local.service,
    sources: () => sources,
  });
  const changeSubscription = router.onDidChangeCreations((next) => changes.push(next));
  const settleSubscription = router.onDidSettleCreation((settlement) =>
    settlements.push(settlement),
  );
  try {
    router.syncSources();
    await flushTasks();
    const merged = await router.listCreations();
    assert.deepEqual(merged.map((creation) => creation.id).sort(), [
      "a-1",
      "b-1",
      "docker-1",
      "local-1",
      "wsl-1",
    ]);

    const envelope = { commandId: "cmd-1" } as CommandEnvelope;
    await router.startNewTask({
      workspacePath: "/srv/app",
      workspaceIdentity: identityA,
      projectId: "project-1",
      ref: null,
      envelope,
    });
    await router.startNewTask({
      workspacePath: "/srv/app",
      workspaceIdentity: identityB,
      projectId: "project-1",
      ref: null,
      envelope,
    });
    await router.startNewTask({
      workspacePath: "/srv/app",
      projectId: "project-1",
      ref: null,
      envelope,
    });
    await router.listStartRefs({ projectId: "project-1", workspaceIdentity: identityWsl });
    await router.listStartRefs({ projectId: "project-1", workspaceIdentity: identityDocker });
    assert.ok(local.calls.includes("startNewTask:local"));
    assert.ok(remoteA.calls.includes(`startNewTask:${identityA}`));
    assert.ok(remoteB.calls.includes(`startNewTask:${identityB}`));
    assert.ok(remoteWsl.calls.includes(`listStartRefs:project-1:${identityWsl}`));
    assert.ok(remoteDocker.calls.includes(`listStartRefs:project-1:${identityDocker}`));

    await router.retryCreation({ creationId: "a-1" });
    await router.retryCreation({ creationId: "b-1" });
    await router.retryCreation({ creationId: "local-1" });
    assert.ok(remoteA.calls.includes("retry:a-1"));
    assert.ok(remoteB.calls.includes("retry:b-1"));
    assert.ok(local.calls.includes("retry:local-1"));
    await router.dismissCreation({ creationId: "b-1" });
    assert.ok(remoteB.calls.includes("dismiss:b-1"));

    // 同设备上的不同项目共享一个连接服务，不会按同名路径跨设备串线。
    const sameDeviceOtherProject = buildRemoteWorkspaceIdentity("/srv/other-app", sshA);
    await router.isWorktreeAvailable({
      worktreeRoot: "/data/worktrees/x",
      workspaceIdentity: sameDeviceOtherProject,
    });
    assert.ok(remoteA.calls.includes(`isAvailable:${sameDeviceOtherProject}`));
    assert.equal(remoteB.calls.includes(`isAvailable:${sameDeviceOtherProject}`), false);

    remoteA.settle({
      creationId: "a-1",
      outcome: "session-started",
      workspacePath: "/srv/app",
      workspaceIdentity: identityA,
      sessionId: "sess-1",
    });
    assert.equal(settlements.length, 1);
    assert.equal(settlements[0]?.creationId, "a-1");

    // 未声明能力的设备不在 sources 中：创建入口和查询明确降级，不落到本机。
    sources.delete(keyWsl);
    router.syncSources();
    assert.deepEqual(
      await router.startNewTask({
        workspacePath: "/srv/app",
        workspaceIdentity: identityWsl,
        projectId: "project-1",
        ref: null,
        envelope,
      }),
      { ok: false, error: { code: "source-offline" } },
    );
    assert.equal(
      await router.supportsWorktreeCwd({
        workspacePath: "/srv/app",
        workspaceIdentity: identityWsl,
      }),
      false,
    );
    await assert.rejects(
      router.listStartRefs({ projectId: "project-1", workspaceIdentity: identityWsl }),
      /worktree\.source-offline/u,
    );
    // 离线设备冻结最后一份创建记录；重新上线后用新服务当前列表整体替换。
    assert.ok((await router.listCreations()).some((creation) => creation.id === "wsl-1"));
    assert.equal(remoteWsl.disposedCreationsSubscriptions, 1);

    const replacement = createFakeWorktreeService("wsl-2", [
      makeCreation({ id: "wsl-2", workspaceIdentity: identityWsl }),
    ]);
    sources.set(keyWsl, replacement.service);
    router.syncSources();
    await flushTasks();
    const afterReconnect = await router.listCreations();
    assert.equal(
      afterReconnect.some((creation) => creation.id === "wsl-1"),
      false,
    );
    assert.equal(
      afterReconnect.some((creation) => creation.id === "wsl-2"),
      true,
    );
    remoteWsl.settle({
      creationId: "wsl-1",
      outcome: "dismissed",
      workspacePath: "/srv/app",
      workspaceIdentity: identityWsl,
      promptText: "旧记录",
    });
    assert.equal(settlements.length, 1);

    const changeCountBeforeUpdate = changes.length;
    remoteA.setCreations([
      makeCreation({ id: "a-2", workspaceIdentity: identityA }),
      makeCreation({ id: "local-2" }),
    ]);
    assert.equal(changes.length, changeCountBeforeUpdate + 1);
    assert.equal(
      changes.at(-1)?.some((creation) => creation.id === "a-2"),
      true,
    );
    assert.equal(
      changes.at(-1)?.some((creation) => creation.id === "a-1"),
      false,
    );

    router.forgetSource(keyB);
    assert.equal(remoteB.disposedCreationsSubscriptions, 1);
    assert.equal(
      (await router.listCreations()).some((creation) => creation.id === "b-1"),
      false,
    );
    assert.ok(changes.at(-1)?.every((creation) => creation.id !== "b-1"));
    await router.retryCreation({ creationId: "b-1" });
    assert.ok(local.calls.includes("retry:b-1"));
  } finally {
    changeSubscription.dispose();
    settleSubscription.dispose();
    router.dispose();
    for (const remote of [remoteA, remoteB, remoteWsl, remoteDocker, local]) {
      remote.disposeEmitters();
    }
  }
  assert.equal(remoteA.disposedCreationsSubscriptions, 1);
  assert.equal(remoteA.disposedSettleSubscriptions, 1);
  assert.equal(local.disposedCreationsSubscriptions, 1);
});

test("router 在 dispose 时释放全部设备订阅", async () => {
  const target = sshTarget("dispose.example");
  const key = managedWorktreeDeviceKeyForTarget(target);
  const local = createFakeWorktreeService("local");
  const remote = createFakeWorktreeService("remote", [
    makeCreation({
      id: "remote-1",
      workspaceIdentity: buildRemoteWorkspaceIdentity("/srv/app", target),
    }),
  ]);
  const router: ManagedWorktreeRouter = createManagedWorktreeRouter({
    local: local.service,
    sources: () => new Map([[key, remote.service]]),
  });
  router.syncSources();
  await flushTasks();
  assert.ok((await router.listCreations()).some((creation) => creation.id === "remote-1"));
  router.dispose();
  assert.equal(local.disposedCreationsSubscriptions, 1);
  assert.equal(remote.disposedCreationsSubscriptions, 1);
  assert.equal(remote.disposedSettleSubscriptions, 1);
  local.disposeEmitters();
  remote.disposeEmitters();
});

test("设备扫描、占用空间与删除权限使用真实 git 仓库、文件和 SQLite", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tcode-managed-worktrees-")));
  const source = join(root, "projects", REPO);
  const dataBaseDir = join(root, "data");
  const worktree = join(dataBaseDir, ".tcode", "worktrees", BUCKET, REPO);
  const stackRoot = join(root, "stack");
  await mkdir(source, { recursive: true });
  await mkdir(stackRoot, { recursive: true });
  await writeFile(join(source, "README.md"), "hello worktree\n");
  await execFileAsync("git", ["init", "-q"], { cwd: source });
  await execFileAsync(
    "git",
    ["-c", "user.name=TCode Test", "-c", "user.email=test@example.com", "add", "."],
    {
      cwd: source,
    },
  );
  await execFileAsync(
    "git",
    ["-c", "user.name=TCode Test", "-c", "user.email=test@example.com", "commit", "-qm", "init"],
    { cwd: source },
  );
  await mkdir(join(dataBaseDir, ".tcode", "worktrees", BUCKET), { recursive: true });
  await execFileAsync("git", ["worktree", "add", "--detach", worktree, "HEAD"], { cwd: source });

  const stack = createProjectStack(stackRoot);
  let changeEvents = 0;
  let removedPath: string | null = null;
  let releaseRemoval: (() => void) | null = null;
  const realOrFakeGit = createGitWorktreeRepo({
    commandProvider: createGitCommandProvider(),
    dataBaseDir: () => dataBaseDir,
  });
  let holdRemoval = false;
  const git: GitWorktreeRepo = {
    ...realOrFakeGit,
    async remove(request) {
      removedPath = request.path;
      if (holdRemoval) {
        const gate = deferred<void>();
        releaseRemoval = gate.resolve;
        await gate.promise;
      }
      return await realOrFakeGit.remove(request);
    },
  };
  const measureDirectory = async (path: string): Promise<ManagedWorktreeUsage> => {
    let bytes = 0;
    let lastModifiedAt: number | null = null;
    const walk = async (directory: string) => {
      const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const entryPath = join(directory, entry.name);
        if (entry.isDirectory()) {
          await walk(entryPath);
        } else {
          const info = await stat(entryPath).catch(() => null);
          if (!info) continue;
          bytes += info.size;
          if (lastModifiedAt === null || info.mtimeMs > lastModifiedAt) {
            lastModifiedAt = info.mtimeMs;
          }
        }
      }
    };
    await walk(path);
    return { bytes, lastModifiedAt };
  };
  const ports: ManagedWorktreeServicePorts = {
    repository: stack.storage.repository,
    git,
    removalGate: createWorktreeRemovalGate(),
    runtime: {
      hasTerminalsUnder: async () => false,
      releaseSessionsUnder: async () => ({ released: [], busy: [] }),
      measureDirectory,
    },
    agent: {
      supportsWorktreeCwd: async () => true,
      sendCommand: async () =>
        ({ status: "accepted", commandId: "cmd-1", sessionId: "sess-new" }) as never,
      queryCommandResult: async () => "unknown",
    },
    afterChange: async () => undefined,
  };
  const { inventory } = createManagedWorktreeServices(ports);
  const subscription = inventory.onDidChangeWorktrees(() => {
    changeEvents += 1;
  });
  try {
    const project = await openDirectory(stack, source);
    const initial = await inventory.listWorktrees();
    assert.equal(initial.length, 1);
    const entry = initial[0]!;
    assert.equal(entry.path, await realpath(worktree));
    assert.equal(entry.bucket, BUCKET);
    assert.equal(entry.name, REPO);
    assert.equal(entry.state, "ok");
    assert.equal(entry.dirty, false);
    assert.equal(entry.supportsConfirmedTaskRemoval, true);
    assert.equal(entry.creating, false);
    assert.equal(entry.removal, null);
    assert.equal(entry.project?.id, project.id);
    const usage = await inventory.measureWorktree({ path: entry.path });
    assert.ok(usage);
    assert.ok(usage.bytes > 0);
    assert.equal(typeof usage.lastModifiedAt, "number");
    assert.equal(await inventory.measureWorktree({ path: join(root, "not-managed") }), null);

    const repository = await stack.storage.repository();
    repository.reserveCreatedTask({
      task: { workspacePath: source, taskId: "sess-wt-1" },
      projectId: project.id,
      cwd: entry.path,
      worktreeRoot: entry.path,
    });
    const withTask = await inventory.listWorktrees();
    assert.equal(withTask[0]?.tasks[0]?.taskId, "sess-wt-1");
    assert.equal(withTask[0]?.project?.id, project.id);

    await writeFile(join(entry.path, "untracked.txt"), "changed\n");
    assert.deepEqual(await inventory.removeWorktree({ path: entry.path }), {
      ok: false,
      error: { code: "worktree-dirty" },
    });
    assert.deepEqual(await inventory.removeWorktree({ path: entry.path, force: true }), {
      ok: false,
      error: { code: "worktree-in-use", detail: "tasks" },
    });
    assert.deepEqual(
      await inventory.removeWorktree({
        path: entry.path,
        force: true,
        confirmedTaskIds: ["other-task"],
      }),
      { ok: false, error: { code: "worktree-in-use", detail: "tasks" } },
    );
    assert.equal(removedPath, null);

    holdRemoval = true;
    const accepted = await inventory.removeWorktree({
      path: entry.path,
      force: true,
      confirmedTaskIds: ["sess-wt-1"],
    });
    assert.deepEqual(accepted, { ok: true });
    const removing = await inventory.listWorktrees();
    assert.equal(removing[0]?.removal?.status, "removing");
    assert.equal(changeEvents >= 1, true);
    assert.deepEqual(
      await inventory.removeWorktree({
        path: entry.path,
        force: true,
        confirmedTaskIds: ["sess-wt-1"],
      }),
      { ok: false, error: { code: "worktree-in-use", detail: "removing" } },
    );
    assert.ok(releaseRemoval);
    releaseRemoval();
    holdRemoval = false;
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const current = await inventory.listWorktrees();
      if (current.length === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.deepEqual(await inventory.listWorktrees(), []);
    assert.equal(
      await stat(entry.path).then(
        () => true,
        () => false,
      ),
      false,
    );
    assert.equal(removedPath, entry.path);
  } finally {
    subscription.dispose();
    stack.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test("删除中拒绝重复删除，后台失败写入结构化删除记录，创建中的 worktree 不允许删除", async () => {
  const worktreeRoot = "/data/worktrees/3f2a/app";
  const createGate = deferred<void>();
  const removeGate = deferred<
    { ok: true } | { ok: false; error: { code: "git-failed"; detail: string } }
  >();
  let gitCreateStarted = false;
  const git: GitWorktreeRepo = {
    async scan() {
      return [
        {
          path: worktreeRoot,
          bucket: "3f2a",
          name: "app",
          sourceRoot: "/srv/app",
          state: "ok",
          head: "abc123",
          branchName: null,
          commitSubject: "init",
          dirty: false,
          createdAt: 10,
        },
      ];
    },
    async create(_request, options) {
      gitCreateStarted = true;
      options?.onPathAllocated?.(worktreeRoot);
      await createGate.promise;
      return {
        ok: true,
        cwd: worktreeRoot,
        worktree: { path: worktreeRoot, bucket: "3f2a", sourceRoot: "/srv/app", head: "abc123" },
      };
    },
    async remove() {
      return await removeGate.promise;
    },
    async prune() {},
    async listStartRefs() {
      return null;
    },
    async isDirty() {
      return false;
    },
    async resolveManagedWorktree(path) {
      return { worktreeRoot: path, sourceRoot: "/srv/app" };
    },
    async resolveOrphanWorktree() {
      return null;
    },
  };
  const { worktrees, inventory } = createManagedWorktreeServices({
    git,
    removalGate: createWorktreeRemovalGate(),
    async repository() {
      return {
        readTree: () => ({
          projects: [
            {
              id: "project-1",
              deleted: false,
              roots: [{ rootPath: "/srv/app", isPrimary: true }],
            },
          ],
        }),
        listTasksByWorktree: () => [],
        reserveCreatedTask: () => ({
          workspacePath: "/srv/app",
          taskId: "sess-1",
          projectId: "project-1",
          cwd: worktreeRoot,
          worktreeRoot,
          additionalDirectories: [],
        }),
        releaseReservedTask: () => "released" as const,
      } as unknown as Awaited<ReturnType<ManagedWorktreeServicePorts["repository"]>>;
    },
    runtime: {
      hasTerminalsUnder: async () => false,
      releaseSessionsUnder: async () => ({ released: [], busy: [] }),
      measureDirectory: async () => ({ bytes: 1, lastModifiedAt: 1 }),
    },
    agent: {
      supportsWorktreeCwd: async () => true,
      sendCommand: async () =>
        ({ status: "accepted", commandId: "cmd-1", sessionId: "sess-1" }) as never,
      queryCommandResult: async () => "unknown",
    },
  });
  let changes = 0;
  const subscription = inventory.onDidChangeWorktrees(() => {
    changes += 1;
  });
  try {
    const started = await worktrees.startNewTask({
      workspacePath: "/srv/app",
      projectId: "project-1",
      ref: null,
      envelope: {
        commandId: "cmd-1",
        clientId: "client-1",
        sessionId: null,
        type: "createSession",
        payload: { firstInput: { text: "hello" } },
        issuedAt: 1,
      },
    });
    assert.equal(started.ok, true);
    for (let attempt = 0; attempt < 50 && !gitCreateStarted; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(gitCreateStarted, true);
    const creatingEntries = await inventory.listWorktrees();
    assert.equal(creatingEntries[0]?.creating, true);
    assert.deepEqual(await inventory.removeWorktree({ path: worktreeRoot }), {
      ok: false,
      error: { code: "worktree-in-use", detail: "creating" },
    });
    createGate.resolve();

    // 等待创建完成并结束记录，再验证后台删除失败写回删除记录。
    for (
      let attempt = 0;
      attempt < 100 && (await worktrees.listCreations()).length > 0;
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const accepted = await inventory.removeWorktree({ path: worktreeRoot });
    assert.deepEqual(accepted, { ok: true });
    assert.deepEqual(await inventory.removeWorktree({ path: worktreeRoot }), {
      ok: false,
      error: { code: "worktree-in-use", detail: "removing" },
    });
    removeGate.resolve({ ok: false, error: { code: "git-failed", detail: "后台删除失败" } });
    const deadline = Date.now() + 2000;
    let failedEntry = await inventory.listWorktrees();
    while (Date.now() < deadline && failedEntry[0]?.removal?.status !== "failed") {
      await new Promise((resolve) => setTimeout(resolve, 10));
      failedEntry = await inventory.listWorktrees();
    }
    assert.deepEqual(failedEntry[0]?.removal, {
      status: "failed",
      error: { code: "git-failed", detail: "后台删除失败" },
    });
    assert.ok(changes >= 2);
  } finally {
    subscription.dispose();
  }
});

test("残留 worktree 只清理空目录，未知内容、任务、重解析点与源仓库缺失均受保护", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tcode-orphan-worktrees-")));
  const source = join(root, "projects", REPO);
  const dataBaseDir = join(root, "data");
  const worktreesRoot = join(dataBaseDir, ".tcode", "worktrees");
  const worktree = join(worktreesRoot, BUCKET, REPO);
  const worktree2 = join(worktreesRoot, "3f2b", REPO);
  const stackRoot = join(root, "stack");
  await mkdir(source, { recursive: true });
  await mkdir(stackRoot, { recursive: true });
  await writeFile(join(source, "README.md"), "hello orphan worktree\n");
  await execFileAsync("git", ["init", "-q"], { cwd: source });
  await execFileAsync(
    "git",
    ["-c", "user.name=TCode Test", "-c", "user.email=test@example.com", "add", "."],
    { cwd: source },
  );
  await execFileAsync(
    "git",
    ["-c", "user.name=TCode Test", "-c", "user.email=test@example.com", "commit", "-qm", "init"],
    { cwd: source },
  );
  await mkdir(join(worktreesRoot, BUCKET), { recursive: true });
  await mkdir(join(worktreesRoot, "3f2b"), { recursive: true });
  await execFileAsync("git", ["worktree", "add", "--detach", worktree, "HEAD"], { cwd: source });
  await execFileAsync("git", ["worktree", "add", "--detach", worktree2, "HEAD"], { cwd: source });

  const stack = createProjectStack(stackRoot);
  const realGit = createGitWorktreeRepo({
    commandProvider: createGitCommandProvider(),
    dataBaseDir: () => dataBaseDir,
  });
  let released: { released: string[]; busy: string[] } = { released: [], busy: [] };
  const ports: ManagedWorktreeServicePorts = {
    repository: stack.storage.repository,
    git: realGit,
    removalGate: createWorktreeRemovalGate(),
    runtime: {
      hasTerminalsUnder: async () => false,
      releaseSessionsUnder: async () => released,
      measureDirectory: async () => ({ bytes: 0, lastModifiedAt: null }),
    },
    agent: {
      supportsWorktreeCwd: async () => true,
      sendCommand: async () =>
        ({ status: "accepted", commandId: "cmd-1", sessionId: "sess-new" }) as never,
      queryCommandResult: async () => "unknown",
    },
    afterChange: async () => undefined,
  };
  const { inventory } = createManagedWorktreeServices(ports);
  const waitGone = async (path: string) => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const exists = await stat(path).then(
        () => true,
        () => false,
      );
      if (!exists) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`目录在超时前未被删除: ${path}`);
  };
  try {
    const project = await openDirectory(stack, source);
    const repository = await stack.storage.repository();

    // 手工删除 .git 但目录仍含工作区文件：不能识别为可清理的残留目录，也不能递归强删。
    await unlink(join(worktree, ".git"));
    assert.equal(
      (await inventory.listWorktrees()).some(
        (entry) => entry.path === worktree && entry.state === "removal-leftover",
      ),
      false,
    );
    assert.deepEqual(await inventory.removeWorktree({ path: worktree, force: true }), {
      ok: false,
      error: { code: "not-managed" },
    });
    assert.equal(await stat(join(worktree, "README.md")).then(() => true), true);

    // 清空后是删除未完成的空目录；分类后新出现的未知文件同样阻止删除。
    await unlink(join(worktree, "README.md"));
    const leftoverEntries = await inventory.listWorktrees();
    const leftover = leftoverEntries.find((entry) => entry.path === worktree);
    assert.ok(leftover);
    assert.equal(leftover.path, worktree);
    assert.equal(leftover.state, "removal-leftover");
    await writeFile(join(worktree, "late.txt"), "must survive\n");
    assert.deepEqual(
      await inventory.removeWorktree({ path: worktree, force: true, confirmedTaskIds: [] }),
      { ok: false, error: { code: "not-managed" } },
    );
    assert.equal(await stat(join(worktree, "late.txt")).then(() => true), true);
    await unlink(join(worktree, "late.txt"));

    repository.reserveCreatedTask({
      task: { workspacePath: source, taskId: "sess-leftover" },
      projectId: project.id,
      cwd: worktree,
      worktreeRoot: worktree,
    });
    assert.deepEqual(await inventory.removeWorktree({ path: worktree }), {
      ok: false,
      error: { code: "worktree-in-use", detail: "tasks" },
    });
    assert.deepEqual(
      await inventory.removeWorktree({
        path: worktree,
        force: true,
        confirmedTaskIds: ["other-task"],
      }),
      { ok: false, error: { code: "worktree-in-use", detail: "tasks" } },
    );
    released = { released: ["sess-released-unconfirmed"], busy: [] };
    assert.deepEqual(
      await inventory.removeWorktree({
        path: worktree,
        force: true,
        confirmedTaskIds: ["sess-leftover"],
      }),
      { ok: false, error: { code: "worktree-in-use", detail: "tasks" } },
    );
    released = { released: [], busy: [] };
    assert.deepEqual(
      await inventory.removeWorktree({
        path: worktree,
        force: true,
        confirmedTaskIds: ["sess-leftover"],
      }),
      { ok: true },
    );
    await waitGone(worktree);

    // 受管布局中的目录联接指向外部内容时不能被列出或删除，目标内容保持不变。
    const outside = join(root, "outside-junction");
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, "secret.txt"), "keep junction target\n");
    const bucketDir = join(worktreesRoot, BUCKET);
    await mkdir(bucketDir, { recursive: true });
    const junctionPath = join(bucketDir, "linked");
    await symlink(outside, junctionPath, process.platform === "win32" ? "junction" : "dir");
    assert.equal(
      (await inventory.listWorktrees()).some((entry) => entry.path === junctionPath),
      false,
    );
    assert.deepEqual(await inventory.removeWorktree({ path: junctionPath, force: true }), {
      ok: false,
      error: { code: "not-managed" },
    });
    assert.equal(await stat(join(outside, "secret.txt")).then(() => true), true);

    // 源仓库缺失：必须显式 force，任务确认列表必须匹配；嵌套目录联接只删除链接本身。
    const outsideNested = join(root, "outside-nested");
    await mkdir(outsideNested, { recursive: true });
    await writeFile(join(outsideNested, "nested-secret.txt"), "keep nested target\n");
    await symlink(
      outsideNested,
      join(worktree2, "nested-link"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await unlink(join(worktree2, ".git"));
    await writeFile(
      join(worktree2, ".git"),
      `gitdir: ${join(root, "missing-admin-dir")}\n`,
      "utf8",
    );
    const sourceMissingEntries = await inventory.listWorktrees();
    const sourceMissing = sourceMissingEntries.find((entry) => entry.path === worktree2);
    assert.ok(sourceMissing);
    assert.equal(sourceMissing.state, "source-missing");
    repository.reserveCreatedTask({
      task: { workspacePath: source, taskId: "sess-source-missing" },
      projectId: project.id,
      cwd: worktree2,
      worktreeRoot: worktree2,
    });
    assert.deepEqual(
      await inventory.removeWorktree({
        path: worktree2,
        confirmedTaskIds: ["sess-source-missing"],
      }),
      { ok: false, error: { code: "worktree-dirty" } },
    );
    assert.deepEqual(
      await inventory.removeWorktree({
        path: worktree2,
        force: true,
        confirmedTaskIds: ["other-task"],
      }),
      { ok: false, error: { code: "worktree-in-use", detail: "tasks" } },
    );
    assert.deepEqual(
      await inventory.removeWorktree({
        path: worktree2,
        force: true,
        confirmedTaskIds: ["sess-source-missing"],
      }),
      { ok: true },
    );
    await waitGone(worktree2);
    assert.equal(await stat(join(outsideNested, "nested-secret.txt")).then(() => true), true);
  } finally {
    stack.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
