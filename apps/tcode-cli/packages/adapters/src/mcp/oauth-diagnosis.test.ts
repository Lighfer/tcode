import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { OAuthDiscoveryState } from "@modelcontextprotocol/client";
import { createSharedTCodeCredentialStore } from "../auth/shared-credentials.js";
import {
  McpOAuthNotAdvertisedError,
  runMcpInteractiveAuthorizationWithDiagnosis,
} from "./oauth-diagnosis.js";
import type {
  McpInteractiveAuthorizationOutcome,
  runMcpInteractiveAuthorization,
} from "./oauth-interactive.js";
import { saveDiscoveryRecord } from "./oauth-shared.js";

type InteractiveInput = Parameters<typeof runMcpInteractiveAuthorization>[0];
type InteractiveRunner = typeof runMcpInteractiveAuthorization;

const KEY_PREFIX = "mcp-oauth-diagnosis-test";

/** 没有任何 OAuth 元数据的 discovery 记录：对应只认静态令牌的服务器。 */
const EMPTY_DISCOVERY: OAuthDiscoveryState = { authorizationServerUrl: "http://127.0.0.1:9" };

async function createFixture(t: TestContext) {
  // 凭据库放进临时目录，不触碰真实的用户凭据文件。
  const dir = await mkdtemp(join(tmpdir(), "tcode-mcp-oauth-diagnosis-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const credentialStore = createSharedTCodeCredentialStore({
    filePath: join(dir, "credentials.json"),
    env: { TCODE_CREDENTIAL_SECRET: "oauth-diagnosis-test-secret" },
  });
  const createInput = (overrides: Partial<InteractiveInput> = {}): InteractiveInput => ({
    config: { type: "authorization_code" },
    credentialStore,
    keyPrefix: KEY_PREFIX,
    serverName: "static-token-http",
    serverUrl: "http://127.0.0.1:9/mcp",
    ...overrides,
  });
  return { credentialStore, createInput };
}

/** 替身授权事务：可选地先展示授权地址，再返回固定结果。 */
function createRunner(
  outcome: McpInteractiveAuthorizationOutcome,
  options: { surfaceAuthorizationUrl?: boolean } = {},
): InteractiveRunner {
  return async (input) => {
    if (options.surfaceAuthorizationUrl) {
      await input.onAuthorizationRequired?.({
        authorizationUrl: "http://127.0.0.1:9/authorize",
        redirectUrl: "http://127.0.0.1:1/callback",
        serverName: input.serverName,
      });
    }
    return outcome;
  };
}

test("没有 OAuth 元数据且授权地址未展示：换成 McpOAuthNotAdvertisedError，原始失败保留在 cause", async (t) => {
  const { credentialStore, createInput } = await createFixture(t);
  await saveDiscoveryRecord(credentialStore, KEY_PREFIX, EMPTY_DISCOVERY);
  const original = new Error("registration endpoint returned 404");

  const outcome = await runMcpInteractiveAuthorizationWithDiagnosis(
    createInput(),
    createRunner({ status: "failed", error: original }),
  );

  assert.equal(outcome.status, "failed");
  assert.ok(outcome.status === "failed" && outcome.error instanceof McpOAuthNotAdvertisedError);
  assert.equal((outcome.error as Error).cause, original);
  assert.match((outcome.error as Error).message, /Authorization header/);
  assert.match((outcome.error as Error).message, /static-token-http/);
});

test("授权地址已展示后失败（等待超时、拒绝授权）：结果原样返回，调用方的回调仍被转发", async (t) => {
  const { credentialStore, createInput } = await createFixture(t);
  // 老式服务器没有元数据但可用默认端点完成 OAuth：此时记录同样是空的，不能据此判为静态令牌。
  await saveDiscoveryRecord(credentialStore, KEY_PREFIX, EMPTY_DISCOVERY);
  const failed: McpInteractiveAuthorizationOutcome = {
    status: "failed",
    error: new Error("OAuth authorization timed out"),
  };
  const surfaced: string[] = [];

  const outcome = await runMcpInteractiveAuthorizationWithDiagnosis(
    createInput({
      onAuthorizationRequired: (context) => {
        surfaced.push(context.authorizationUrl);
      },
    }),
    createRunner(failed, { surfaceAuthorizationUrl: true }),
  );

  assert.equal(outcome, failed);
  assert.deepEqual(surfaced, ["http://127.0.0.1:9/authorize"]);
});

test("403 权限不足触发的重新授权（step-up）：服务器此前走过 OAuth，结果原样返回", async (t) => {
  const { credentialStore, createInput } = await createFixture(t);
  await saveDiscoveryRecord(credentialStore, KEY_PREFIX, EMPTY_DISCOVERY);
  const failed: McpInteractiveAuthorizationOutcome = {
    status: "failed",
    error: new Error("step-up failed"),
  };

  const outcome = await runMcpInteractiveAuthorizationWithDiagnosis(
    createInput({ forceReauthorization: true }),
    createRunner(failed),
  );

  assert.equal(outcome, failed);
});

test("discovery 记录里有受保护资源元数据或授权服务器元数据：结果原样返回", async (t) => {
  const { credentialStore, createInput } = await createFixture(t);
  const failed: McpInteractiveAuthorizationOutcome = {
    status: "failed",
    error: new Error("registration rejected"),
  };
  const withResourceMetadata = {
    authorizationServerUrl: "http://127.0.0.1:9",
    resourceMetadata: { resource: "http://127.0.0.1:9/mcp" },
  } as OAuthDiscoveryState;
  const withServerMetadata = {
    authorizationServerUrl: "http://127.0.0.1:9",
    authorizationServerMetadata: {
      issuer: "http://127.0.0.1:9",
      authorization_endpoint: "http://127.0.0.1:9/authorize",
      token_endpoint: "http://127.0.0.1:9/token",
      response_types_supported: ["code"],
    },
  } as OAuthDiscoveryState;

  for (const discovery of [withResourceMetadata, withServerMetadata]) {
    await saveDiscoveryRecord(credentialStore, KEY_PREFIX, discovery);

    const outcome = await runMcpInteractiveAuthorizationWithDiagnosis(
      createInput(),
      createRunner(failed),
    );

    assert.equal(outcome, failed);
  }
});

test("没有 discovery 记录（例如连不上服务器）：无法判断，结果原样返回", async (t) => {
  const { createInput } = await createFixture(t);
  const failed: McpInteractiveAuthorizationOutcome = {
    status: "failed",
    error: new Error("connect ECONNREFUSED 127.0.0.1:9"),
  };

  const outcome = await runMcpInteractiveAuthorizationWithDiagnosis(
    createInput(),
    createRunner(failed),
  );

  assert.equal(outcome, failed);
});

test("授权成功、已被其他事务完成或仍在等待：结果原样返回", async (t) => {
  const { credentialStore, createInput } = await createFixture(t);
  await saveDiscoveryRecord(credentialStore, KEY_PREFIX, EMPTY_DISCOVERY);
  const outcomes: McpInteractiveAuthorizationOutcome[] = [
    { status: "authorized" },
    { status: "already-authorized" },
    { status: "pending", authorizationUrl: "http://127.0.0.1:9/authorize" },
  ];

  for (const expected of outcomes) {
    const outcome = await runMcpInteractiveAuthorizationWithDiagnosis(
      createInput(),
      createRunner(expected),
    );

    assert.equal(outcome, expected);
  }
});
