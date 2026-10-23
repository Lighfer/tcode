import { createWriteStream } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

const require = createRequire(new URL("../../packages/desktop/package.json", import.meta.url));
const yauzl = require("yauzl");
const { ZipFile } = require("yazl");

/**
 * 固定来源归档已在 source-assets 校验；解包仍拒绝路径逃逸、链接和重复条目。
 * 这里只用于构建输入，不代替 Hub 或客户端的安装校验和状态所有者。
 */
export async function extractFixedArchive(path, destination, { prefix } = {}) {
  const root = resolve(destination);
  await mkdir(root, { recursive: true });
  const seen = new Set();
  await new Promise((done, reject) => {
    yauzl.open(path, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error("无法打开固定归档"));
      const fail = (cause) => {
        zip.close();
        reject(cause);
      };
      zip.on("error", fail);
      zip.on("end", done);
      zip.on("entry", (entry) => {
        const name = entry.fileName;
        const parts = name.replace(/\/$/, "").split("/");
        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (
          name.includes("\\") ||
          parts.some((p) => !p || p === "." || p === ".." || p.includes(":") || p.includes("\0")) ||
          (prefix && parts[0] !== prefix) ||
          (mode && mode !== 0o100000 && mode !== 0o040000) ||
          seen.has(name)
        )
          return fail(new Error(`固定归档包含无效条目：${name}`));
        seen.add(name);
        if (name.endsWith("/")) return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return fail(streamError ?? new Error(`无法读取：${name}`));
          const target = resolve(root, ...parts);
          mkdir(dirname(target), { recursive: true })
            .then(() => pipeline(stream, createWriteStream(target, { mode: 0o644 })))
            .then(() => zip.readEntry(), fail);
        });
      });
      zip.readEntry();
    });
  });
  return prefix ? join(root, prefix) : root;
}

/** 按固定顺序、时间和权限打包，便于独立重建时比较字节；分发包不包含构建工作目录。 */
export async function zipDirectory(root, target) {
  const zip = new ZipFile();
  await mkdir(dirname(target), { recursive: true });
  const output = createWriteStream(target);
  const completed = pipeline(zip.outputStream, output);
  for (const file of await directoryFiles(root))
    zip.addFile(file, relative(root, file).replaceAll("\\", "/"), {
      mtime: new Date("2024-01-01T00:00:00Z"),
      mode: 0o100644,
      compress: !/\.(?:gz|zip|whl|part|png|jpg|woff2)$/.test(file),
    });
  zip.end();
  await completed;
}

/** 来源和制品清单共用同一遍历，不跟随符号链接，不将工作区外文件混入插件。 */
export async function directoryFiles(root) {
  const result = [];
  for (const entry of (await readdir(root, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) result.push(...(await directoryFiles(path)));
    else if (entry.isFile()) result.push(path);
    else throw new Error(`构建目录包含不支持的条目：${path}`);
  }
  return result;
}
