import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createProjectStack, openDirectory, type ProjectStack } from "./fixtures/projectStack.js";

const workerPath = fileURLToPath(new URL("./fixtures/openDirectoryWorker.ts", import.meta.url));

async function withProjectStack(
  run: (context: { root: string; stack: ProjectStack }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "tcode-open-directory-"));
  const stack = createProjectStack(root);
  try {
    await run({ root, stack });
  } finally {
    stack.close();
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * 启动一个独立进程并等它完成数据库初始化。
 * 返回对象而不是直接返回 Promise：async 函数返回 Promise 会被展开，
 * 调用方会一直等到工作进程结束，而工作进程要等起跑文件，形成死锁。
 */
async function startWorker(root: string, directory: string, name: string, startFile: string) {
  const readyFile = join(root, `${name}.ready`);
  const output = new Promise<string>((resolve, reject) => {
    execFile(
      process.execPath,
      ["--import", "tsx", workerPath, root, directory, readyFile, startFile],
      { cwd: process.cwd() },
      (error, stdout, stderr) =>
        error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stdout),
    );
  });
  // 进程若在就绪前失败，直接暴露原因，不要空等。
  const earlyFailure = output.then(() => undefined);

  for (let attempt = 0; attempt < 400; attempt += 1) {
    try {
      await access(readyFile);
      return { output };
    } catch {
      await Promise.race([earlyFailure, new Promise((resolve) => setTimeout(resolve, 25))]);
    }
  }
  throw new Error(`工作进程 ${name} 在 10 秒内没有就绪`);
}

test("新目录打开后建立以目录名命名的项目，再次打开复用同一项目", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "demo-app");
    await mkdir(directory);

    const created = await openDirectory(stack, directory);
    const reopened = await openDirectory(stack, directory);

    assert.equal(created.name, "demo-app");
    assert.deepEqual(
      created.roots.map((item) => item.rootPath),
      [directory],
    );
    assert.equal(reopened.id, created.id);
    assert.equal((await stack.service.readProjects()).length, 1);
  });
});

test("已有项目的目录直接复用，不改名称与排序", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "existing");
    await mkdir(directory);
    const existing = await stack.service.saveProject({ roots: [directory], name: "自定义名称" });

    const opened = await openDirectory(stack, directory);

    assert.equal(opened.id, existing.id);
    assert.equal(opened.name, "自定义名称");
    assert.equal(opened.position, existing.position);
    assert.equal((await stack.service.readProjects()).length, 1);
  });
});

test("同一目录属于多个项目时返回歧义错误，不擅选也不新增", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "shared");
    await mkdir(directory);
    await stack.service.saveProject({ roots: [directory], name: "项目甲" });
    await stack.service.saveProject({ roots: [directory], name: "项目乙" });

    await assert.rejects(() => openDirectory(stack, directory), {
      message: "project.ambiguous-existing-root",
    });
    assert.equal((await stack.service.readProjects()).length, 2);
  });
});

test("不同位置的同名目录各建一个项目，名称加序号区分", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const first = join(root, "left", "app");
    const second = join(root, "right", "app");
    await mkdir(first, { recursive: true });
    await mkdir(second, { recursive: true });

    const left = await openDirectory(stack, first);
    const right = await openDirectory(stack, second);

    assert.notEqual(left.id, right.id);
    assert.deepEqual([left.name, right.name], ["app", "app (2)"]);
  });
});

test("目录不存在或不是目录时拒绝，且不新增项目", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const file = join(root, "plain.txt");
    await writeFile(file, "not a directory");

    await assert.rejects(() => openDirectory(stack, join(root, "missing")));
    await assert.rejects(() => openDirectory(stack, file), {
      message: "project.directory-required",
    });
    assert.equal((await stack.service.readProjects()).length, 0);
  });
});

test("同一窗口并发打开同一新目录只创建一个项目", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "concurrent");
    await mkdir(directory);

    const results = await Promise.all(
      Array.from({ length: 8 }, () => openDirectory(stack, directory)),
    );

    assert.equal(new Set(results.map((item) => item.id)).size, 1);
    assert.equal((await stack.service.readProjects()).length, 1);
  });
});

test("多个窗口（独立进程）同时打开同一新目录只创建一个项目", async () => {
  await withProjectStack(async ({ root, stack }) => {
    const directory = join(root, "multi-process");
    await mkdir(directory);
    await stack.service.readProjects();
    const startFile = join(root, "start");

    const workers = await Promise.all(
      ["window-a", "window-b", "window-c", "window-d"].map((name) =>
        startWorker(root, directory, name, startFile),
      ),
    );
    await writeFile(startFile, "go");
    const ids = (await Promise.all(workers.map((worker) => worker.output))).map(
      (text) => (JSON.parse(text) as { id: string }).id,
    );

    assert.equal(new Set(ids).size, 1);
    const projects = await stack.service.readProjects();
    assert.equal(projects.length, 1);
    assert.equal(projects[0]?.id, ids[0]);
  });
});
