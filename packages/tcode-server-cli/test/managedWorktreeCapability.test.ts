import assert from "node:assert/strict";
import test from "node:test";
import { ServiceCollection } from "@tcode/services";
import { serverRemoteInfoSchema } from "@tcode/shared";
import { createCoreHttpServer } from "../src/server-core/http.js";

test("Core HTTP server-info 声明 managedWorktrees 能力", async () => {
  const server = await createCoreHttpServer(new ServiceCollection(), {
    host: "127.0.0.1",
    port: 0,
    serverId: "core-test",
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.port}/api/server-info`);
    assert.equal(response.status, 200);
    const parsed = serverRemoteInfoSchema.parse(await response.json());
    assert.equal(parsed.serverId, "core-test");
    assert.equal(parsed.capabilities.managedWorktrees, true);
  } finally {
    await server.close();
  }
});
