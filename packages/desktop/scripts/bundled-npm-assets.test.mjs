import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BUNDLED_NPM_VERSION, stageBundledNpm } from "./bundled-npm-assets.mjs";

// 真实归档和目录替换，仅在提交点注入 Windows 报告的重命名错误。
async function exerciseReplacement(t, errorCode) {
  const glmDir = await fs.mkdtemp(join(tmpdir(), "tcode-bundled-npm-"));
  const parent = join(glmDir, "node-runtime");
  const target = join(parent, "npm");
  const original = fs.rename;
  let attempts = 0;
  t.after(async () => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    await fs.rm(glmDir, { recursive: true, force: true, maxRetries: 5 });
  });
  await fs.mkdir(target, { recursive: true });
  await fs.writeFile(join(target, "previous.txt"), "previous");
  t.mock.method(fs, "rename", async (from, to) => {
    if (to === target && !from.endsWith("previous") && ++attempts === 1) {
      throw Object.assign(new Error("模拟 npm 替换错误"), { code: errorCode });
    }
    return original(from, to);
  });
  syncBuiltinESMExports();
  if (errorCode === "EPERM") {
    assert.equal(await stageBundledNpm({ glmDir }), target);
    assert.equal(attempts, 2);
    assert.equal(
      JSON.parse(await fs.readFile(join(target, "package.json"), "utf8")).version,
      BUNDLED_NPM_VERSION,
    );
    for (const entry of [
      "bin/npm-cli.js",
      "bin/npx-cli.js",
      "LICENSE",
      "node_modules/@npmcli/run-script/lib/make-spawn-args.js",
    ]) {
      assert.ok((await fs.stat(join(target, entry))).size > 0, entry);
    }
    await assert.rejects(fs.stat(join(target, "previous.txt")), { code: "ENOENT" });
  } else {
    await assert.rejects(stageBundledNpm({ glmDir }), { code: errorCode });
    assert.equal(attempts, 1);
    assert.deepEqual(await fs.readdir(target), ["previous.txt"]);
    assert.equal(await fs.readFile(join(target, "previous.txt"), "utf8"), "previous");
  }
  assert.deepEqual(await fs.readdir(parent), ["npm"]);
}

test("Windows 暂时占用 npm 目录时能完成整份替换", { skip: process.platform !== "win32" }, (t) =>
  exerciseReplacement(t, "EPERM"),
);

test("npm 替换遇到非临时错误直接失败并恢复之前的完整目录", (t) => exerciseReplacement(t, "EIO"));
