import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it } from "node:test";
import {
  isModernComputerUseVersion,
  latestModernComputerUse,
  readComputerUseCompatibility,
} from "../src/marketplace/computerUseCompatibility.js";
import type { PluginRecord } from "../src/store/plugins.js";
import { openDatabase } from "../src/store/database.js";

const INSTALLER_SHA256 = "41edab524e9636451ba9db3f4d78b68d166e5602401267a14e63317f89c43e48";
const NATIVE_SHA256 = "11f8bc9c053636fd7199a1e5802a82df652db6bf5ae232165bc530da7530b534";
const FILE_SHA256 = "a".repeat(64);

/** 构造一份与真实分发包同形的运行时清单；文件内容由 hashFile 按声明哈希返回。 */
function manifestFor(version: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    pluginId: "computer-use@tcode-hub",
    pluginVersion: version,
    platform: "win32",
    arch: "x64",
    minimumClientVersion: "0.0.18",
    electronVersion: "44.7.0",
    source: { installerSha256: INSTALLER_SHA256 },
    runtimeEntry: "runtime/entry.js",
    sdkEntry: "sdk/index.js",
    helperEntry: "helper/helper.js",
    nativeAddon: "native/ax_native.node",
    files: {
      "runtime/entry.js": FILE_SHA256,
      "sdk/index.js": FILE_SHA256,
      "helper/helper.js": FILE_SHA256,
      "native/ax_native.node": NATIVE_SHA256,
    } as Record<string, string>,
    ...overrides,
  };
}

function inputFor(version: string, manifest: unknown) {
  return {
    version,
    readText: async () => JSON.stringify(manifest),
    hashFile: async (path: string) =>
      (manifest as { files: Record<string, string> }).files[path] ?? "",
  };
}

function record(version: string): PluginRecord {
  return {
    name: "computer-use",
    version,
    sha256: version.replaceAll(".", "").padEnd(64, "0"),
    size: 1,
    archivePath: null,
    category: null,
    listing: {},
    createdAt: 1,
    updatedAt: 1,
  } as unknown as PluginRecord;
}

describe("Computer Use 现代版本白名单", () => {
  it("0.6.6 与 0.6.7 是现代版本，0.6.5 与未核验版本不是", () => {
    assert.equal(isModernComputerUseVersion("0.6.6"), true);
    assert.equal(isModernComputerUseVersion("0.6.7"), true);
    assert.equal(isModernComputerUseVersion("0.6.5"), false);
    assert.equal(isModernComputerUseVersion("0.6.8"), false);
  });

  it("发布校验接受 0.6.7 的真实清单，兼容字段与 0.6.6 一致", async () => {
    const next = await readComputerUseCompatibility(inputFor("0.6.7", manifestFor("0.6.7")));
    const current = await readComputerUseCompatibility(inputFor("0.6.6", manifestFor("0.6.6")));
    assert.equal(next.minimumClientVersion, "0.0.18");
    assert.equal(next.electronVersion, "44.7.0");
    assert.equal(next.minimumClientVersion, current.minimumClientVersion);
    assert.equal(next.electronVersion, current.electronVersion);
  });

  it("现代版本的来源或原生模块哈希不符直接拒绝，错误信息带版本号", async () => {
    await assert.rejects(
      readComputerUseCompatibility(
        inputFor("0.6.7", manifestFor("0.6.7", { source: { installerSha256: "b".repeat(64) } })),
      ),
      /Computer Use 0\.6\.7 与已核验官方来源不符/u,
    );

    const tamperedNative = manifestFor("0.6.7");
    tamperedNative.files["native/ax_native.node"] = "c".repeat(64);
    await assert.rejects(
      readComputerUseCompatibility(inputFor("0.6.7", tamperedNative)),
      /Computer Use 0\.6\.7 与已核验官方来源不符/u,
    );
  });

  it("兼容字段与白名单版本不符、版本未核验都拒绝", async () => {
    await assert.rejects(
      readComputerUseCompatibility(
        inputFor("0.6.7", manifestFor("0.6.7", { electronVersion: "41.0.3" })),
      ),
      /运行时版本或兼容声明不正确/u,
    );
    await assert.rejects(
      readComputerUseCompatibility(inputFor("0.6.8", manifestFor("0.6.8"))),
      /运行时版本或兼容声明不正确/u,
    );
  });

  it("现代客户端选择已登记的最新现代版本，没有 0.6.7 时回落到 0.6.6", () => {
    const records = new Map([
      ["0.6.6", record("0.6.6")],
      ["0.6.7", record("0.6.7")],
    ]);
    assert.equal(latestModernComputerUse((version) => records.get(version))?.version, "0.6.7");

    records.delete("0.6.7");
    assert.equal(latestModernComputerUse((version) => records.get(version))?.version, "0.6.6");

    records.clear();
    assert.equal(
      latestModernComputerUse((version) => records.get(version)),
      undefined,
    );
  });
});

