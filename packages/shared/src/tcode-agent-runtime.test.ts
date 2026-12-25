import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { TCODE_AGENT_RUNTIME } from "./tcode-agent-runtime.js";

test("远端组件使用的 Agent 版本与实际打入桌面包的 CLI 一致", async () => {
  const cli = new URL("../../../apps/tcode-cli/package.json", import.meta.url);
  const { version } = JSON.parse(await readFile(cli, "utf8"));
  assert.equal(TCODE_AGENT_RUNTIME.version, version);
});
