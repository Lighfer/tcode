import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { clearStagedUploads } from "../src/admin/adminBody.js";
import {
  ADMIN_TOKEN,
  callAdmin,
  createAdminTestHub,
  HUB_ORIGIN,
  type AdminResponse,
} from "./adminFixtures.js";
import { releaseWithIntranetTemplate } from "./catalogFixtures.js";
import { listenOnAddress, type TestHub } from "./helpers.js";

const INSTALLER = Buffer.from("MZ-fake-installer-bytes-0123456789".repeat(40));
const INSTALLER_NAME = "TCode-0.0.6-win-x64.exe";

const sha512Of = (bytes: Buffer | string): string =>
  createHash("sha512").update(bytes).digest("base64");

interface UploadResult {
  path: string;
  size: number;
  sha512: string;
}

interface ListedFile {
  path: string;
  size: number;
  modifiedAt: number;
  managedBy?: string;
}

interface ListResult {
  files: ListedFile[];
  truncated: boolean;
}

/** 生成 electron-updater 风格的更新元数据；files 与顶层 path/sha512 都指向第一个文件。 */
function updateMetadata(
  files: Array<{ url: string; sha512: string; size?: number }>,
  options: { withFiles?: boolean } = {},
): string {
  const [first] = files;
  const lines = ["version: 0.0.6"];
  if (options.withFiles !== false) {
    lines.push("files:");
    for (const file of files) {
      lines.push(`  - url: ${file.url}`, `    sha512: ${file.sha512}`);
      if (file.size !== undefined) lines.push(`    size: ${file.size}`);
    }
  }
  if (first) lines.push(`path: ${first.url}`, `sha512: ${first.sha512}`);
  lines.push("releaseDate: '2026-09-29T00:00:00.000Z'");
  return `${lines.join("\n")}\n`;
}

