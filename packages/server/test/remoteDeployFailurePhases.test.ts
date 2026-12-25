import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import type { IRemoteBackend, StdioStream } from "../src/remote/backend.js";
import { connectRemote } from "../src/remote/connect.js";
import { deployServerBundle } from "../src/remote/remoteAssetDeployDecision.js";
import { buildWslArgs } from "../src/remote/wsl-backend.js";
import { RemoteDeployError } from "../src/remote/deployShared.js";
import { createTarGzArchive } from "../src/remote/localTarGz.js";
import {
  ensureRemoteReleaseDirFromCdn,
  fetchRemoteAssetManifestRefFromCdn,
} from "../src/remote/remoteAssetCache.js";
import {
  fetchRemoteDownloadManifest,
  LocalUploadAssetInstaller,
  RemoteDownloadAssetInstaller,
} from "../src/remote/remoteAssetInstaller.js";

test("WSL 身份和部署命令只由显式 Bash 展开一次，保留目标发行版、用户和本地变量", () => {
  const command = 'tar_tool=$(command -v tar) && printf "tar=%s\\n" "$tar_tool"';
  assert.deepEqual(buildWslArgs(["bash", "-lc", command], "Debian", "developer"), [
    "-d",
    "Debian",
    "-u",
    "developer",
    "--exec",
    "bash",
    "-lc",
    command,
  ]);
  const identity = ["bash", "--noprofile", "--norc", "-c", 'printf "%s\\n" "$HOME"'];
  assert.deepEqual(buildWslArgs(identity), ["--exec", ...identity]);
});

function createStream(options: {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  neverClose?: boolean;
}): StdioStream {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const events = new EventEmitter();
  const stream: StdioStream = {
    stdin: new PassThrough(),
    stdout,
    stderr,
    onClose(listener) {
      events.on("close", listener);
      return {
        dispose() {
          events.off("close", listener);
        },
      };
    },
  };
  setImmediate(() => {
    if (options.stdout) stdout.write(options.stdout);
    if (options.stderr) stderr.write(options.stderr);
    stdout.end();
    stderr.end();
    if (!options.neverClose) {
      events.emit("close", options.exitCode ?? 0);
    }
  });
  return stream;
}

function createLogger() {
  return {
    log: () => undefined,
    logWarn: () => undefined,
  };
}

function createBackend(overrides: {
  exists?: IRemoteBackend["exists"];
  exec?: IRemoteBackend["exec"];
  upload?: IRemoteBackend["upload"];
}): IRemoteBackend {
  return {
    detect: async () => ({ platform: "linux", arch: "x64" }),
    upload: overrides.upload ?? (async () => undefined),
    exec: overrides.exec ?? (async () => createStream({})),
    exists: overrides.exists ?? (async () => true),
    readFile: async () => "",
    dispose: () => undefined,
  };
}

test("远端 Server 先安装对应平台的两个凭据库包，入口最后写入，保留同级其他依赖", async () => {
  for (const platform of ["linux-arm64", "darwin-x64"]) {
    const abi = platform === "linux-arm64" ? "linux-arm64-gnu" : "darwin-x64";
    const operations: unknown[] = [];
    await deployServerBundle(
      {
        mode: "local-download-upload",
        installDirectory: async (request) => {
          operations.push(request);
        },
        installFile: async (request) => {
          operations.push(request);
        },
      },
      platform,
      true,
    );
    const modules = "node_modules/@napi-rs";
    assert.deepEqual(operations, [
      {
        componentId: "server-bundle",
        sourceRelativePath: `server/${modules}/keyring-${abi}`,
        remoteDir: `~/.tcode/server/${modules}/keyring-${abi}`,
        requiredRelativePaths: ["package.json", `keyring.${abi}.node`],
        optionalSource: true,
        forceRefresh: true,
      },
      {
        componentId: "server-bundle",
        sourceRelativePath: `server/${modules}/keyring`,
        remoteDir: `~/.tcode/server/${modules}/keyring`,
        requiredRelativePaths: ["package.json", "index.js"],
        optionalSource: true,
        forceRefresh: true,
      },
      {
        componentId: "server-bundle",
        sourceRelativePath: "server/tcode-server.cjs",
        remotePath: "~/.tcode/server/tcode-server.cjs",
        forceRefresh: true,
      },
    ]);
  }
});

