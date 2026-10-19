import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { resolveComputerUseArchive } from "../source-assets.mjs";

/** 固定归档已通过完整性检查；仍拒绝链接与越界条目，确保解包只写调用方目录。 */
export async function extractComputerUseSource(destination) {
  const archive = await resolveComputerUseArchive("upstream");
  const require = createRequire(new URL("../../packages/services/package.json", import.meta.url));
  const yauzl = require("yauzl");
  const root = resolve(destination);
  await mkdir(root, { recursive: true });
  await new Promise((resolveArchive, reject) => {
    yauzl.open(archive.path, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error("无法打开 Computer Use 来源归档"));
      const fail = (cause) => {
        zip.close();
        reject(cause);
      };
      zip.on("error", fail);
      zip.on("end", resolveArchive);
      zip.on("entry", (entry) => {
        const name = entry.fileName;
        const parts = name.replace(/\/$/, "").split("/");
        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (
          name.includes("\\") ||
          parts.some((part) => !part || part === "." || part === ".." || part.includes(":")) ||
          parts[0] !== "computer-use-extracted" ||
          (mode && mode !== 0o100000 && mode !== 0o040000)
        )
          return fail(new Error(`Computer Use 来源归档包含无效条目：${name}`));
        if (name.endsWith("/")) return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream)
            return fail(streamError ?? new Error(`无法读取来源文件：${name}`));
          const output = resolve(root, ...parts);
          mkdir(dirname(output), { recursive: true })
            .then(() => pipeline(stream, createWriteStream(output, { mode: 0o644, flags: "wx" })))
            .then(() => zip.readEntry(), fail);
        });
      });
      zip.readEntry();
    });
  });
  return root;
}
