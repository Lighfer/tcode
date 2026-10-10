import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createGunzip } from "node:zlib";
import { resolvePlatform } from "./packageFiles.mjs";
import { walkTar } from "./tarWalker.mjs";

const SMALL_ENTRY_LIMIT = 1024 * 1024;
const ELF_PATHS = ["usr/local/bin/node", "bin/busybox"];
const ELF_HEADER_BYTES = 20;
const ELF_MACHINE_NAMES = new Map([
  [183, "aarch64"],
  [62, "x86-64"],
]);
/** 与 Dockerfile 的约定：入口、工作目录与监听相关环境变量被改动时，部署文档与 compose 也必须同步。 */
const EXPECTED_CONFIG = {
  Entrypoint: ["node", "hub.mjs"],
  Cmd: ["serve"],
  WorkingDir: "/app",
  Env: ["HUB_HOST=0.0.0.0", "HUB_PORT=51234", "HUB_DATA_DIR=/data"],
};

const normalizeEntryName = (name) => name.replace(/^(?:\.\/|\/)+/u, "");
const sha256Of = (content) => createHash("sha256").update(content).digest("hex");

function sampleOf(names) {
  const shown = names.slice(0, 5).join("、");
  return names.length > 5 ? `${shown} 等共 ${names.length} 个` : shown;
}

function collectingSink(onDone) {
  const parts = [];
  return {
    write: (chunk) => parts.push(Buffer.from(chunk)),
    end: () => onDone(Buffer.concat(parts)),
  };
}

function headSink(limit, onDone) {
  const parts = [];
  let length = 0;
  return {
    write(chunk) {
      if (length >= limit) return;
      const part = Buffer.from(chunk.subarray(0, limit - length));
      parts.push(part);
      length += part.length;
    },
    end: () => onDone(Buffer.concat(parts)),
  };
}

function hashSink(onDone) {
  const hash = createHash("sha256");
  return { write: (chunk) => hash.update(chunk), end: () => onDone(hash.digest("hex")) };
}

async function mapWithConcurrency(items, limit, task) {
  const results = Array.from({ length: items.length });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** 第一遍：只建立外层归档的条目索引，并读出体积不大的条目（manifest 与镜像配置）。 */
async function indexOuterArchive(imageTarPath) {
  const entries = new Map();
  const smallFiles = new Map();
  await walkTar(createReadStream(imageTarPath), (entry) => {
    if (entry.type !== "0") return undefined;
    entries.set(entry.name, { dataOffset: entry.dataOffset, size: entry.size });
    if (entry.size > SMALL_ENTRY_LIMIT) return undefined;
    return collectingSink((content) => smallFiles.set(entry.name, content));
  });
  return { entries, smallFiles };
}

/** 层按魔数区分 gzip 与未压缩 tar，返回可直接喂给 walkTar 的字节流。 */
async function openLayer(imageTarPath, { dataOffset, size }) {
  const magic = Buffer.alloc(2);
  const handle = await open(imageTarPath, "r");
  try {
    await handle.read(magic, 0, 2, dataOffset);
  } finally {
    await handle.close();
  }
  const source = createReadStream(imageTarPath, { start: dataOffset, end: dataOffset + size - 1 });
  if (magic[0] !== 0x1f || magic[1] !== 0x8b) return source;
  const gunzip = createGunzip();
  source.on("error", (error) => gunzip.destroy(error));
  return source.pipe(gunzip);
}

/** whiteout 会删除或隐藏更早层里的路径；只要它涉及被检路径，「按顺序覆盖」得到的结果就不可信。 */
function whiteoutTouchesCheckedPaths(name) {
  const slash = name.lastIndexOf("/");
  const directory = slash === -1 ? "" : name.slice(0, slash);
  const base = name.slice(slash + 1);
  if (!base.startsWith(".wh.")) return false;
  const hidden =
    base === ".wh..wh..opq" ? directory : [directory, base.slice(4)].filter(Boolean).join("/");
  return [...ELF_PATHS, "app"].some(
    (path) => path === hidden || path.startsWith(`${hidden}/`) || hidden.startsWith(`${path}/`),
  );
}

/**
 * 第二遍：按层顺序流式遍历，只保留关心的路径（应用文件的 SHA-256、ELF 头），后出现的层覆盖先出现的层。
 */
async function scanLayers(imageTarPath, layers, problems) {
  const files = new Map();
  for (const layer of layers) {
    if (layer.size === 0) continue;
    await walkTar(await openLayer(imageTarPath, layer), (entry) => {
      const name = normalizeEntryName(entry.name);
      if (whiteoutTouchesCheckedPaths(name)) {
        problems.push(`层内存在影响被检路径的 whiteout（${name}），自检无法确定最终内容`);
        return undefined;
      }
      if (entry.type !== "0") return undefined;
      if (name.startsWith("app/")) return hashSink((sha256) => files.set(name, { sha256 }));
      if (ELF_PATHS.includes(name)) {
        return headSink(ELF_HEADER_BYTES, (header) => files.set(name, { header }));
      }
      return undefined;
    });
  }
  return files;
}

async function listFiles(directory, relativeTo = directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await listFiles(fullPath, relativeTo)));
    else {
      found.push({
        fullPath,
        relativePath: fullPath.slice(relativeTo.length + 1).replaceAll("\\", "/"),
      });
    }
  }
  return found;
}

