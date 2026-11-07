import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommandAck, CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";
import {
  releaseMirroredInteraction,
  resolvedInteractionOfAck,
} from "./pendingInteractionMirror.js";

// 回归：v4 会话不向 Host 投影 legacy session/event 终态，用户通过 resolveInteraction 命令应答后，
// 反向请求镜像（pendingPermissions / pendingUserInputs）从未被移除，诊断计数只增不减。
function envelope(
  type: string,
  payload: unknown,
  sessionId: string | null = "session-1",
): CommandEnvelope {
  return {
    commandId: "command-1",
    clientId: "host-services-test",
    sessionId,
    type,
    payload,
    issuedAt: 1,
  } as CommandEnvelope;
}

function ack(status: CommandAck["status"]): CommandAck {
  return { commandId: "command-1", status, revisionAtDecision: 7 } as CommandAck;
}

const resolveInteraction = (interactionId: unknown) =>
  envelope("resolveInteraction", { interactionId, answer: { optionId: "allowOnce" } });

describe("resolveInteraction 受理后释放 Host 镜像", () => {
  for (const status of ["accepted", "duplicate", "noop"] as const) {
    it(`${status} 视为该交互已收口`, () => {
      assert.deepEqual(resolvedInteractionOfAck(resolveInteraction("request-9"), ack(status)), {
        sessionId: "session-1",
        interactionId: "request-9",
      });
    });
  }

  for (const status of ["rejected", "stale", "failed"] as const) {
    it(`${status} 说明请求仍未收口，不释放镜像`, () => {
      assert.equal(resolvedInteractionOfAck(resolveInteraction("request-9"), ack(status)), null);
    });
  }

  it("其它命令类型不触发释放", () => {
    assert.equal(
      resolvedInteractionOfAck(
        envelope("sendText", { text: "hi", interactionId: "request-9" }),
        ack("accepted"),
      ),
      null,
    );
  });

  it("缺少 sessionId 或 interactionId 的命令不猜测关联", () => {
    assert.equal(
      resolvedInteractionOfAck(
        envelope("resolveInteraction", { interactionId: "request-9", answer: {} }, null),
        ack("accepted"),
      ),
      null,
    );
    assert.equal(resolvedInteractionOfAck(resolveInteraction(undefined), ack("accepted")), null);
    assert.equal(resolvedInteractionOfAck(resolveInteraction(""), ack("accepted")), null);
  });
});

describe("镜像项只允许所属 client 移除", () => {
  const clientA = { name: "client-a" };
  const clientB = { name: "client-b" };

  it("同一 client 移除对应请求并保留其它请求", () => {
    const entries = new Map([
      ["workspace\u0000session-1\u0000request-1", { client: clientA }],
      ["workspace\u0000session-1\u0000request-2", { client: clientA }],
    ]);

    assert.equal(
      releaseMirroredInteraction(entries, "workspace\u0000session-1\u0000request-1", clientA),
      true,
    );
    assert.deepEqual([...entries.keys()], ["workspace\u0000session-1\u0000request-2"]);
  });

  it("旧 client 不能删除新 client 重新登记的同名请求", () => {
    const key = "workspace\u0000session-1\u0000request-1";
    const entries = new Map([[key, { client: clientB }]]);

    assert.equal(releaseMirroredInteraction(entries, key, clientA), false);
    assert.equal(entries.size, 1);
  });

  it("请求不存在时不报错", () => {
    assert.equal(releaseMirroredInteraction(new Map(), "missing", clientA), false);
  });
});
