import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import test from "node:test";
import { evaluateMemoryAgentToolPolicy } from "./memory-agent-loop.js";

const rootDir = resolve("/data/tcode/memories");
const workspaceRoot = resolve("/data/workspace");
const workingDirectory = workspaceRoot;

const tools = [
  { name: "Read", sideEffectScope: "read" },
  { name: "Write", sideEffectScope: "workspace" },
  { name: "Edit", sideEffectScope: "workspace" },
  { name: "Bash", sideEffectScope: "exec" },
  { name: "Agent", sideEffectScope: "exec" },
  { name: "WebFetch", sideEffectScope: "network" },
  { name: "mcp__notes__write", sideEffectScope: "exec" },
] as const;

function policy(toolName: string, input: Record<string, unknown>) {
  return evaluateMemoryAgentToolPolicy({
    bashShellSelection: undefined,
    rootDir,
    toolCall: { id: "call-1", name: toolName, input },
    tools: tools as never,
    workingDirectory,
    workspaceRoot,
  });
}

test("后台记忆代理只允许受管目录内的 Markdown 写入与只读工具", () => {
  assert.deepEqual(policy("Read", { file_path: join(rootDir, "MEMORY.md") }), { allowed: true });
  assert.deepEqual(policy("Write", { file_path: join(rootDir, "MEMORY.md"), content: "记忆" }), {
    allowed: true,
  });
  assert.deepEqual(
    policy("Edit", {
      file_path: join(rootDir, "topics", "笔记.md"),
      old_string: "a",
      new_string: "b",
    }),
    { allowed: true },
  );
  assert.equal(
    policy("Write", { file_path: join(rootDir, "notes.txt"), content: "x" }).allowed,
    false,
  );
  assert.equal(
    policy("Write", { file_path: join(workspaceRoot, "src", "app.ts"), content: "x" }).allowed,
    false,
  );
  assert.equal(
    policy("Write", { file_path: join(rootDir, ".git", "config.md"), content: "x" }).allowed,
    false,
  );
  assert.equal(policy("Agent", { prompt: "x" }).allowed, false);
  assert.equal(policy("mcp__notes__write", { text: "x" }).allowed, false);
  assert.equal(policy("WebFetch", { url: "http://127.0.0.1" }).allowed, false);
  assert.equal(policy("NotRegistered", {}).allowed, false);
});

test("后台记忆代理 Bash 仅放行只读命令与受管 Markdown 的非递归删除", () => {
  assert.equal(policy("Bash", { command: "ls -la" }).allowed, true);
  assert.equal(
    policy("Bash", { command: `rm ${JSON.stringify(join(rootDir, "MEMORY.md"))}` }).allowed,
    true,
  );
  assert.equal(
    policy("Bash", { command: `rm -rf ${JSON.stringify(join(rootDir, "MEMORY.md"))}` }).allowed,
    false,
  );
  assert.equal(
    policy("Bash", { command: `rm ${JSON.stringify(join(workspaceRoot, "secret.md"))}` }).allowed,
    false,
  );
  assert.equal(policy("Bash", { command: "curl http://127.0.0.1" }).allowed, false);
});