/** 镜像应用文件及随包离线技能逐文件校验，键为镜像内路径。 */
async function hashDistFiles(distDir) {
  try {
    const [webFiles, adminFiles, skillFiles] = await Promise.all([
      listFiles(join(distDir, "web")),
      listFiles(join(distDir, "admin")),
      // 旧版归档可以没有技能目录；当前打包入口已先强制准备两项技能及验证证明。
      listFiles(join(distDir, "skills")).catch((error) => {
        if (error?.code === "ENOENT") return [];
        throw error;
      }),
    ]);
    const files = [
      { fullPath: join(distDir, "hub.mjs"), imagePath: "app/hub.mjs" },
      ...webFiles.map(({ fullPath, relativePath }) => ({
        fullPath,
        imagePath: `app/web/${relativePath}`,
      })),
      ...adminFiles.map(({ fullPath, relativePath }) => ({
        fullPath,
        imagePath: `app/admin/${relativePath}`,
      })),
      ...skillFiles.map(({ fullPath, relativePath }) => ({
        fullPath,
        imagePath: `app/skills/${relativePath}`,
      })),
    ];
    const hashed = await mapWithConcurrency(files, 16, async ({ fullPath, imagePath }) => [
      imagePath,
      sha256Of(await readFile(fullPath)),
    ]);
    return new Map(hashed);
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`构建产物缺失（${error.path}），请先执行 pnpm --dir apps/tcode-hub bundle`);
    }
    throw error;
  }
}

function checkConfig({ config, image, target, tags }, problems) {
  const repoTags = [...(image.RepoTags ?? [])].sort();
  if (JSON.stringify(repoTags) !== JSON.stringify([...tags].sort())) {
    problems.push(`RepoTags 应恰好为 [${tags.join(", ")}]，实际为 [${repoTags.join(", ")}]`);
  }
  if (config.architecture !== target.architecture) {
    problems.push(
      `镜像配置 architecture 为 ${JSON.stringify(config.architecture)}，与目标平台 ${target.platform}（${target.architecture}）不符`,
    );
  }
  if (config.os !== "linux")
    problems.push(`镜像配置 os 为 ${JSON.stringify(config.os)}，应为 linux`);

  const runtime = config.config ?? {};
  for (const key of ["Entrypoint", "Cmd", "WorkingDir"]) {
    if (JSON.stringify(runtime[key]) !== JSON.stringify(EXPECTED_CONFIG[key])) {
      problems.push(
        `${key} 应为 ${JSON.stringify(EXPECTED_CONFIG[key])}，实际为 ${JSON.stringify(runtime[key])}`,
      );
    }
  }
  for (const variable of EXPECTED_CONFIG.Env) {
    if (!(runtime.Env ?? []).includes(variable)) problems.push(`环境变量缺少 ${variable}`);
  }
}

