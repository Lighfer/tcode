import assert from "node:assert/strict";
import test from "node:test";
import {
  CONVERSATION_SHARE_DEVICE_TOKEN_KEY,
  createConversationShareDeviceTokenProvider,
} from "../src/conversation-share/conversationShareDeviceToken.js";

function createMemoryCredentials(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const calls = { load: 0, save: 0 };
  return {
    values,
    calls,
    service: {
      async load(key: string): Promise<string | null> {
        calls.load += 1;
        return values.get(key) ?? null;
      },
      async save(key: string, value: string): Promise<void> {
        calls.save += 1;
        await Promise.resolve();
        values.set(key, value);
      },
    },
  };
}

test("首次调用生成 256 位随机令牌并写入凭据存储", async () => {
  const credentials = createMemoryCredentials();
  const token = await createConversationShareDeviceTokenProvider(credentials.service)();
  assert.match(token, /^[0-9a-f]{64}$/u);
  assert.equal(credentials.values.get(CONVERSATION_SHARE_DEVICE_TOKEN_KEY), token);
});

test("已存储的合法令牌被复用，不再写入", async () => {
  const stored = "a".repeat(64);
  const credentials = createMemoryCredentials({
    [CONVERSATION_SHARE_DEVICE_TOKEN_KEY]: `${stored}\n`,
  });
  const provider = createConversationShareDeviceTokenProvider(credentials.service);
  assert.equal(await provider(), stored);
  assert.equal(credentials.calls.save, 0);
});

test("已存储的令牌格式不合法时重新生成并覆盖", async () => {
  const credentials = createMemoryCredentials({
    [CONVERSATION_SHARE_DEVICE_TOKEN_KEY]: "too short",
  });
  const token = await createConversationShareDeviceTokenProvider(credentials.service)();
  assert.match(token, /^[0-9a-f]{64}$/u);
  assert.equal(credentials.values.get(CONVERSATION_SHARE_DEVICE_TOKEN_KEY), token);
});

test("并发的首次调用得到同一个令牌且只写入一次", async () => {
  const credentials = createMemoryCredentials();
  const provider = createConversationShareDeviceTokenProvider(credentials.service);
  const tokens = await Promise.all([provider(), provider(), provider()]);
  assert.equal(new Set(tokens).size, 1);
  assert.equal(credentials.calls.save, 1);
});

test("凭据存储失败时不缓存失败结果，下一次调用会重试", async () => {
  const credentials = createMemoryCredentials();
  let failNextSave = true;
  const provider = createConversationShareDeviceTokenProvider({
    load: credentials.service.load,
    async save(key, value) {
      if (failNextSave) {
        failNextSave = false;
        throw new Error("磁盘写入失败");
      }
      await credentials.service.save(key, value);
    },
  });
  await assert.rejects(provider(), /磁盘写入失败/u);
  const token = await provider();
  assert.equal(credentials.values.get(CONVERSATION_SHARE_DEVICE_TOKEN_KEY), token);
});