describe("更新源文件管理", () => {
  let testHub: TestHub;

  beforeEach(async () => {
    testHub = await createAdminTestHub();
  });

  afterEach(async () => {
    await testHub.dispose();
  });

  const put = (
    path: string,
    body: Buffer | string,
    options: { headers?: Record<string, string> } = {},
  ): Promise<AdminResponse<UploadResult>> =>
    callAdmin<UploadResult>(testHub, "PUT", `/static/${path}`, { body, ...options });

  const remove = (path: string) =>
    callAdmin<{ removed: boolean }>(testHub, "DELETE", `/static/${path}`);

  const staticPath = (...segments: string[]): string =>
    join(testHub.hub.paths.staticDir, ...segments);

  const stagedFiles = async (): Promise<string[]> =>
    existsSync(testHub.hub.paths.uploadsDir) ? readdir(testHub.hub.paths.uploadsDir) : [];

  const publicBytes = async (path: string): Promise<Buffer> => {
    const response = await testHub.app.request(`${HUB_ORIGIN}/${path}`);
    assert.equal(response.status, 200, path);
    return Buffer.from(await response.arrayBuffer());
  };

  describe("上传与列表", () => {
    it("上传后返回路径、大小与 sha512，文件可经更新源取回且暂存目录为空", async () => {
      const result = await put(INSTALLER_NAME, INSTALLER);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.data, {
        path: INSTALLER_NAME,
        size: INSTALLER.length,
        sha512: sha512Of(INSTALLER),
      });
      assert.deepEqual(await publicBytes(INSTALLER_NAME), INSTALLER);
      assert.deepEqual(await stagedFiles(), []);
    });

    it("嵌套路径自动创建目录，已存在的文件被替换", async () => {
      const path = "zcode/electron/releases/0.0.6/runtime.zip";
      await put(path, Buffer.from("first"));
      const replaced = await put(path, Buffer.from("second-version"));
      assert.equal(replaced.status, 200);
      assert.equal(await readFile(staticPath(...path.split("/")), "utf8"), "second-version");
    });

    it("文件名可含空格与括号等允许的字符", async () => {
      const result = await put("TCode%200.0.6%20(x64).exe", INSTALLER);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.path, "TCode 0.0.6 (x64).exe");
      assert.ok(existsSync(staticPath("TCode 0.0.6 (x64).exe")));
    });

    it("并发上传互不干扰", async () => {
      const results = await Promise.all([
        put("a.bin", Buffer.alloc(200_000, 1)),
        put("b.bin", Buffer.alloc(200_000, 2)),
      ]);
      assert.deepEqual(
        results.map((result) => result.status),
        [200, 200],
      );
      assert.equal((await readFile(staticPath("a.bin")))[0], 1);
      assert.equal((await readFile(staticPath("b.bin")))[0], 2);
      assert.deepEqual(await stagedFiles(), []);
    });

    it("空请求体返回 400", async () => {
      const result = await put("empty.bin", "");
      assert.equal(result.status, 400);
      assert.equal(existsSync(staticPath("empty.bin")), false);
    });

    it("没有凭据时返回 401 且不写入任何文件", async () => {
      const result = await callAdmin(testHub, "PUT", "/static/x.bin", {
        body: "data",
        credential: null,
      });
      assert.equal(result.status, 401);
      assert.equal(existsSync(staticPath("x.bin")), false);
    });

    it("列出 static 下的普通文件：递归、按路径排序、跳过符号链接", async () => {
      await mkdir(staticPath("zcode", "v1"), { recursive: true });
      await writeFile(staticPath("b.txt"), "bb");
      await writeFile(staticPath("a.txt"), "a");
      await writeFile(staticPath("zcode", "v1", "c.bin"), "ccc");
      const outside = join(testHub.root, "outside.txt");
      await writeFile(outside, "outside");
      await symlink(outside, staticPath("link.txt")).catch(() => undefined);

      const result = await callAdmin<ListResult>(testHub, "GET", "/static");
      assert.equal(result.status, 200);
      assert.deepEqual(
        result.body.data.files.map((file) => [file.path, file.size]),
        [
          ["a.txt", 1],
          ["b.txt", 2],
          ["zcode/v1/c.bin", 3],
        ],
      );
      assert.equal(result.body.data.truncated, false);
      assert.ok(result.body.data.files.every((file) => file.modifiedAt > 0));
    });

    it("超过 2000 项时截断并标记", async () => {
      await Promise.all(
        Array.from({ length: 2005 }, (_, index) =>
          writeFile(staticPath(`f${String(index).padStart(4, "0")}.bin`), "x"),
        ),
      );
      const result = await callAdmin<ListResult>(testHub, "GET", "/static");
      assert.equal(result.body.data.files.length, 2000);
      assert.equal(result.body.data.truncated, true);
      assert.equal(result.body.data.files[0]?.path, "f0000.bin");
    });

    it("模型目录发布文件在列表中标记为由目录发布管理", async () => {
      const release = await releaseWithIntranetTemplate(100);
      await callAdmin(testHub, "PUT", "/catalog", {
        body: JSON.stringify(release),
        headers: { "content-type": "application/json" },
      });
      const result = await callAdmin<ListResult>(testHub, "GET", "/static");
      const entry = result.body.data.files.find(
        (file) => file.path === "zcode/builtin/release.json",
      );
      assert.equal(entry?.managedBy, "catalog");
    });
  });

  describe("路径与保留文件", () => {
    const INVALID_PATHS: Record<string, string> = {
      编码的分隔符: "..%2Fevil.txt",
      反斜杠: "a%5Cb.txt",
      以点开头: "%2Ehidden",
      隐藏目录: "a/.hidden/b.txt",
      以点结尾: "trail.",
      以空格结尾: "space%20",
      以空格开头: "%20lead",
      空段: "a//b.txt",
      NUL字符: "nul%00.txt",
      控制字符: "a%0Ab.txt",
      星号: "a*b.txt",
      冒号: "a%3Ab.txt",
      百分号: "a%25b.txt",
      非ASCII字符: "%E5%90%8D%E7%A7%B0.bin",
      超过八段: `${"s/".repeat(8)}f.txt`,
      单段过长: `${"a".repeat(201)}.txt`,
      总长过长: Array.from({ length: 3 }, () => "a".repeat(190)).join("/"),
      保留给管理台: "admin/x.txt",
      保留给管理台大小写: "%41dmin/x.txt",
      无效百分号编码: "a%zz.txt",
    };

    for (const [label, path] of Object.entries(INVALID_PATHS)) {
      it(`拒绝非法路径：${label}`, async () => {
        const upload = await put(path, "data");
        assert.equal(upload.status, 400, path);
        assert.equal(upload.body.success, false);
        assert.equal((await remove(path)).status, 400, path);
        assert.deepEqual(await stagedFiles(), []);
        assert.deepEqual(await readdir(testHub.hub.paths.staticDir), []);
        assert.equal(existsSync(join(testHub.root, "evil.txt")), false);
      });
    }

    it("编码的 .. 段在 URL 规范化时先被折叠：结果不是匹配不到接口，就是落在 static 内", async () => {
      const unmatched = await put("%2e%2e/evil.txt", "data");
      assert.equal(unmatched.status, 404);
      assert.deepEqual(await readdir(testHub.hub.paths.staticDir), []);

      const folded = await put("a/%2E%2E/evil.txt", "data");
      assert.equal(folded.status, 200);
      assert.equal(folded.body.data.path, "evil.txt");
      assert.deepEqual(await readdir(testHub.hub.paths.staticDir), ["evil.txt"]);
      assert.equal(existsSync(join(testHub.root, "evil.txt")), false);
    });

    it("模型目录发布文件不允许上传或删除（含编码变体）", async () => {
      for (const path of ["zcode/builtin/release.json", "zcode/builtin/%72elease.json"]) {
        const upload = await put(path, "{}");
        assert.equal(upload.status, 409, path);
        assert.match(upload.body.msg, /模型目录/);
        assert.equal((await remove(path)).status, 409, path);
      }
      assert.equal(existsSync(testHub.hub.paths.builtinReleaseFile), false);
    });
  });

  describe("上传上限", () => {
    it("流式累计超过上限时返回 413，不留下部分文件", async () => {
      const small = await createAdminTestHub({ HUB_ADMIN_MAX_UPLOAD_MB: "0.001" });
      try {
        const result = await callAdmin(small, "PUT", "/static/big.bin", {
          body: Buffer.alloc(200_000, 7),
        });
        assert.equal(result.status, 413);
        assert.deepEqual(await readdir(small.hub.paths.staticDir), []);
        const staged = existsSync(small.hub.paths.uploadsDir)
          ? await readdir(small.hub.paths.uploadsDir)
          : [];
        assert.deepEqual(staged, []);
      } finally {
        await small.dispose();
      }
    });

    it("声明的 Content-Length 已超限时直接拒绝", async () => {
      const small = await createAdminTestHub({ HUB_ADMIN_MAX_UPLOAD_MB: "0.001" });
      try {
        const body = Buffer.alloc(4096, 1);
        const result = await callAdmin(small, "PUT", "/static/big.bin", {
          body,
          headers: { "content-length": String(body.length) },
        });
        assert.equal(result.status, 413);
        assert.deepEqual(await readdir(small.hub.paths.staticDir), []);
      } finally {
        await small.dispose();
      }
    });

    it("经真实 HTTP 连接上传：超限返回 413，未超限写入成功且暂存目录为空", async () => {
      const small = await createAdminTestHub({ HUB_ADMIN_MAX_UPLOAD_MB: "0.001" });
      const listening = await listenOnAddress(small.app);
      try {
        const upload = (body: Buffer): Promise<Response> =>
          fetch(`${listening.origin}/admin/api/static/over-http.bin`, {
            method: "PUT",
            headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
            body: new Uint8Array(body),
          });
        assert.equal((await upload(Buffer.alloc(4096, 1))).status, 413);
        assert.equal((await upload(Buffer.alloc(512, 2))).status, 200);
        assert.deepEqual(await readdir(small.hub.paths.staticDir), ["over-http.bin"]);
        assert.deepEqual(await readdir(small.hub.paths.uploadsDir), []);
      } finally {
        await listening.close();
        await small.dispose();
      }
    });

    it("启动清理会删除遗留的暂存文件，目录不存在时不报错", async () => {
      await mkdir(testHub.hub.paths.uploadsDir, { recursive: true });
      await writeFile(join(testHub.hub.paths.uploadsDir, "stale.part"), "x");
      await clearStagedUploads(testHub.hub.paths.uploadsDir);
      assert.deepEqual(await readdir(testHub.hub.paths.uploadsDir), []);
      await clearStagedUploads(join(testHub.root, "no-such-dir"));
    });
  });

  describe("更新元数据校验", () => {
    const installerEntry = (extra: { size?: number } = {}) => ({
      url: INSTALLER_NAME,
      sha512: sha512Of(INSTALLER),
      ...extra,
    });

    it("安装包已上传且 sha512 与大小一致时接受，并可经更新源取回", async () => {
      await put(INSTALLER_NAME, INSTALLER);
      const text = updateMetadata([installerEntry({ size: INSTALLER.length })]);
      const result = await put("latest.yml", text);
      assert.equal(result.status, 200);
      assert.equal((await publicBytes("latest.yml")).toString("utf8"), text);
      const response = await testHub.app.request(`${HUB_ORIGIN}/latest.yml`);
      assert.match(response.headers.get("content-type") ?? "", /^text\/yaml/);
    });

    it("只有顶层 path 与 sha512 的退化格式同样校验", async () => {
      await put(INSTALLER_NAME, INSTALLER);
      const text = updateMetadata([installerEntry()], { withFiles: false });
      assert.equal((await put("latest.yml", text)).status, 200);
      const wrong = updateMetadata([{ url: INSTALLER_NAME, sha512: sha512Of("other") }], {
        withFiles: false,
      });
      assert.equal((await put("latest-mac.yml", wrong)).status, 422);
    });

    it("引用的安装包不存在时返回 422 并提示先上传，元数据不落盘", async () => {
      const result = await put("latest.yml", updateMetadata([installerEntry()]));
      assert.equal(result.status, 422);
      assert.match(result.body.msg, new RegExp(INSTALLER_NAME.replaceAll(".", "\\.")));
      assert.match(result.body.msg, /先上传/);
      assert.equal(existsSync(staticPath("latest.yml")), false);
      assert.deepEqual(await stagedFiles(), []);
    });

    it("sha512 或 size 与已上传文件不一致时返回 422", async () => {
      await put(INSTALLER_NAME, INSTALLER);
      const badHash = await put(
        "latest.yml",
        updateMetadata([{ url: INSTALLER_NAME, sha512: sha512Of("tampered") }]),
      );
      assert.equal(badHash.status, 422);
      assert.match(badHash.body.msg, /sha512/);
      const badSize = await put("latest.yml", updateMetadata([installerEntry({ size: 1 })]));
      assert.equal(badSize.status, 422);
      assert.match(badSize.body.msg, /大小/);
      assert.equal(existsSync(staticPath("latest.yml")), false);
    });

    it("拒绝带协议的地址、父目录引用与绝对路径", async () => {
      await put(INSTALLER_NAME, INSTALLER);
      for (const url of [
        `https://elsewhere.example/${INSTALLER_NAME}`,
        `../${INSTALLER_NAME}`,
        `/${INSTALLER_NAME}`,
        `%2e%2e/${INSTALLER_NAME}`,
      ]) {
        const result = await put(
          "latest.yml",
          updateMetadata([{ url, sha512: sha512Of(INSTALLER) }]),
        );
        assert.equal(result.status, 422, url);
      }
      assert.equal(existsSync(staticPath("latest.yml")), false);
    });

    it("非 YAML 映射、缺少版本或引用、过大的文件都被拒绝", async () => {
      await put(INSTALLER_NAME, INSTALLER);
      const cases: Record<string, string> = {
        非法YAML: "version: [unclosed\n",
        不是映射: "- a\n- b\n",
        缺少版本: `files:\n  - url: ${INSTALLER_NAME}\n    sha512: ${sha512Of(INSTALLER)}\n`,
        缺少引用: "version: 0.0.6\n",
        文件项缺少sha512: `version: 0.0.6\nfiles:\n  - url: ${INSTALLER_NAME}\n`,
        空文件列表: "version: 0.0.6\nfiles: []\n",
        超过1MB: `version: 0.0.6\n# ${"x".repeat(1024 * 1024)}\n`,
      };
      for (const [label, text] of Object.entries(cases)) {
        const result = await put("latest.yml", text);
        assert.equal(result.status, 422, label);
      }
      assert.equal(existsSync(staticPath("latest.yml")), false);
    });

    it("相对元数据文件所在目录解析引用，支持百分号编码的文件名", async () => {
      await put("zcode/v1/TCode%200.0.6.exe", INSTALLER);
      const encoded = updateMetadata([{ url: "TCode%200.0.6.exe", sha512: sha512Of(INSTALLER) }]);
      assert.equal((await put("zcode/v1/latest.yml", encoded)).status, 200);
      const plain = updateMetadata([{ url: "TCode 0.0.6.exe", sha512: sha512Of(INSTALLER) }]);
      assert.equal((await put("zcode/v1/preview.yml", plain)).status, 200);
      const wrongDirectory = await put("latest.yml", encoded);
      assert.equal(wrongDirectory.status, 422);
    });

    it("校验失败时保持原有元数据不变", async () => {
      await put(INSTALLER_NAME, INSTALLER);
      const good = updateMetadata([installerEntry()]);
      await put("latest.yml", good);
      const rejected = await put(
        "latest.yml",
        updateMetadata([{ url: "missing.exe", sha512: sha512Of("x") }]),
      );
      assert.equal(rejected.status, 422);
      assert.equal(await readFile(staticPath("latest.yml"), "utf8"), good);
    });

    it("文件名不匹配 latest*/preview* 的 yml 不做元数据校验", async () => {
      assert.equal((await put("notes.yml", "anything: [")).status, 200);
      assert.equal((await put("latest.yaml", "anything: [")).status, 200);
    });
  });

  describe("删除", () => {
    it("删除文件并清理因此变空的子目录，保留非空目录与根目录", async () => {
      await put("zcode/v1/a.bin", "a");
      await put("zcode/v1/b.bin", "b");
      await put("zcode/v2/c.bin", "c");

      assert.equal((await remove("zcode/v1/a.bin")).status, 200);
      assert.equal(existsSync(staticPath("zcode", "v1")), true);
      assert.equal((await remove("zcode/v1/b.bin")).status, 200);
      assert.equal(existsSync(staticPath("zcode", "v1")), false);
      assert.equal(existsSync(staticPath("zcode")), true);
      assert.equal((await remove("zcode/v2/c.bin")).status, 200);
      assert.equal(existsSync(staticPath("zcode")), false);
      assert.equal(existsSync(testHub.hub.paths.staticDir), true);
      assert.equal((await testHub.app.request(`${HUB_ORIGIN}/zcode/v1/a.bin`)).status, 404);
    });

    it("不存在的文件与目录返回 404", async () => {
      assert.equal((await remove("missing.bin")).status, 404);
      await put("dir/file.bin", "x");
      assert.equal((await remove("dir")).status, 404);
      assert.equal(existsSync(staticPath("dir", "file.bin")), true);
    });

    it("符号链接不被当作文件删除", async () => {
      const outside = join(testHub.root, "outside.txt");
      await writeFile(outside, "outside");
      try {
        await symlink(outside, staticPath("link.txt"));
      } catch {
        return;
      }
      assert.equal((await remove("link.txt")).status, 404);
      assert.equal(await readFile(outside, "utf8"), "outside");
    });
  });

  it("不会通过符号链接目录写到 static 之外", async () => {
    const outsideDir = join(testHub.root, "outside-dir");
    await mkdir(outsideDir, { recursive: true });
    try {
      await symlink(outsideDir, staticPath("escape"), "junction");
    } catch {
      return;
    }
    const result = await put("escape/evil.bin", "data");
    assert.equal(result.status, 400);
    assert.deepEqual(await readdir(outsideDir), []);
  });
});
