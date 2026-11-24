import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  createSystemCredentialCipher,
  enablePrivateFileKeyFallback,
} from "@tcode/shared/credential-security";
import { createCredentialService } from "../src/credential/credentialService.js";
import { scopeCredentialServiceForRpc } from "../src/credential/credential.js";
import { setDataBaseDir } from "../src/paths.js";
import { spawnWindowsRuntimeHost } from "../src/windows-runtime-host/index.js";

async function createTempDir(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tcode-cred-host-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("spawnWindowsRuntimeHost 在缺少 tcode-runtime-host.exe 时返回明确环境错误", async (t) => {
  const dir = await createTempDir(t);
  const previous = process.env.TCODE_RUNTIME_HOST_PATH;
  process.env.TCODE_RUNTIME_HOST_PATH = join(dir, "missing-tcode-runtime-host.exe");
  t.after(() => {
    if (previous === undefined) delete process.env.TCODE_RUNTIME_HOST_PATH;
    else process.env.TCODE_RUNTIME_HOST_PATH = previous;
  });

  await assert.rejects(
    spawnWindowsRuntimeHost({
      command: "node",
      args: ["-v"],
      cwd: dir,
      env: process.env,
      signal: new AbortController().signal,
    }),
    /tcode-runtime-host\.exe.*TCODE_RUNTIME_HOST_PATH/u,
  );
});

test("createSystemCredentialCipher 在系统 Keyring 不可用且开启回退后可安全读写 enc:v2 凭据与恢复损坏容器", async (t) => {
  const dir = await createTempDir(t);
  setDataBaseDir(dir);
  t.after(() => setDataBaseDir(null));
  const credFile = join(dir, ".tcode/v2/credentials.json");
  let fallbackTriggered = 0;
  enablePrivateFileKeyFallback({
    onFallback: () => {
      fallbackTriggered += 1;
    },
  });

  const failingKeyStore = {
    async get() {
      throw new Error("no system keyring");
    },
    async set() {
      throw new Error("no system keyring");
    },
  };
  const cipher = createSystemCredentialCipher({
    filePath: credFile,
    env: {},
    keyStore: failingKeyStore,
  });
  const service = createCredentialService({ cipherProvider: cipher });

  await service.save("apiKey:hub", "secret-token-123");
  assert.ok(fallbackTriggered >= 1);
  assert.equal(await service.load("apiKey:hub"), "secret-token-123");
  const rawSaved = await readFile(credFile, "utf8");
  assert.ok(rawSaved.includes("enc:v2:"));

  const rpcScoped = scopeCredentialServiceForRpc(service, false);
  await assert.rejects(rpcScoped.inspectStore(), /local Desktop/u);

  // 破坏凭据文件触发损坏检测与指纹确认恢复。
  await writeFile(credFile, "{broken-json", "utf8");
  const inspected = await service.inspectStore();
  assert.equal(inspected.status, "corrupt");
  if (inspected.status === "corrupt") {
    const wrong = await service.recoverStore("0".repeat(64));
    assert.equal(wrong.status, "changed");
    const recovered = await service.recoverStore(inspected.fingerprint);
    assert.equal(recovered.status, "recovered");
    assert.equal((await service.inspectStore()).status, "healthy");
  }
});
