import assert from "node:assert/strict";
import test from "node:test";
import type { SessionModelTransition } from "@tcode/shared/tcode-protocol-v4";
import { resolveFallbackDraftSelection } from "../src/v4/composer/onlineModelFallback.js";

const PRIMARY = { providerId: "qa-fixture", modelId: "tcode-qa-fixture" };
const FALLBACK = {
  providerId: "hub:endpoint-1",
  modelId: "Qwen3.8-27B",
  options: { reasoningLevel: "xhigh" },
};

function transition(overrides: Partial<SessionModelTransition> = {}): SessionModelTransition {
  return {
    eventId: "event-1",
    origin: "turnFallback",
    from: { provider: PRIMARY.providerId, model: PRIMARY.modelId },
    to: { provider: FALLBACK.providerId, model: FALLBACK.modelId },
    ...overrides,
  };
}

test("备用模型已写入投影、草稿仍是主模型时，草稿改成会话的实际选型（含思考档位）", () => {
  const adopted = resolveFallbackDraftSelection({
    transition: transition(),
    sessionConfig: { modelSelection: FALLBACK },
    draftSelection: PRIMARY,
  });

  assert.deepEqual(adopted, FALLBACK);
  // 返回副本，草稿后续修改档位不能回写到会话投影。
  assert.notEqual(adopted, FALLBACK);
  assert.notEqual(adopted?.options, FALLBACK.options);
});

test("草稿选型已不是主模型，说明用户另选过，保留用户的选择", () => {
  const adopted = resolveFallbackDraftSelection({
    transition: transition(),
    sessionConfig: { modelSelection: FALLBACK },
    draftSelection: { providerId: "other", modelId: "third-model" },
  });

  assert.equal(adopted, null);
});

test("投影里的会话选型还不是 transition 的目标模型时不跟随", () => {
  assert.equal(
    resolveFallbackDraftSelection({
      transition: transition(),
      sessionConfig: { modelSelection: PRIMARY },
      draftSelection: PRIMARY,
    }),
    null,
  );
  assert.equal(
    resolveFallbackDraftSelection({
      transition: transition(),
      sessionConfig: { modelSelection: undefined },
      draftSelection: PRIMARY,
    }),
    null,
  );
  assert.equal(
    resolveFallbackDraftSelection({
      transition: transition(),
      sessionConfig: null,
      draftSelection: PRIMARY,
    }),
    null,
  );
});

test("只跟随回合内备用模型，registry 层 fallback 不改草稿", () => {
  assert.equal(
    resolveFallbackDraftSelection({
      transition: transition({ origin: "registryFallback" }),
      sessionConfig: { modelSelection: FALLBACK },
      draftSelection: PRIMARY,
    }),
    null,
  );
});

test("草稿没有选型时直接采用会话的实际选型，输入栏不再显示空白", () => {
  assert.deepEqual(
    resolveFallbackDraftSelection({
      transition: transition(),
      sessionConfig: { modelSelection: FALLBACK },
      draftSelection: undefined,
    }),
    FALLBACK,
  );
});

test("备用模型没有思考档位时不凭空补 options", () => {
  const withoutOptions = { providerId: FALLBACK.providerId, modelId: FALLBACK.modelId };
  const adopted = resolveFallbackDraftSelection({
    transition: transition(),
    sessionConfig: { modelSelection: withoutOptions },
    draftSelection: PRIMARY,
  });

  assert.deepEqual(adopted, withoutOptions);
  assert.equal("options" in (adopted ?? {}), false);
});
