import assert from "node:assert/strict";
import { existsSync, writeSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { BashFileOutput } from "./bash-file-output.js";

async function createOutput(t: TestContext): Promise<BashFileOutput> {
  const root = await mkdtemp(join(tmpdir(), "tcode-bash-file-output-"));
  const file = new BashFileOutput(
    join(root, "session", "chatcmpl-tool-9a1c-stdout.log"),
    process.platform,
    null,
  );
  t.after(async () => {
    file.stopWatching();
    await file.close();
    await file.releaseObserver();
    await rm(root, { force: true, recursive: true });
  });
  await file.prepare();
  return file;
}

/** 模拟子进程通过继承的描述符写入输出文件。 */
function writeLikeChild(file: BashFileOutput, text: string): void {
  writeSync(file.fd!, text);
}

async function waitFor(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail("等待条件超时");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test("运行期看守：文件超过上限时回调一次，并带上观测到的字节数", async (t) => {
  const file = await createOutput(t);
  const observed: number[] = [];

  file.watchLimit(100, (bytes) => observed.push(bytes), { intervalMs: 10 });
  writeLikeChild(file, "numId3 -> abstractNumId=1\n".repeat(2));
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(observed, [], "未超过上限时不应回调");

  writeLikeChild(file, "numId3 -> abstractNumId=1\n".repeat(10));
  await waitFor(() => observed.length > 0);
  await new Promise((resolve) => setTimeout(resolve, 60));

  assert.deepEqual(observed, [26 * 12], "回调之后看守应已停止");
});

test("运行期看守：文件大小恰好等于上限不算超限", async (t) => {
  const file = await createOutput(t);
  const observed: number[] = [];

  file.watchLimit(26, (bytes) => observed.push(bytes), { intervalMs: 10 });
  writeLikeChild(file, "numId3 -> abstractNumId=1\n");
  await new Promise((resolve) => setTimeout(resolve, 80));

  assert.deepEqual(observed, []);
});

test("运行期看守：stopWatching 之后不再采样", async (t) => {
  const file = await createOutput(t);
  const observed: number[] = [];

  file.watchLimit(100, (bytes) => observed.push(bytes), { intervalMs: 10 });
  file.stopWatching();
  writeLikeChild(file, "x".repeat(500));
  await new Promise((resolve) => setTimeout(resolve, 80));

  assert.deepEqual(observed, []);
});

test("运行期看守：读取大小连续失败时只报告一次", async (t) => {
  const file = await createOutput(t);
  await file.releaseObserver();
  const failures: unknown[] = [];

  file.watchLimit(100, () => assert.fail("读取失败时不应判为超限"), {
    intervalMs: 10,
    onReadFailure: (error) => failures.push(error),
  });
  await new Promise((resolve) => setTimeout(resolve, 100));

  assert.equal(failures.length, 1);
  assert.match(String((failures[0] as Error).message), /采样句柄/u);
});

test("采样句柄在输出文件被删除后仍能读到大小", async (t) => {
  const file = await createOutput(t);
  const probe = file.takeObserver();
  assert.ok(probe, "prepare() 之后应能取得采样句柄");
  t.after(async () => {
    await probe.close();
  });

  writeLikeChild(file, "numId3 -> abstractNumId=1\n");
  assert.equal(await probe.size(), 26);

  // 前台命令结算会删除未保留的输出文件；写入进程仍握着句柄继续写。
  await rm(file.path, { force: true });
  assert.equal(existsSync(file.path), false);
  writeLikeChild(file, "numId3 -> abstractNumId=1\n".repeat(3));

  assert.equal(await probe.size(), 26 * 4);
});

test("采样句柄只能被取走一次，取走后 releaseObserver 不再关闭它", async (t) => {
  const file = await createOutput(t);
  const probe = file.takeObserver();
  assert.ok(probe);
  t.after(async () => {
    await probe.close();
  });

  assert.equal(file.takeObserver(), undefined);
  await file.releaseObserver();
  writeLikeChild(file, "abc");

  assert.equal(await probe.size(), 3, "句柄已移交，调用方释放时不应关闭它");
});

test("discard 关闭采样句柄并删除本次创建的文件", async (t) => {
  const file = await createOutput(t);
  assert.equal(existsSync(file.path), true);

  await file.discard();

  assert.equal(existsSync(file.path), false);
  assert.equal(file.takeObserver(), undefined);
});
