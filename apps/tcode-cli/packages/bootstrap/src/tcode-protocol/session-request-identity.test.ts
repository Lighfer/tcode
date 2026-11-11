import assert from "node:assert/strict";
import test from "node:test";
import { createSessionRequestIdentityPort } from "./session-request-identity.js";

test("会话记录尚未绑定时只返回会话 ID", () => {
  const port = createSessionRequestIdentityPort("session-root", () => undefined);

  assert.deepEqual(port.resolve(), { sessionId: "session-root" });
});

test("会话没有所属项目时不带项目名", () => {
  const port = createSessionRequestIdentityPort("session-root", () => ({}));

  assert.deepEqual(port.resolve(), { sessionId: "session-root" });
});

test("项目名每次从会话记录读取，记录更新后立即生效", () => {
  const record: { projectName?: string } = {};
  const port = createSessionRequestIdentityPort("session-root", () => record);

  record.projectName = "智能文档解析";
  assert.deepEqual(port.resolve(), { sessionId: "session-root", projectName: "智能文档解析" });

  record.projectName = "另一个项目";
  assert.deepEqual(port.resolve(), { sessionId: "session-root", projectName: "另一个项目" });

  delete record.projectName;
  assert.deepEqual(port.resolve(), { sessionId: "session-root" });
});
