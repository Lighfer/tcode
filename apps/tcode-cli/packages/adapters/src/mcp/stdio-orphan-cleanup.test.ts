import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMcpAdapter } from "./index.js";

// 根进程已退出、后代仍然遗留时，只有 Job Object 能找到它们：taskkill /T 沿父进程链寻找，
// 根进程一旦不在就无从下手。仅 Windows 有 Job Object，其他平台没有对应行为。
const windowsOnly = { skip: process.platform !== "win32" };

// 模拟一个启动后不做 MCP 握手的 stdio 服务：先等 Job Object 挂入完成，再派生一个独立的
// 孙进程并把 pid 追加到文件里，随后自己退出，把孙进程留成孤儿。
const ORPHAN_SERVER_SCRIPT = [
  'const { spawn } = require("node:child_process");',
  'const { appendFileSync } = require("node:fs");',
  "const pidFile = process.argv[1];",
  "setTimeout(() => {",
  '  const grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {',
  '    detached: true, stdio: "ignore", windowsHide: true,',
  "  });",
  "  grandchild.unref();",
  '  appendFileSync(pidFile, grandchild.pid + "\\n");',
  "  setTimeout(() => process.exit(0), 100);",
  "}, 300);",
].join("\n");

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntil(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return predicate();
}

function readPids(pidFile: string): number[] {
  try {
    return readFileSync(pidFile, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => Number(line));
  } catch {
    return [];
  }
}

test("连接失败的回收会结束根进程已退出后遗留的后代", windowsOnly, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-mcp-orphan-"));
  const pidFile = join(dir, "grandchildren.txt");
  appendFileSync(pidFile, "");
  const adapter = createMcpAdapter({ env: process.env });
  t.after(async () => {
    for (const pid of readPids(pidFile)) {
      if (isAlive(pid)) process.kill(pid);
    }
    await adapter.close();
    await rm(dir, { force: true, recursive: true });
  });

  const status = await adapter.connectServer("orphan-fixture", {
    args: ["-e", ORPHAN_SERVER_SCRIPT, pidFile],
    command: process.execPath,
    timeoutMs: 15_000,
    type: "stdio",
  });

  assert.notEqual(status.status, "connected");
  const pids = readPids(pidFile);
  assert.ok(pids.length >= 1, "夹具没有启动过孙进程，测试没有覆盖到目标场景");
  for (const pid of pids) {
    assert.ok(
      await waitUntil(() => !isAlive(pid), 3000),
      `连接失败回收后遗留的孙进程 ${pid} 仍然存活`,
    );
  }
});
