import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

test("stdio tap 在透传原始字节的同时对凭据请求与响应载荷脱敏", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stdio-tap-credential-"));
  const tapScriptPath = resolve(import.meta.dirname, "../../../scripts/dev/tcode-stdio-tap.mjs");
  const request = JSON.stringify({
    jsonrpc: "2.0",
    id: "crypto-1",
    method: "interaction/requestCredentialCipher",
    params: { requestId: "opaque-request-id", operation: "encrypt", value: "SYNTHETIC_SECRET_A" },
  });
  const response = JSON.stringify({
    jsonrpc: "2.0",
    id: "crypto-1",
    result: { requestId: "opaque-request-id", result: { ok: true, value: "SYNTHETIC_SECRET_B" } },
  });
  const normal = JSON.stringify({ jsonrpc: "2.0", method: "runtime/status", params: {} });

  try {
    const childCode = `process.stdout.write(${JSON.stringify(`${request}\n${normal}\n`)}); let input = ''; process.stdin.on('data', c => input += c); process.stdin.on('end', () => { if (input !== ${JSON.stringify(`${response}\n`)}) process.exitCode = 42; else process.stdout.write('input-matched\\n'); });`;
    const child = spawn(
      process.execPath,
      [
        tapScriptPath,
        "--workspace-key",
        "test",
        "--log-dir",
        dir,
        "--",
        process.execPath,
        "-e",
        childCode,
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let replied = false;
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (!replied && stdout.includes(normal)) {
        replied = true;
        child.stdin.end(`${response}\n`);
      }
    });
    const code = await new Promise<number | null>((done, reject) => {
      child.once("error", reject);
      child.once("close", done);
    });
    assert.equal(code, 0);
    assert.equal(stdout, `${request}\n${normal}\ninput-matched\n`);
    const workspaceEntries = await readdir(dir);
    assert.equal(workspaceEntries.length > 0, true);
    const workspace = join(dir, workspaceEntries[0]!);
    const latest = (await readFile(join(workspace, "latest.txt"), "utf8")).trim();
    const rawLog = await readFile(latest, "utf8");
    assert.equal(rawLog.includes("SYNTHETIC_SECRET_A"), false);
    assert.equal(rawLog.includes("SYNTHETIC_SECRET_B"), false);
    assert.equal(rawLog.includes("opaque-request-id"), false);
    const records = rawLog
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { method?: string; raw?: string });
    assert.equal(records.find((record) => record.method === "runtime/status")?.raw, normal);
    assert.equal(
      records.some((record) => record.method === "interaction/requestCredentialCipher"),
      true,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
