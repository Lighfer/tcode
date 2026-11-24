import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  resolveCmakeCommand,
  resolveRuntimeHostBuild,
  verifyRuntimeHostPe,
} from "../../../scripts/build-windows-runtime-host.mjs";

const source = resolve(import.meta.dirname, "../../../scripts/windows-runtime-host");
const logName = "TCode-process-cleanup.log";
const sentinel = "existing log must survive\r\n";

function launch(executable, args, options = {}) {
  const child = spawn(executable, args, {
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 20000,
    ...options,
  });
  const running = { child, stdout: "", stderr: "" };
  child.stdout.setEncoding("utf8").on("data", (chunk) => (running.stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (running.stderr += chunk));
  // helper 可能先终止目标；随后关闭 stdin 时的 EPIPE 不能成为未处理异常。
  child.stdin.on("error", () => {});
  let spawnError;
  child.once("error", (error) => (spawnError = error));
  running.closed = new Promise((resolveClose) => {
    child.once("close", (code, signal) => resolveClose({ code, signal, error: spawnError }));
  });
  return running;
}

function diagnostic(running) {
  return `stdout:\n${running.stdout}\nstderr:\n${running.stderr}`;
}

async function expectExit(running, code) {
  const result = await running.closed;
  assert.ifError(result.error);
  assert.equal(result.signal, null, diagnostic(running));
  assert.equal(result.code, code, diagnostic(running));
}

function waitForOutput(running, pattern, from = 0) {
  return new Promise((resolveOutput, reject) => {
    const { child } = running;
    const cleanup = () => {
      clearTimeout(timer);
      child.stdout.off("data", check);
      child.off("close", ended);
      child.off("error", failed);
    };
    const failed = (error) => {
      cleanup();
      reject(error);
    };
    const check = () => {
      const match = running.stdout.slice(from).match(pattern);
      if (match) {
        cleanup();
        resolveOutput(match);
      }
    };
    const ended = () =>
      failed(new Error(`Fixture exited before ${pattern}: ${diagnostic(running)}`));
    const timer = setTimeout(
      () => failed(new Error(`Fixture did not report ${pattern}: ${diagnostic(running)}`)),
      5000,
    );
    child.stdout.on("data", check);
    child.once("close", ended);
    child.once("error", failed);
    check();
    if (child.exitCode !== null || child.signalCode !== null) ended();
  });
}

async function startFixture(t, executable, args) {
  const running = launch(executable, args);
  t.after(async () => {
    running.child.stdin.write("q");
    running.child.stdin.end();
    await expectExit(running, 0);
  });
  const ready = await waitForOutput(running, /ready pid=(\d+)[^\r\n]*\r?\n/);
  assert.equal(Number(ready[1]), running.child.pid);
  return running;
}

async function expectAlive(running) {
  const from = running.stdout.length;
  const alive = waitForOutput(running, new RegExp(`alive pid=${running.child.pid}\\r?\\n`), from);
  running.child.stdin.write("p");
  await alive;
  assert.equal(running.child.exitCode, null, diagnostic(running));
}

function expectStage(running, stage, pid, error = 0) {
  assert.match(
    running.stdout,
    new RegExp(`(?:^|\\n)stage=${stage} pid=${pid} win32-error=${error}\\r?\\n`),
    diagnostic(running),
  );
}

test("installer-process-helper 不依赖脚本编译器或外部壳启动", async () => {
  const helper = await readFile(join(source, "installer-process-helper.cpp"), "utf8");
  assert.doesNotMatch(helper, /powershell|pwsh|Add-Type|\.ps1\b/i);
  assert.doesNotMatch(helper, /\b(?:CreateProcess\w*|ShellExecute\w*|WinExec|system|_popen)\s*\(/);
});

test(
  "Windows native installer process helper",
  { skip: process.platform !== "win32", timeout: 180000 },
  async (t) => {
    const work = await mkdtemp(join(tmpdir(), "tcode-installer-process-test-"));
    t.after(() => rm(work, { recursive: true, force: true, maxRetries: 3 }));
    const build = join(work, "build");
    const arch = process.arch;
    const plan = resolveRuntimeHostBuild(arch);
    const cmakeCommand = plan.cmakeCommand ?? resolveCmakeCommand();
    const buildArgs = [
      "--build",
      build,
      ...(plan.multiConfig ? ["--config", "Release"] : []),
      "--target",
      "tcode-installer-process-helper",
      "tcode-installer-process-fixture",
    ];
    for (const args of [
      ["-S", source, "-B", build, ...plan.configureArgs, "-DCMAKE_BUILD_TYPE=Release"],
      buildArgs,
    ]) {
      const cmake = launch(cmakeCommand, args, { timeout: 120000, env: plan.env });
      cmake.child.stdin.end();
      await expectExit(cmake, 0);
    }
    const exeSubdir = plan.multiConfig ? "Release" : "";
    const helper = join(build, exeSubdir, "tcode-installer-process-helper.exe");
    const fixture = join(build, exeSubdir, "tcode-installer-process-fixture.exe");
    for (const executable of [helper, fixture]) {
      verifyRuntimeHostPe(await readFile(executable), arch);
    }
    const emptyPath = join(work, "empty-path");
    await mkdir(emptyPath);
    const baseEnvironment = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^(?:path|temp|tmp)$/i.test(key)),
    );

    async function scenario(tContext) {
      const directory = await mkdtemp(join(work, "case-"));
      const targetDir = join(directory, "target install");
      const otherDir = join(directory, "other install");
      const temp = join(directory, "helper temp");
      await Promise.all([targetDir, otherDir, temp].map((path) => mkdir(path)));
      const basename = `installer-test-${randomUUID()}.exe`;
      const target = join(targetDir, basename);
      const other = join(otherDir, basename);
      await Promise.all([target, other].map((path) => copyFile(fixture, path)));
      const log = join(temp, logName);
      await writeFile(log, sentinel);
      return {
        target,
        other,
        log,
        start: (executable, mode) => startFixture(tContext, executable, [mode]),
        run: async () => {
          assert.deepEqual(await readdir(emptyPath), []);
          const running = launch(helper, [target], {
            cwd: emptyPath,
            env: { ...baseEnvironment, PATH: emptyPath, TEMP: temp, TMP: temp },
          });
          running.child.stdin.end();
          await running.closed;
          return running;
        },
      };
    }

    await t.test("空 PATH 且无目标进程时返回成功", async (tContext) => {
      const context = await scenario(tContext);
      const result = await context.run();
      await expectExit(result, 0);
      expectStage(result, "stop-completed", 0);
    });

    await t.test("其他目录的同名受限进程不被误杀且保持存活", async (tContext) => {
      const context = await scenario(tContext);
      const other = await context.start(context.other, "--restricted");
      assert.match(other.stdout, /terminate-open-error=5 query-open-error=0/);
      const result = await context.run();
      await expectExit(result, 0);
      expectStage(result, "stop-completed", 0);
      assert.doesNotMatch(result.stdout, new RegExp(`pid=${other.child.pid}\\b`));
      await expectAlive(other);
    });

    await t.test("命中目标目录进程并终止，同时保留其他目录进程", async (tContext) => {
      const context = await scenario(tContext);
      const other = await context.start(context.other, "--restricted");
      const target = await context.start(context.target, "--normal");
      const result = await context.run();
      await expectExit(result, 0);
      expectStage(result, "matched", target.child.pid);
      expectStage(result, "exited", target.child.pid);
      expectStage(result, "stop-completed", 0);
      await expectExit(target, 0);
      await expectAlive(other);
      const log = await readFile(context.log, "utf8");
      assert.ok(log.startsWith(sentinel));
      assert.ok(log.endsWith(result.stdout.replace(/\r\n/g, "\n")));
    });

    for (const [mode, stage] of [
      ["--restricted", "terminate-open-failed"],
      ["--deny-query", "query-open-failed"],
    ]) {
      await t.test(
        `目标进程 ${mode} 触发真实 ERROR_ACCESS_DENIED 并返回退出码 2`,
        async (tContext) => {
          const context = await scenario(tContext);
          const target = await context.start(context.target, mode);
          assert.match(target.stdout, /terminate-open-error=5/);
          assert.match(
            target.stdout,
            new RegExp(`query-open-error=${mode === "--deny-query" ? 5 : 0}`),
          );
          const result = await context.run();
          await expectExit(result, 2);
          expectStage(result, stage, target.child.pid, 5);
          assert.doesNotMatch(result.stdout, /stage=stop-completed/);
          await expectAlive(target);
        },
      );
    }

    for (const [mode, openError, writeError] of [
      ["--log-readonly", 5, 0],
      ["--log-exclusive", 32, 0],
      ["--log-append-failure", 0, 33],
    ]) {
      for (const restricted of [false, true]) {
        await t.test(
          `${mode} 在日志文件受阻时仍保持 ${restricted ? "失败(2)" : "成功(0)"}`,
          async (tContext) => {
            const context = await scenario(tContext);
            const holder = await startFixture(tContext, fixture, [mode, context.log]);
            assert.match(
              holder.stdout,
              new RegExp(`log-open-error=${openError} log-write-error=${writeError}`),
            );
            const target = await context.start(
              context.target,
              restricted ? "--restricted" : "--normal",
            );
            const result = await context.run();
            await expectExit(result, restricted ? 2 : 0);
            if (restricted) {
              expectStage(result, "terminate-open-failed", target.child.pid, 5);
              assert.doesNotMatch(result.stdout, /stage=stop-completed/);
              await expectAlive(target);
            } else {
              expectStage(result, "matched", target.child.pid);
              expectStage(result, "exited", target.child.pid);
              expectStage(result, "stop-completed", 0);
              await expectExit(target, 0);
            }
            await expectAlive(holder);
            holder.child.stdin.write("q");
            holder.child.stdin.end();
            await expectExit(holder, 0);
            assert.equal(await readFile(context.log, "utf8"), sentinel);
          },
        );
      }
    }
    assert.deepEqual(await readdir(emptyPath), []);

    await t.test(
      "传入 8.3 短路径时仍可展开为长路径并命中目标进程，且缺失叶节点也能回退完成",
      async (tContext) => {
        const context = await scenario(tContext);
        const tempDir = resolve(context.log, "..");
        const longTarget = realpathSync.native(context.target);
        const shortProbe = launch(
          "cmd.exe",
          ["/d", "/c", `for %I in ("${longTarget}") do @echo %~sI`],
          { cwd: work, windowsVerbatimArguments: true },
        );
        shortProbe.child.stdin.end();
        await expectExit(shortProbe, 0);
        const shortPath = shortProbe.stdout.trim();
        assert.ok(shortPath.length > 0, `expected short path output, got: ${shortProbe.stdout}`);

        const missingUnderShort = join(shortPath.replace(/\\[^\\]+$/, ""), "missing-child.exe");
        const missingResult = launch(helper, [missingUnderShort], {
          cwd: emptyPath,
          env: { ...baseEnvironment, PATH: emptyPath, TEMP: tempDir, TMP: tempDir },
        });
        missingResult.child.stdin.end();
        await expectExit(missingResult, 0);
        expectStage(missingResult, "stop-completed", 0);

        if (shortPath.toLowerCase() === longTarget.toLowerCase()) {
          // 目标卷未开启 8.3 短名生成时跳过短名与长名交叉匹配断言。
          return;
        }

        // 方向 1：目标以长路径启动，helper 传入 8.3 短路径。
        const longRunning = await context.start(longTarget, "--normal");
        const shortArgRun = launch(helper, [shortPath], {
          cwd: emptyPath,
          env: { ...baseEnvironment, PATH: emptyPath, TEMP: tempDir, TMP: tempDir },
        });
        shortArgRun.child.stdin.end();
        await shortArgRun.closed;
        await expectExit(shortArgRun, 0);
        expectStage(shortArgRun, "matched", longRunning.child.pid);
        expectStage(shortArgRun, "exited", longRunning.child.pid);
        expectStage(shortArgRun, "stop-completed", 0);
        await expectExit(longRunning, 0);

        // 方向 2：目标以 8.3 短路径启动，helper 传入长路径。
        const shortRunning = await context.start(shortPath, "--normal");
        const longArgRun = launch(helper, [longTarget], {
          cwd: emptyPath,
          env: { ...baseEnvironment, PATH: emptyPath, TEMP: tempDir, TMP: tempDir },
        });
        longArgRun.child.stdin.end();
        await longArgRun.closed;
        await expectExit(longArgRun, 0);
        expectStage(longArgRun, "matched", shortRunning.child.pid);
        expectStage(longArgRun, "exited", shortRunning.child.pid);
        expectStage(longArgRun, "stop-completed", 0);
        await expectExit(shortRunning, 0);
      },
    );
  },
);