const describeMachine = (machine) =>
  `${machine}（${ELF_MACHINE_NAMES.get(machine) ?? "未知架构"}）`;

function checkElf(files, target, problems) {
  let nodeMachine = null;
  for (const path of ELF_PATHS) {
    const header = files.get(path)?.header;
    if (!header) {
      problems.push(`镜像缺失 ${path}`);
      continue;
    }
    const isLittleEndianElf =
      header.length >= ELF_HEADER_BYTES && header.readUInt32BE(0) === 0x7f454c46 && header[5] === 1;
    if (!isLittleEndianElf) {
      problems.push(`${path} 不是小端 ELF 可执行文件`);
      continue;
    }
    const machine = header.readUInt16LE(18);
    if (path === "usr/local/bin/node") nodeMachine = machine;
    if (machine !== target.elfMachine) {
      problems.push(
        `${path} 的 ELF e_machine 为 ${describeMachine(machine)}，与目标平台 ${target.platform} 要求的 ${describeMachine(target.elfMachine)} 不符`,
      );
    }
  }
  return nodeMachine;
}

function checkAppFiles(files, expected, problems) {
  const actualPaths = [...files.keys()].filter((path) => path.startsWith("app/"));
  const missing = [...expected.keys()].filter((path) => !files.has(path));
  const extra = actualPaths.filter((path) => !expected.has(path));
  const changed = [...expected]
    .filter(([path, sha256]) => files.has(path) && files.get(path).sha256 !== sha256)
    .map(([path]) => path);
  if (missing.length > 0) problems.push(`镜像缺失 dist 中的文件: ${sampleOf(missing)}`);
  if (extra.length > 0) problems.push(`镜像内多余 dist 中没有的文件: ${sampleOf(extra)}`);
  if (changed.length > 0) problems.push(`镜像内 ${sampleOf(changed)} 与 dist 内容不一致`);
  return actualPaths.length;
}

/**
 * 只读镜像归档本身做静态自检，不依赖 docker 守护进程，也不执行镜像内的任何程序：
 * 标签、镜像配置、二进制的 ELF 架构，以及应用文件与 `dist` 逐文件的 SHA-256 是否一致。
 * 校验不通过时不抛错，而是把所有问题汇总到 `problems`；归档结构损坏等无法继续的情况才抛错。
 */
export async function verifyImageTar({ imageTarPath, platform, tags, distDir }) {
  const target = resolvePlatform(platform);
  const problems = [];
  const summary = { layerCount: 0, appFileCount: 0, architecture: "", nodeElfMachine: null };

  const { entries, smallFiles } = await indexOuterArchive(imageTarPath);
  const manifestBytes = smallFiles.get("manifest.json");
  const manifest = manifestBytes ? JSON.parse(manifestBytes.toString("utf8")) : undefined;
  if (!Array.isArray(manifest) || manifest.length !== 1) {
    return { ok: false, problems: ["manifest.json 缺失，或没有恰好描述一个镜像"], summary };
  }
  const [image] = manifest;
  const configBytes = smallFiles.get(image.Config);
  const layers = (image.Layers ?? []).map((path) => entries.get(path));
  if (!configBytes || layers.some((layer) => layer === undefined)) {
    return { ok: false, problems: ["manifest.json 引用的镜像配置或层不在归档内"], summary };
  }

  const config = JSON.parse(configBytes.toString("utf8"));
  checkConfig({ config, image, target, tags }, problems);
  const [files, expected] = await Promise.all([
    scanLayers(imageTarPath, layers, problems),
    hashDistFiles(distDir),
  ]);
  summary.nodeElfMachine = checkElf(files, target, problems);
  summary.appFileCount = checkAppFiles(files, expected, problems);
  summary.layerCount = layers.length;
  summary.architecture = config.architecture;
  return { ok: problems.length === 0, problems, summary };
}
