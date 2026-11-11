import assert from "node:assert/strict";
import test from "node:test";
import type { SessionId } from "@tcode/contracts";
import type { SessionRequestIdentityPort } from "../types.js";
import { deriveChildClientPorts } from "./child-client-ports.js";

const context = {
  agentId: "agent-1",
  agentType: "general",
  childSessionId: "child-ledger-session" as SessionId,
  description: "子代理",
  parentSessionId: "root-session" as SessionId,
};

test("子 runtime 沿用父的会话归属端口，归属不被改写成子会话账本 ID", () => {
  const port: SessionRequestIdentityPort = {
    resolve: () => ({ sessionId: "root-session", projectName: "项目甲" }),
  };

  const derived = deriveChildClientPorts({ sessionRequestIdentityPort: port }, context);

  assert.equal(derived.sessionRequestIdentityPort, port);
  assert.deepEqual(derived.sessionRequestIdentityPort?.resolve(), {
    sessionId: "root-session",
    projectName: "项目甲",
  });
});

test("父没有会话归属端口时，子也没有该字段", () => {
  const derived = deriveChildClientPorts({}, context);

  assert.equal("sessionRequestIdentityPort" in derived, false);
});
