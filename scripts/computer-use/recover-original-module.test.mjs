import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { build } from "esbuild";
import { recoverOriginalModule } from "./recover-original-module.mjs";

let testRoot;

before(async () => {
  const parent = resolve(".agent-runtime/tests/computer-use");
  await mkdir(parent, { recursive: true });
  testRoot = await mkdtemp(join(parent, "recovery-"));
});

// 各用例的输入、恢复产物与打包结果都在 testRoot 下，测试结束时整体清理。
after(async () => {
  await rm(testRoot, { recursive: true, force: true });
});

test("恢复重命名的跨文件导出，并隔离应用入口副作用", async () => {
  const root = join(testRoot, "chunk-exports");
  await mkdir(root, { recursive: true });
  await writeFile(
    `${root}/chunk.js`,
    "var label=(v,n)=>v; var plus=(v)=>v+1; export {label as a,plus as b};",
  );
  await writeFile(
    `${root}/main.js`,
    'import {a as name,b as plus} from "./chunk.js"; function value(){return plus(41)}; name(value,"RecoveredValue"); throw new Error("应用入口不得执行");',
  );
  const result = await recoverOriginalModule({
    input: `${root}/main.js`,
    output: `${root}/output`,
    names: ["RecoveredValue"],
  });
  const module = await import(pathToFileURL(result.entry).href);
  assert.equal(module.RecoveredValue(), 42);
});

test("恢复惰性模块的初始化依赖", async () => {
  const root = join(testRoot, "lazy-init");
  await mkdir(root, { recursive: true });
  await writeFile(
    `${root}/main.js`,
    'var name=(v,n)=>v; var lazy=(fn)=>()=>fn(); var answer; var init=lazy(()=>{answer=42}); function read(){return answer}; name(read,"RecoveredRead"); throw new Error("应用入口不得执行");',
  );
  const result = await recoverOriginalModule({
    input: `${root}/main.js`,
    output: `${root}/output`,
    names: ["RecoveredRead"],
  });
  const module = await import(pathToFileURL(result.entry).href);
  assert.equal(module.RecoveredRead(), 42);
});

test("原版惰性 CommonJS 模块恢复后支持 ESM 与桌面 Agent 的 CommonJS 打包入口", async () => {
  const root = join(testRoot, "lazy-cjs");
  await mkdir(root, { recursive: true });
  await writeFile(
    `${root}/main.cjs`,
    'var name=(v,n)=>v; var lazy=(fn)=>()=>fn(); var nativeCrypto; var init=lazy(()=>{nativeCrypto=require("node:crypto")}); function digest(){return nativeCrypto.createHash("sha256").update("验收").digest("hex")}; name(digest,"RecoveredDigest"); throw new Error("应用入口不得执行");',
  );
  const result = await recoverOriginalModule({
    input: `${root}/main.cjs`,
    output: `${root}/output`,
    names: ["RecoveredDigest"],
  });
  const esm = await import(pathToFileURL(result.entry).href);
  const output = `${root}/recovered.cjs`;
  await build({
    entryPoints: [result.entry],
    outfile: output,
    bundle: true,
    format: "cjs",
    platform: "node",
    logLevel: "silent",
  });
  const cjs = await import(pathToFileURL(output).href);
  assert.equal(cjs.RecoveredDigest(), esm.RecoveredDigest());
});
