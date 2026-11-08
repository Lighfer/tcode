import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  resetCapturedTCodeCuaBrokerCredentialsForTest,
  sanitizeTCodeRuntimeEnv,
} from "@tcode/shared/runtime-env";
import type { RunContext } from "@tcode/shared-types";
import { runPluginHostCommand } from "./plugin-host-command.js";

test("Hub 的共享宿主在导入前保留来源校验，并在 main 调用期间恢复 broker", async () => {
  const parent = fileURLToPath(
    new URL("../../../../../.agent-runtime/tests/computer-use/", import.meta.url),
  );
  await mkdir(parent, { recursive: true });
  // 宿主入口脚本放在本用例独享的临时目录里，结束时整体删除。
  const root = await mkdtemp(join(parent, "plugin-host-"));
  const entry = `${root}/server.mjs`;
  await writeFile(
    entry,
    'export async function main(){if(!process.env.TCODE_CUA_PERMISSION_BROKER_SOCKET)throw new Error("宿主未取得 broker")};',
  );
  const savedId = process.env.TCODE_PLUGIN_ID;
  const savedMarker = process.env.TCODE_CUA_NODE_REPL_HOST;
  let errors = "";
  const context = {
    argv: [],
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: {
      write: (text: string) => {
        errors += text;
        return true;
      },
    },
  } as unknown as RunContext;
  try {
    sanitizeTCodeRuntimeEnv({
      TCODE_CUA_PERMISSION_BROKER_SOCKET: "fixture-broker-socket",
      TCODE_CUA_PLUGIN_AUTHORITY: "fixture-config-origin",
    });
    process.env.TCODE_CUA_NODE_REPL_HOST = "1";
    process.env.TCODE_PLUGIN_ID = "computer-use@tcode-hub";
    assert.equal(await runPluginHostCommand(context, [entry]), 0, errors);
    process.env.TCODE_PLUGIN_ID = "computer-use@personal";
    const untrusted = `${root}/untrusted.mjs`;
    await writeFile(untrusted, 'throw new Error("不可信模块已被导入");');
    assert.equal(await runPluginHostCommand(context, [untrusted]), 1);
    assert.match(errors, /may only launch the trusted shared node_repl host/);
    assert.doesNotMatch(errors, /不可信模块已被导入/);
  } finally {
    resetCapturedTCodeCuaBrokerCredentialsForTest();
    if (savedId === undefined) delete process.env.TCODE_PLUGIN_ID;
    else process.env.TCODE_PLUGIN_ID = savedId;
    if (savedMarker === undefined) delete process.env.TCODE_CUA_NODE_REPL_HOST;
    else process.env.TCODE_CUA_NODE_REPL_HOST = savedMarker;
    await rm(root, { recursive: true, force: true });
  }
});
