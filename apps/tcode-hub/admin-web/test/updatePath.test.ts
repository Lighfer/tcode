import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CATALOG_MANAGED_PATH,
  checkUpdatePath,
  isUpdateMetadataPath,
  toStaticApiPath,
} from "../src/lib/updatePath.js";

interface ServerPathModule {
  parseUpdateSourcePath: (rawPath: string) => string[];
  assertNotCatalogManaged: (segments: readonly string[]) => void;
}

/** 动态加载服务端的路径解析，前端预检与它的结论必须一致；字面量之外的说明符不参与 TS 工程解析。 */
async function loadServerPathModule(): Promise<ServerPathModule> {
  const specifier = new URL("../../src/updates/updateSourcePath.ts", import.meta.url).href;
  return (await import(specifier)) as ServerPathModule;
}

const VALID_PATHS = [
  "latest.yml",
  "TCode-0.0.6-win-x64.exe",
  "TCode-0.0.6-win-x64.exe.blockmap",
  "a/b/c.txt",
  "file (1).bin",
  "v1.0+build@2",
  "a b/c d.txt",
  "x".repeat(200),
  ["a", "b", "c", "d", "e", "f", "g", "h.txt"].join("/"),
];

const INVALID_PATHS: ReadonlyArray<readonly [string, string]> = [
  ["", "empty"],
  ["/a", "empty"],
  ["a//b", "empty"],
  ["a/", "empty"],
  [".hidden", "edge"],
  ["a/.hidden", "edge"],
  ["a/b.", "edge"],
  [" a", "edge"],
  ["a ", "edge"],
  ["../x", "edge"],
  ["a/../b", "edge"],
  ["a\\b", "characters"],
  ["a:b", "characters"],
  ["中文.txt", "characters"],
  ["x".repeat(201), "segmentLength"],
  [["a", "b", "c", "d", "e", "f", "g", "h", "i.txt"].join("/"), "segments"],
  [Array.from({ length: 3 }, () => "x".repeat(200)).join("/"), "totalLength"],
  ["admin/x", "reserved"],
  ["Admin/x", "reserved"],
  ["ADMIN", "reserved"],
];

describe("更新源路径预检", () => {
  it("合法路径通过预检", () => {
    for (const path of VALID_PATHS) assert.equal(checkUpdatePath(path), null, path);
  });

  it("非法路径给出对应的原因", () => {
    for (const [path, issue] of INVALID_PATHS) {
      assert.equal(checkUpdatePath(path), issue, JSON.stringify(path));
    }
  });

  it("由目录发布管理的文件不能通过上传覆盖", () => {
    assert.equal(checkUpdatePath(CATALOG_MANAGED_PATH), "catalogManaged");
  });

  it("预检结论与服务端解析一致", async () => {
    const server = await loadServerPathModule();
    for (const path of [...VALID_PATHS, ...INVALID_PATHS.map(([candidate]) => candidate)]) {
      let serverAccepts = true;
      try {
        server.parseUpdateSourcePath(path);
      } catch {
        serverAccepts = false;
      }
      assert.equal(checkUpdatePath(path) === null, serverAccepts, JSON.stringify(path));
    }
  });

  it("目录发布管理的路径与服务端保持一致", async () => {
    const server = await loadServerPathModule();
    const segments = server.parseUpdateSourcePath(CATALOG_MANAGED_PATH);
    assert.throws(() => server.assertNotCatalogManaged(segments));
  });
});

describe("更新元数据文件名", () => {
  it("只识别根目录下的 latest*.yml 与 preview*.yml", () => {
    assert.equal(isUpdateMetadataPath("latest.yml"), true);
    assert.equal(isUpdateMetadataPath("latest-mac.yml"), true);
    assert.equal(isUpdateMetadataPath("preview-linux.yml"), true);
    assert.equal(isUpdateMetadataPath("sub/latest.yml"), false);
    assert.equal(isUpdateMetadataPath("other.yml"), false);
  });
});

describe("接口子路径", () => {
  it("逐段编码并保留分隔符", () => {
    assert.equal(toStaticApiPath("a b/c+d.txt"), "/static/a%20b/c%2Bd.txt");
  });
});