describe("Computer Use 版本表迁移", () => {
  const dirs: string[] = [];

  after(async () => {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  });

  it("升级迁移保留既有 0.6.5、0.6.6 记录，并允许登记 0.6.7", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tcode-hub-cu-migrate-"));
    dirs.push(dir);
    const databasePath = join(dir, "hub.sqlite");

    // 先按最新结构建库，再退回到「版本表重建迁移」（版本 12）之前的状态（版本 11），模拟已部署的旧数据库：
    // 版本表是带 CHECK 的旧结构；其后追加的「用量按日汇总」「分享发布者 IP」「分享有效期与自助管理」迁移也尚未执行，
    // 因此要删掉对应表、索引与新增列，否则重新执行这些迁移会因对象已存在而失败。
    const fresh = openDatabase(databasePath);
    fresh.exec(`DROP TABLE computer_use_versions;
      CREATE TABLE computer_use_versions (
        version TEXT PRIMARY KEY CHECK (version IN ('0.6.5', '0.6.6')),
        sha256 TEXT NOT NULL UNIQUE,
        record_json TEXT NOT NULL,
        compatibility_json TEXT NOT NULL
      );`);
    const insert = fresh.prepare(
      "INSERT INTO computer_use_versions (version, sha256, record_json, compatibility_json) VALUES (?, ?, ?, ?)",
    );
    insert.run("0.6.5", "1".repeat(64), '{"version":"0.6.5"}', "{}");
    insert.run("0.6.6", "2".repeat(64), '{"version":"0.6.6"}', "{}");
    assert.throws(
      () => insert.run("0.6.7", "3".repeat(64), '{"version":"0.6.7"}', "{}"),
      /CHECK constraint failed/u,
    );
    fresh.exec(`
      DROP TABLE usage_daily;
      DROP INDEX shares_owner_mine;
      ALTER TABLE shares DROP COLUMN revoked_at;
      ALTER TABLE shares DROP COLUMN source_session_id;
      ALTER TABLE shares DROP COLUMN ttl_ms;
      ALTER TABLE shares DROP COLUMN publisher_ip;
      PRAGMA user_version = 11;
    `);
    fresh.close();

    const upgraded: DatabaseSync = openDatabase(databasePath);
    try {
      const rows = upgraded
        .prepare("SELECT version, sha256 FROM computer_use_versions ORDER BY version")
        .all() as { version: string; sha256: string }[];
      assert.deepEqual(
        rows.map((row) => row.version),
        ["0.6.5", "0.6.6"],
      );
      assert.equal(rows[1]?.sha256, "2".repeat(64));

      upgraded
        .prepare(
          "INSERT INTO computer_use_versions (version, sha256, record_json, compatibility_json) VALUES (?, ?, ?, ?)",
        )
        .run("0.6.7", "3".repeat(64), '{"version":"0.6.7"}', "{}");
      const count = upgraded.prepare("SELECT COUNT(*) AS n FROM computer_use_versions").get() as {
        n: number;
      };
      assert.equal(count.n, 3);

      // sha256 唯一约束必须随重建保留：同一份字节不能登记成两个版本。
      assert.throws(
        () =>
          upgraded
            .prepare(
              "INSERT INTO computer_use_versions (version, sha256, record_json, compatibility_json) VALUES (?, ?, ?, ?)",
            )
            .run("0.6.9", "3".repeat(64), "{}", "{}"),
        /UNIQUE constraint failed/u,
      );
    } finally {
      upgraded.close();
    }
  });
});
