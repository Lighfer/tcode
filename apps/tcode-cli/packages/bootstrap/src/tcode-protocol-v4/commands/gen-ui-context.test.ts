import assert from "node:assert/strict";
import test from "node:test";
import type { CommandEnvelope } from "@tcode/shared/tcode-protocol-v4";
import type { ConversationEditTarget } from "../product-projection.js";
import { inputIntentMetadata, inputIntentMetadataFromCanonical } from "./input-intent.js";
import { buildCanonicalIntent } from "./handlers/canonical-intent-replay.js";

const context = [{ path: "/project/example.html", state: { stage: "entry" } }];
const legacyText = `Question\n\n<untrusted_gen_ui_state>\n${JSON.stringify(context)}\n</untrusted_gen_ui_state>`;

function editEnvelope(payload: Record<string, unknown>): CommandEnvelope {
  return {
    baseRevision: 1,
    clientId: "client-1",
    commandId: "cmd-edit-gen-ui",
    issuedAt: 1,
    sessionId: "session-1",
    type: "editUserQuery",
    payload: {
      target: { rowId: "row-1", entityId: "entity-1" },
      newText: "Question",
      ...payload,
    },
  } as CommandEnvelope;
}

function editTarget(
  intent: Partial<ConversationEditTarget["intent"]> = {},
): ConversationEditTarget {
  return {
    entityId: "entity-1",
    productTurnId: "turn-1",
    transcriptMessageId: "message-1",
    coveredByStableCompact: false,
    intent: {
      kind: "sendText",
      text: "Question",
      attachments: [],
      ...intent,
    },
  };
}

test("输入意图与 canonical intent 显式保留空数组和非空 genUiContext", () => {
  const emptyEnvelope = {
    baseRevision: 1,
    clientId: "client-1",
    commandId: "cmd-send-empty",
    issuedAt: 1,
    sessionId: "session-1",
    type: "sendText",
    payload: { text: "Question", genUiContext: [] },
  } as CommandEnvelope;
  const emptyIntent = inputIntentMetadata(emptyEnvelope, {
    text: "Question",
    requestedDelivery: "startNow",
    genUiContext: [],
  });
  assert.deepEqual(emptyIntent.genUiContext, []);

  const canonical = inputIntentMetadataFromCanonical(emptyEnvelope, {
    kind: "sendText",
    text: "Question",
    requestedDelivery: "startNow",
    admittedDelivery: "startNow",
    genUiContext: context,
    provenance: { sourceCommandId: "source-1" },
  } as never);
  assert.deepEqual(canonical.genUiContext, context);
  assert.equal(canonical.kind, "sendText");
});

test("编辑旧尾块正文时 canonical intent 分离正文与快照，显式空数组保留字面文本", () => {
  const legacyIntent = buildCanonicalIntent(
    {} as never,
    editEnvelope({ newText: legacyText }),
    editTarget(),
    legacyText,
    [],
    false,
  );
  assert.equal(legacyIntent.text, "Question");
  assert.deepEqual(legacyIntent.genUiContext, context);

  const literalIntent = buildCanonicalIntent(
    {} as never,
    editEnvelope({ newText: legacyText, genUiContext: [] }),
    editTarget(),
    legacyText,
    [],
    false,
  );
  assert.equal(literalIntent.text, legacyText);
  assert.deepEqual(literalIntent.genUiContext, []);
});

test("编辑未携带新状态时沿用原 canonical 快照，显式空数组可清空旧快照", () => {
  const preserved = buildCanonicalIntent(
    {} as never,
    editEnvelope({ newText: "Edited" }),
    editTarget({ text: legacyText, genUiContext: context }),
    "Edited",
    [],
    false,
  );
  assert.equal(preserved.text, "Edited");
  assert.deepEqual(preserved.genUiContext, context);

  const cleared = buildCanonicalIntent(
    {} as never,
    editEnvelope({ newText: "Edited", genUiContext: [] }),
    editTarget({ text: "Question", genUiContext: context }),
    "Edited",
    [],
    false,
  );
  assert.equal(cleared.text, "Edited");
  assert.deepEqual(cleared.genUiContext, []);
});