test("旧 Server 归档无凭据库仍可部署，原生目录有清单却缺少二进制时保持旧入口", async () => {
  const root = await mkdtemp(join(tmpdir(), "tcode-remote-native-"));
  try {
    const server = join(root, "server");
    await mkdir(server);
    await writeFile(join(server, "tcode-server.cjs"), "console.log('old');\n");
    const uploads: string[] = [];
    const installer = new LocalUploadAssetInstaller(
      createBackend({
        upload: async (localPath) => {
          uploads.push(localPath);
        },
      }),
      { releaseDir: root, platformArch: "linux-x64", version: "0.0.23" },
      createLogger(),
    );
    await deployServerBundle(installer, "linux-x64", false);
    assert.deepEqual(uploads, [join(server, "tcode-server.cjs")]);
    const native = join(server, "node_modules/@napi-rs/keyring-linux-x64-gnu");
    await mkdir(native, { recursive: true });
    await writeFile(
      join(native, "package.json"),
      JSON.stringify({
        name: "@napi-rs/keyring-linux-x64-gnu",
        main: "keyring.linux-x64-gnu.node",
      }),
    );
    await assert.rejects(deployServerBundle(installer, "linux-x64", false), {
      code: "ENOENT",
      path: join(native, "keyring.linux-x64-gnu.node"),
    });
    assert.deepEqual(uploads, [join(server, "tcode-server.cjs")]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function assertDeployFailure(
  task: Promise<unknown>,
  expected: { phase: string; code: string },
): Promise<RemoteDeployError> {
  try {
    await task;
    assert.fail("预期远端部署失败，但调用成功返回");
  } catch (error) {
    assert.ok(error instanceof RemoteDeployError, `预期 RemoteDeployError，实际=${String(error)}`);
    assert.equal(error.phase, expected.phase);
    assert.equal(error.code, expected.code);
    assert.ok(error.cause !== undefined, "必须保留底层 cause");
    return error;
  }
}

async function createArchiveFixture(workDir: string): Promise<Buffer> {
  const sourceDir = join(workDir, "source");
  await mkdir(sourceDir, { recursive: true });
  await writeFile(join(sourceDir, "tcode-server.cjs"), "console.log('ok');\n");
  const archivePath = join(workDir, "component.tar.gz");
  await createTarGzArchive(archivePath, [{ sourcePath: sourceDir, archivePath: "server" }]);
  return await readFile(archivePath);
}

test("本地 HTTP 资源链路按真实阶段分类下载、校验、解压和安装失败", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "tcode-remote-phases-"));
  const archive = await createArchiveFixture(workDir);
  const validSha256 = "a".repeat(64);
  const mode = { artifact: "ok" as "ok" | "http-error" | "corrupt", sha256: validSha256 };
  const server = createServer((request, response) => {
    const url = request.url ?? "/";
    if (url.endsWith("/manifest-linux-x64.json")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          schemaVersion: 1,
          appVersion: "1.2.3",
          platformArch: "linux-x64",
          components: [
            {
              id: "server-bundle",
              version: "1.0.0",
              sha256: mode.sha256,
              artifactPath: "components/server-bundle/server.tar.gz",
              mount: "server",
            },
          ],
        }),
      );
      return;
    }
    if (url.endsWith("/components/server-bundle/server.tar.gz")) {
      if (mode.artifact === "http-error") {
        response.writeHead(503);
        response.end("upstream unavailable");
        return;
      }
      response.writeHead(200, { "content-type": "application/gzip" });
      response.end(mode.artifact === "corrupt" ? Buffer.from("not-a-gzip-archive") : archive);
      return;
    }
    response.writeHead(404);
    response.end("not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const baseOptions = {
    remoteCdnBaseUrl: baseUrl,
    remoteCacheDir: join(workDir, "cache"),
    version: "1.2.3",
    platformArch: "linux-x64",
    componentIds: ["server-bundle"],
  };

  try {
    mode.artifact = "http-error";
    await assertDeployFailure(ensureRemoteReleaseDirFromCdn(baseOptions, createLogger()), {
      phase: "download",
      code: "remote-download-failed",
    });

    mode.artifact = "ok";
    mode.sha256 = "b".repeat(64);
    await assertDeployFailure(
      ensureRemoteReleaseDirFromCdn(
        { ...baseOptions, remoteCacheDir: join(workDir, "cache-verify") },
        createLogger(),
      ),
      { phase: "verify", code: "remote-verify-failed" },
    );

    mode.artifact = "corrupt";
    mode.sha256 = createHash("sha256").update(Buffer.from("not-a-gzip-archive")).digest("hex");
    await assertDeployFailure(
      ensureRemoteReleaseDirFromCdn(
        { ...baseOptions, remoteCacheDir: join(workDir, "cache-extract") },
        createLogger(),
      ),
      { phase: "extract", code: "remote-extract-failed" },
    );

    mode.artifact = "ok";
    mode.sha256 = createHash("sha256").update(archive).digest("hex");
    const installCacheDir = join(workDir, "cache-install");
    await mkdir(join(installCacheDir, "components"), { recursive: true });
    await writeFile(join(installCacheDir, "components", "server-bundle"), "occupied");
    await assertDeployFailure(
      ensureRemoteReleaseDirFromCdn(
        { ...baseOptions, remoteCacheDir: installCacheDir },
        createLogger(),
      ),
      { phase: "install", code: "remote-install-failed" },
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(workDir, { recursive: true, force: true });
  }
});

test("本地上传安装器把上传失败和最终替换失败归入对应阶段", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "tcode-remote-upload-"));
  const releaseDir = join(workDir, "release");
  await mkdir(join(releaseDir, "node", "linux-x64"), { recursive: true });
  await writeFile(join(releaseDir, "node", "linux-x64", "node"), "binary");
  const installerOptions = { releaseDir, platformArch: "linux-x64", version: "1.2.3" };

  try {
    const uploadError = new Error("upload channel broken");
    const uploadInstaller = new LocalUploadAssetInstaller(
      createBackend({
        upload: async () => {
          throw uploadError;
        },
      }),
      installerOptions,
      createLogger(),
    );
    const uploadFailure = await assertDeployFailure(
      uploadInstaller.installFile({
        componentId: "node-runtime",
        sourceRelativePath: "node/linux-x64/node",
        remotePath: "~/.tcode/server/node",
        executable: true,
      }),
      { phase: "upload", code: "remote-upload-failed" },
    );
    assert.equal(uploadFailure.cause, uploadError);

    let execCount = 0;
    const installInstaller = new LocalUploadAssetInstaller(
      createBackend({
        exec: async (command) => {
          execCount += 1;
          if (command.includes("rm -f")) {
            return createStream({});
          }
          if (execCount === 1) {
            return createStream({});
          }
          return createStream({ exitCode: 1, stderr: "remote replace failed" });
        },
      }),
      installerOptions,
      createLogger(),
    );
    const installFailure = await assertDeployFailure(
      installInstaller.installFile({
        componentId: "node-runtime",
        sourceRelativePath: "node/linux-x64/node",
        remotePath: "~/.tcode/server/node",
        executable: true,
      }),
      { phase: "install", code: "remote-install-failed" },
    );
    assert.match(String(installFailure.message), /remote replace failed/u);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("远端下载安装器从远端命令阶段标记还原校验、解压和安装失败", async () => {
  const manifestRef = {
    manifest: {
      schemaVersion: 1,
      appVersion: "1.2.3",
      platformArch: "linux-x64",
      components: [
        {
          id: "server-bundle",
          version: "1.0.0",
          sha256: "a".repeat(64),
          artifactPath: "components/server-bundle/server.tar.gz",
          mount: "server",
        },
      ],
    },
    releaseBaseCandidatesForComponents: ["http://127.0.0.1:1/1.2.3"],
  };
  const scenarios = [
    {
      stderr: "[tcode-remote-phase:verify]\nsha256 mismatch for server-bundle",
      phase: "verify",
      code: "remote-verify-failed",
    },
    {
      stderr: "tar: invalid archive\n[tcode-remote-phase:extract]",
      phase: "extract",
      code: "remote-extract-failed",
    },
    {
      stderr: "mv: replace failed\n[tcode-remote-phase:install]",
      phase: "install",
      code: "remote-install-failed",
    },
  ] as const;

  for (const scenario of scenarios) {
    let executedCommand = "";
    const installer = new RemoteDownloadAssetInstaller(
      createBackend({
        exists: async () => false,
        exec: async (command) => {
          executedCommand = command;
          return createStream({ exitCode: 1, stderr: scenario.stderr });
        },
      }),
      {
        version: "1.2.3",
        platformArch: "linux-x64",
        remoteCdnBaseUrl: "http://127.0.0.1:1",
        remoteAssetNetwork: {
          fetch: async () => new Response(null, { status: 404 }),
        },
      },
      { download: "curl", tar: "tar", sha256: "sha256sum" },
      createLogger(),
      Promise.resolve(manifestRef),
    );

    await assertDeployFailure(
      installer.installFile({
        componentId: "server-bundle",
        sourceRelativePath: "server/tcode-server.cjs",
        remotePath: "~/.tcode/server/tcode-server.cjs",
      }),
      { phase: scenario.phase, code: scenario.code },
    );
    assert.match(executedCommand, /tcode_phase=download/u);
    assert.match(executedCommand, /tcode_phase=verify/u);
    assert.match(executedCommand, /tcode_phase=extract/u);
    assert.match(executedCommand, /tcode_phase=install/u);
  }
});

test("远端服务启动或握手失败归入 restart 阶段并保留真实原因", async () => {
  const exitedBackend = createBackend({
    exec: async () => createStream({ exitCode: 1, stderr: "server process crashed" }),
  });
  const exitedFailure = await assertDeployFailure(
    connectRemote(exitedBackend, { skipDeploy: true, clientId: "phase-test" }),
    { phase: "restart", code: "remote-restart-failed" },
  );
  assert.match(exitedFailure.message, /server process crashed/u);

  const hangingBackend = createBackend({
    exec: async () => createStream({ neverClose: true }),
  });
  const timeoutFailure = await assertDeployFailure(
    connectRemote(hangingBackend, {
      skipDeploy: true,
      clientId: "phase-test",
      handshakeTimeout: 20,
    }),
    { phase: "restart", code: "remote-restart-failed" },
  );
  assert.match(timeoutFailure.message, /Handshake timeout/iu);
});

test("发布清单下载域名解析失败保留独立错误码，不归类为 SSH 主机不存在", async () => {
  const dnsFailure = Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("getaddrinfo ENOTFOUND release.example.invalid"), {
      code: "ENOTFOUND",
    }),
  });
  const remoteAssetNetwork = {
    fetch: (async () => {
      throw dnsFailure;
    }) as typeof globalThis.fetch,
  };
  const common = {
    remoteCdnBaseUrl: "https://release.example.invalid/tcode",
    version: "4.2.0-dns-test",
    platformArch: "linux-x64",
    manifestRequestTimeoutMs: 100,
    remoteAssetNetwork,
  };
  const results = await Promise.allSettled([
    fetchRemoteAssetManifestRefFromCdn(
      { ...common, remoteCacheDir: join(tmpdir(), "tcode-dns-manifest-cache") },
      createLogger(),
    ),
    fetchRemoteDownloadManifest(common, createLogger()),
  ]);

  for (const result of results) {
    assert.equal(result.status, "rejected");
    const reason = result.status === "rejected" ? result.reason : undefined;
    assert.ok(
      reason instanceof RemoteDeployError,
      `预期 RemoteDeployError，实际=${String(reason)}`,
    );
    assert.equal(reason.phase, "download");
    assert.equal(reason.code, "source-server-release-dns-failed");
  }
});

