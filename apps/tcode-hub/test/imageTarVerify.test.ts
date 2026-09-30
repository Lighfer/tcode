import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { importRepoModule } from "./repoModules.js";
import { buildTar, elfBinary, type TarFixtureEntry } from "./tarFixtures.js";

interface VerifyResult {
  ok: boolean;
  problems: string[];
  summary: {
    layerCount: number;
    appFileCount: number;
    architecture: string;
    nodeElfMachine: number;
  };
}
interface VerifyModule {
  verifyImageTar(options: {
    imageTarPath: string;
    platform: string;
    tags: string[];
    distDir: string;
  }): Promise<VerifyResult>;
}

const { verifyImageTar } = await importRepoModule<VerifyModule>(
  "apps/tcode-hub/scripts/image-package/verifyImageTar.mjs",
);

const LONG_ASSET = `assets/${"chunk-".repeat(20)}abc.js`;
const DIST_FILES: Record<string, string> = {
  "hub.mjs": "console.log('hub');",
  "web/index.html": "<!doctype html>",
  [`web/${LONG_ASSET}`]: "export {};",
  "admin/index.html": "<!doctype html>",
  "admin/assets/index-abc.js": "export {};",
};
const TAGS = ["tcode-hub:0.0.6", "tcode-hub:latest"];
const AARCH64 = 183;
const X86_64 = 62;

interface FixtureOptions {
  nodeMachine?: number;
  busyboxMachine?: number;
  architecture?: string;
  repoTags?: string[];
  entrypoint?: string[];
  env?: string[];
  imageFiles?: Record<string, string>;
  overrideLayer?: TarFixtureEntry[];
}

const sha256 = (data: Buffer): string => createHash("sha256").update(data).digest("hex");
const blobName = (data: Buffer): string => `blobs/sha256/${sha256(data)}`;

/** 构造与 `docker buildx --output type=docker` 同结构的归档：层为 gzip 或未压缩 tar，manifest.json 排在最后。 */
async function writeFixture(
  root: string,
  options: FixtureOptions = {},
): Promise<{ imageTarPath: string; distDir: string }> {
  const baseLayer = gzipSync(
    buildTar([
      { name: "usr/local/bin/node", data: elfBinary(options.nodeMachine ?? AARCH64, 4096) },
      { name: "bin/busybox", data: elfBinary(options.busyboxMachine ?? AARCH64, 1024) },
    ]),
  );
  const imageFiles = options.imageFiles ?? DIST_FILES;
  const appLayer = buildTar([
    { name: "app/", type: "5" },
    ...Object.entries(imageFiles).map(([path, data]) => ({ name: `app/${path}`, data })),
  ]);
  const layers = [baseLayer, appLayer];
  if (options.overrideLayer) layers.push(gzipSync(buildTar(options.overrideLayer)));

  const config = Buffer.from(
    JSON.stringify({
      architecture: options.architecture ?? "arm64",
      os: "linux",
      config: {
        Entrypoint: options.entrypoint ?? ["node", "hub.mjs"],
        Cmd: ["serve"],
        WorkingDir: "/app",
        Env: options.env ?? [
          "PATH=/usr/local/bin",
          "HUB_HOST=0.0.0.0",
          "HUB_PORT=51234",
          "HUB_DATA_DIR=/data",
        ],
      },
    }),
  );
  const manifest = Buffer.from(
    JSON.stringify([
      {
        Config: blobName(config),
        RepoTags: options.repoTags ?? TAGS,
        Layers: layers.map(blobName),
      },
    ]),
  );
  const outer = buildTar([
    { name: "blobs/", type: "5" },
    { name: "blobs/sha256/", type: "5" },
    { name: blobName(config), data: config },
    ...layers.map((layer) => ({ name: blobName(layer), data: layer })),
    { name: "manifest.json", data: manifest },
    { name: "oci-layout", data: '{"imageLayoutVersion":"1.0.0"}' },
  ]);

  const imageTarPath = join(root, "image.tar");
  await writeFile(imageTarPath, outer);
  const distDir = join(root, "dist");
  for (const [path, data] of Object.entries(DIST_FILES)) {
    await mkdir(dirname(join(distDir, path)), { recursive: true });
    await writeFile(join(distDir, path), data);
  }
  return { imageTarPath, distDir };
}

