import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = resolve(import.meta.dirname, "..");

/**
 * 发行物是内联全部依赖的单文件 bundle。源码层测试无法暴露打包问题
 * （例如内联的 CommonJS 依赖在 ESM 产物里 require 内置模块失败），因此用真实构建产物再跑一遍命令。
 */
describe("发行物 bundle", () => {
  let outDir: string;
  let bundle: string;

  before(async () => {
    outDir = await mkdtemp(join(tmpdir(), "tcode-hub-bundle-"));
    bundle = join(outDir, "hub.mjs");
    const tsupCli = createRequire(import.meta.url).resolve("tsup/dist/cli-default.js");
    await execFileAsync(process.execPath, [tsupCli, "--out-dir", outDir], { cwd: PACKAGE_ROOT });
  });

  after(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  const run = (args: string[]): Promise<{ stdout: string }> =>
    execFileAsync(process.execPath, [bundle, ...args], {
      env: { ...process.env, HUB_DATA_DIR: join(outDir, "data") },
    });

  it("单文件产物可独立加载并输出用法", async () => {
    const { stdout } = await run(["help"]);
    assert.match(stdout, /TCode Hub/);
    assert.match(stdout, /plugin add/);
  });

  it("产物内的 SQLite 与压缩包解析依赖可用", async () => {
    const { stdout } = await run(["plugin", "list"]);
    assert.match(stdout, /尚未发布任何插件/);
  });
});
