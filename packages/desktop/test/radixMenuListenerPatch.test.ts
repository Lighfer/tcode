import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

// @radix-ui/react-menu 键盘检测 once 监听补丁守护：
// Chromium 对同一回调与 capture 参数的 once 监听重复注册不会按规范去重，
// 若不在挂新监听前先 removeEventListener，长期按键操作会持续累积监听器。
const menuDist = resolve(import.meta.dirname, "../../../node_modules/@radix-ui/react-menu/dist");

function readDist(fileName: string): string {
  return readFileSync(join(menuDist, fileName), "utf8");
}

function assertIdempotentRebind(bundle: string, source: string): void {
  const down = source.indexOf('document.addEventListener("pointerdown", handlePointer');
  const move = source.indexOf('document.addEventListener("pointermove", handlePointer');
  assert.ok(down > -1, `${bundle}: pointerdown once 监听注册必须存在`);
  assert.ok(move > -1, `${bundle}: pointermove once 监听注册必须存在`);

  const removeDown = source.lastIndexOf(
    'document.removeEventListener("pointerdown", handlePointer',
    down,
  );
  const removeMove = source.lastIndexOf(
    'document.removeEventListener("pointermove", handlePointer',
    move,
  );
  assert.ok(removeDown > -1, `${bundle}: 挂 pointerdown once 前必须先移除旧监听`);
  assert.ok(removeMove > -1, `${bundle}: 挂 pointermove once 前必须先移除旧监听`);
  assert.ok(removeDown > down - 400, `${bundle}: pointerdown 的移除必须紧邻其注册`);
  assert.ok(removeMove > move - 400, `${bundle}: pointermove 的移除必须紧邻其注册`);
}

test("radix react-menu index.mjs 在挂 once 监听前幂等移除旧监听", () => {
  assertIdempotentRebind("index.mjs", readDist("index.mjs"));
});

test("radix react-menu index.js（CJS）在挂 once 监听前幂等移除旧监听", () => {
  assertIdempotentRebind("index.js", readDist("index.js"));
});