test("多 CDN 候选中前序 DNS 失败不被后续 HTTP 失败覆盖", async () => {
  const dnsFailure = Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("getaddrinfo ENOTFOUND first.example.invalid"), {
      code: "ENOTFOUND",
    }),
  });
  const remoteAssetNetwork = {
    fetch: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("first.example.invalid")) throw dnsFailure;
      return new Response("server error", { status: 500 });
    }) as typeof globalThis.fetch,
  };
  const common = {
    remoteCdnBaseUrl: "https://first.example.invalid/tcode",
    remoteCdnBaseUrls: [
      "https://first.example.invalid/tcode",
      "https://second.example.invalid/tcode",
    ],
    version: "4.2.0-dns-mixed",
    platformArch: "linux-x64",
    manifestRequestTimeoutMs: 100,
    remoteAssetNetwork,
  };
  const results = await Promise.allSettled([
    fetchRemoteAssetManifestRefFromCdn(
      { ...common, remoteCacheDir: join(tmpdir(), "tcode-dns-mixed-manifest-cache") },
      createLogger(),
    ),
    fetchRemoteDownloadManifest(common, createLogger()),
  ]);

  for (const result of results) {
    assert.equal(result.status, "rejected");
    const reason = result.status === "rejected" ? result.reason : undefined;
    assert.ok(reason instanceof RemoteDeployError);
    assert.equal(reason.phase, "download");
    assert.equal(reason.code, "source-server-release-dns-failed");
  }
});
