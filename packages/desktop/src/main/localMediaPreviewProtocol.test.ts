import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createLocalMediaPreviewPathRegistry,
  hasSameLocalFileIdentity,
  installLocalMediaPreviewProtocol,
} from "./localMediaPreviewProtocol.js";

function fakeEntry(kind: "file" | "link" | "dir") {
  return {
    isFile: () => kind === "file" || kind === "link",
    isSymbolicLink: () => kind === "link",
    dev: 1n,
    ino: 1n,
    size: 7n,
    mtimeNs: 10n,
  };
}

test("本地预览授权拒绝符号链接，授权后目标被替换为链接会立即失效", async () => {
  let linkState: "file" | "link" = "file";
  const registry = createLocalMediaPreviewPathRegistry({
    isAbsolutePath: (path) => path.startsWith("/"),
    lstat: async (path) => {
      if (path === "/ws/link.md") return fakeEntry("link");
      if (path === "/ws/dir") return fakeEntry("dir");
      return fakeEntry("file");
    },
    realpath: async (path) => (path === "/ws/file.txt" ? "/real/file.txt" : path),
    realpathSync: (path) => (path === "/ws/file.txt" ? "/real/file.txt" : path),
    lstatSync: () => fakeEntry(linkState),
  });

  await assert.rejects(() => registry.authorize("/ws/link.md"), /must be a regular file/u);
  await assert.rejects(() => registry.authorize("/ws/dir"), /must be a regular file/u);
  await assert.rejects(() => registry.authorize("relative.txt"), /must be absolute/u);

  assert.equal(await registry.authorize("/ws/file.txt"), "/real/file.txt");
  assert.equal(registry.isAuthorized("/real/file.txt"), true);

  linkState = "link";
  assert.equal(registry.isAuthorized("/real/file.txt"), false);
  linkState = "file";
  assert.equal(registry.isAuthorized("/real/file.txt"), false);
});

test("本地预览协议处理器只把已授权精确路径交给文件加载器", () => {
  let handler:
    | ((request: { url: string }, callback: (response: string | { error: number }) => void) => void)
    | undefined;
  const protocol = {
    registerFileProtocol: (
      _scheme: string,
      nextHandler: (
        request: { url: string },
        callback: (response: string | { error: number }) => void,
      ) => void,
    ) => {
      handler = nextHandler;
      return true;
    },
  };
  installLocalMediaPreviewProtocol(protocol, {
    isPathAuthorized: (path) => path === "/real/file.txt",
  });
  assert.ok(handler);
  const request = (url: string) => {
    let response: string | { error: number } | undefined;
    handler?.({ url }, (value) => {
      response = value;
    });
    return response;
  };
  assert.equal(request("tcode-media://local/preview?path=%2Freal%2Ffile.txt"), "/real/file.txt");
  assert.deepEqual(request("tcode-media://local/preview?path=%2Freal%2Fsecret.txt"), {
    error: -300,
  });
  assert.deepEqual(request("tcode-media://other/preview?path=%2Freal%2Ffile.txt"), {
    error: -300,
  });
  assert.deepEqual(request("not a url"), { error: -300 });
});

test("本地预览授权在目标同路径替换为不同 inode 的普通文件后失效", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tcode-media-preview-"));
  try {
    const filePath = join(dir, "preview.txt");
    const replacementPath = join(dir, "replacement.txt");
    await writeFile(filePath, "original", "utf8");
    await writeFile(replacementPath, "replaced", "utf8");
    const registry = createLocalMediaPreviewPathRegistry();
    const canonicalPath = await registry.authorize(filePath);
    assert.equal(registry.isAuthorized(canonicalPath), true);

    await rename(replacementPath, filePath);
    assert.equal(registry.isAuthorized(canonicalPath), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("本地预览在无 inode 文件系统上按大小与修改时间复核，变化后立即失效", async () => {
  let size = 10n;
  let mtimeNs = 20n;
  const fallbackEntry = () => ({
    isFile: () => true,
    isSymbolicLink: () => false,
    dev: 1n,
    ino: 0n,
    size,
    mtimeNs,
  });
  const warnings: string[] = [];
  const registry = createLocalMediaPreviewPathRegistry({
    isAbsolutePath: (path) => path.startsWith("/"),
    lstat: async () => fallbackEntry(),
    lstatSync: () => fallbackEntry(),
    realpath: async (path) => path,
    realpathSync: (path) => path,
    logger: { warn: (message) => warnings.push(message) },
  });

  assert.equal(await registry.authorize("/ws/no-inode.txt"), "/ws/no-inode.txt");
  assert.equal(registry.isAuthorized("/ws/no-inode.txt"), true);
  assert.ok(warnings.some((message) => message.includes("未提供 inode")));

  size = 11n;
  assert.equal(registry.isAuthorized("/ws/no-inode.txt"), false);

  size = 10n;
  mtimeNs = 21n;
  assert.equal(await registry.authorize("/ws/no-inode.txt"), "/ws/no-inode.txt");
  assert.equal(registry.isAuthorized("/ws/no-inode.txt"), true);
  mtimeNs = 22n;
  assert.equal(registry.isAuthorized("/ws/no-inode.txt"), false);

  assert.equal(
    hasSameLocalFileIdentity(
      { dev: 1n, ino: 0n, size: 10n, mtimeNs: 20n },
      { dev: 1n, ino: 5n, size: 10n, mtimeNs: 20n },
    ),
    false,
    "一侧出现稳定 inode 时不得降级放行",
  );
  assert.equal(
    hasSameLocalFileIdentity({ dev: 1n, ino: 0n }, { dev: 1n, ino: 0n }),
    false,
    "缺少可用替代身份时按不一致处理",
  );
});