describe("镜像归档静态自检", () => {
  const roots: string[] = [];

  after(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  });

  async function verify(options: FixtureOptions = {}, platform = "linux/arm64", tags = TAGS) {
    const root = await mkdtemp(join(tmpdir(), "tcode-hub-verify-"));
    roots.push(root);
    const { imageTarPath, distDir } = await writeFixture(root, options);
    return verifyImageTar({ imageTarPath, platform, tags, distDir });
  }

  it("标签、架构、ELF 与应用文件全部一致时通过，并汇总检查结果", async () => {
    const result = await verify();
    assert.deepEqual(result.problems, []);
    assert.equal(result.ok, true);
    assert.deepEqual(result.summary, {
      layerCount: 2,
      appFileCount: 5,
      architecture: "arm64",
      nodeElfMachine: AARCH64,
    });
  });

  it("amd64 目标平台按 x86-64 校验", async () => {
    const result = await verify(
      { nodeMachine: X86_64, busyboxMachine: X86_64, architecture: "amd64" },
      "linux/amd64",
    );
    assert.deepEqual(result.problems, []);
  });

  it("node 二进制架构与目标平台不符时报告，且不因此放过其它问题", async () => {
    const result = await verify({ nodeMachine: X86_64 });
    assert.equal(result.ok, false);
    assert.match(result.problems.join("\n"), /usr\/local\/bin\/node.*62.*183/);
  });

  it("busybox 架构不符时报告", async () => {
    const result = await verify({ busyboxMachine: X86_64 });
    assert.match(result.problems.join("\n"), /bin\/busybox.*62.*183/);
  });

  it("镜像配置的 architecture 与目标平台不符时报告", async () => {
    const result = await verify({ architecture: "amd64" });
    assert.match(result.problems.join("\n"), /architecture.*amd64.*arm64/);
  });

  it("RepoTags 与约定标签不一致时报告", async () => {
    const result = await verify({ repoTags: ["tcode-hub:latest"] });
    assert.match(result.problems.join("\n"), /RepoTags/);
  });

  it("入口命令被改动时报告", async () => {
    const result = await verify({ entrypoint: ["sh"] });
    assert.match(result.problems.join("\n"), /Entrypoint/);
  });

  it("镜像内 hub.mjs 与 dist 不一致时报告", async () => {
    const result = await verify({ imageFiles: { ...DIST_FILES, "hub.mjs": "tampered" } });
    assert.match(result.problems.join("\n"), /app\/hub\.mjs.*不一致/);
  });

  it("镜像缺少 dist 中的文件时报告（含 PAX 长路径文件）", async () => {
    const withoutLong = Object.fromEntries(
      Object.entries(DIST_FILES).filter(([path]) => !path.includes("chunk-")),
    );
    const result = await verify({ imageFiles: withoutLong });
    assert.match(result.problems.join("\n"), /缺失.*chunk-/);
  });

  it("镜像缺少管理页文件时报告", async () => {
    const withoutAdmin = Object.fromEntries(
      Object.entries(DIST_FILES).filter(([path]) => !path.startsWith("admin/")),
    );
    const result = await verify({ imageFiles: withoutAdmin });
    assert.match(result.problems.join("\n"), /缺失.*app\/admin\/index\.html/);
  });

  it("镜像监听相关环境变量被改动时报告", async () => {
    const result = await verify({ env: ["PATH=/usr/local/bin", "HUB_DATA_DIR=/data"] });
    assert.match(result.problems.join("\n"), /环境变量缺少 HUB_HOST=0\.0\.0\.0/);
    assert.match(result.problems.join("\n"), /环境变量缺少 HUB_PORT=51234/);
  });

  it("层内 whiteout 影响被检路径时报告，而不是猜测最终内容", async () => {
    const result = await verify({ overrideLayer: [{ name: "app/web/.wh.index.html" }] });
    assert.match(result.problems.join("\n"), /whiteout.*app\/web\/\.wh\.index\.html/);
  });

  it("镜像内出现 dist 没有的文件时报告", async () => {
    const result = await verify({ imageFiles: { ...DIST_FILES, "web/stale.js": "old" } });
    assert.match(result.problems.join("\n"), /多余.*app\/web\/stale\.js/);
  });

  it("后出现的层覆盖先出现的层", async () => {
    const tampered = await verify({
      overrideLayer: [{ name: "app/hub.mjs", data: "tampered" }],
    });
    assert.match(tampered.problems.join("\n"), /app\/hub\.mjs.*不一致/);

    const restored = await verify({
      imageFiles: { ...DIST_FILES, "hub.mjs": "stale" },
      overrideLayer: [{ name: "app/hub.mjs", data: DIST_FILES["hub.mjs"] }],
    });
    assert.deepEqual(restored.problems, []);
  });
});
