import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { importRepoModule } from "./repoModules.js";

interface PlatformInfo {
  platform: string;
  archiveSuffix: string;
  architecture: string;
  elfMachine: number;
}
interface PackageFilesModule {
  resolvePlatform(platform: string): PlatformInfo;
  packageName(version: string, platform: string): string;
  platformOfDockerArch(architecture: string): string;
  imageTags(version: string): string[];
  formatSha256Sums(entries: Array<{ name: string; sha256: string }>): string;
  renderLoadScript(): string;
  renderReadme(options: { version: string; platform: string }): string;
  normalizeLineEndings(text: string): string;
}

const files = await importRepoModule<PackageFilesModule>(
  "apps/tcode-hub/scripts/image-package/packageFiles.mjs",
);
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

describe("镜像包命名与平台", () => {
  it("解析受支持的平台并给出 ELF 机器码", () => {
    assert.deepEqual(files.resolvePlatform("linux/arm64"), {
      platform: "linux/arm64",
      archiveSuffix: "linux-arm64",
      architecture: "arm64",
      elfMachine: 183,
    });
    assert.deepEqual(files.resolvePlatform("linux/amd64"), {
      platform: "linux/amd64",
      archiveSuffix: "linux-amd64",
      architecture: "amd64",
      elfMachine: 62,
    });
  });

  it("拒绝未支持的平台，而不是生成无法自检的包", () => {
    for (const platform of ["linux/riscv64", "windows/amd64", "arm64", ""]) {
      assert.throws(() => files.resolvePlatform(platform), /不支持的平台/, platform);
    }
  });

  it("包名与镜像标签由版本和平台唯一决定", () => {
    assert.equal(files.packageName("0.0.6", "linux/arm64"), "tcode-hub-0.0.6-linux-arm64");
    assert.deepEqual(files.imageTags("0.0.6"), ["tcode-hub:0.0.6", "tcode-hub:latest"]);
  });

  it("把 docker 报告的原生架构映射为平台，无法识别时报错", () => {
    assert.equal(files.platformOfDockerArch("x86_64"), "linux/amd64");
    assert.equal(files.platformOfDockerArch("aarch64"), "linux/arm64");
    assert.throws(() => files.platformOfDockerArch("riscv64"), /无法识别的 docker 架构/);
  });
});

describe("SHA256SUMS", () => {
  it("按文件名排序，使用 sha256sum -c 兼容的两空格格式", () => {
    const [a, b] = [sha256("a"), sha256("b")];
    assert.equal(
      files.formatSha256Sums([
        { name: "image.tar", sha256: b },
        { name: "compose.yaml", sha256: a },
      ]),
      `${a}  compose.yaml\n${b}  image.tar\n`,
    );
  });

  it("拒绝不是 64 位十六进制的摘要", () => {
    assert.throws(() => files.formatSha256Sums([{ name: "image.tar", sha256: "abc" }]), /SHA-256/);
  });
});

describe("包内文本", () => {
  it("统一为 LF 换行", () => {
    assert.equal(files.normalizeLineEndings("a\r\nb\rc\n"), "a\nb\nc\n");
  });

  it("加载脚本先校验再加载，且不含 CR", () => {
    const script = files.renderLoadScript();
    assert.match(script, /^#!\/bin\/sh\n/);
    assert.match(script, /set -eu/);
    assert.match(script, /cd "\$\(dirname "\$0"\)"/);
    assert.ok(
      script.indexOf("sha256sum -c SHA256SUMS") < script.indexOf("docker load -i image.tar"),
      "必须先校验再加载",
    );
    assert.equal(script.includes("\r"), false);
    assert.ok(script.endsWith("\n"));
  });

  it("说明文本给出完整的部署、验证与升级步骤，且不含 CR", () => {
    const readme = files.renderReadme({ version: "0.0.6", platform: "linux/arm64" });
    for (const expected of [
      "tcode-hub-0.0.6-linux-arm64.tar.gz",
      "--strip-components=1 -C /opt/tcode-hub",
      "sh load-image.sh",
      "mkdir -p data/static",
      "docker compose up -d",
      "/healthz",
      "node hub.mjs doctor",
      "HUB_PUBLIC_URL",
      "tcode-hub:0.0.6",
      "固定容器名",
      "含按日汇总表的版本首次启动要读取并汇总全部用量明细",
      "升级前预留约 300 MB 空间",
      "部署目录中的旧 compose.yaml",
    ]) {
      assert.ok(readme.includes(expected), `说明文本缺少: ${expected}`);
    }
    assert.equal(readme.includes("\r"), false);
    assert.ok(readme.endsWith("\n"));
  });
});
