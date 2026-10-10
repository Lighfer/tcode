import * as yauzl from "yauzl";
import { createHash } from "node:crypto";
import { hubSkillPathSchema, type HubSkillManifest } from "@tcode/shared/hub-skills";
import {
  encodeHubSkillPackage,
  readHubSkillResponse,
  skillDigest,
  type HubSkillFile,
} from "@tcode/shared/hub-skills-node";

export const SKILL_SOURCES = [
  {
    id: "archify",
    name: "Archify",
    repository: "tt-a1i/archify",
    description: "架构、流程与时序图，生成可离线浏览的 HTML 报告",
    runtime: "Node.js 24.14.0",
  },
  {
    id: "ui-ux-pro-max",
    name: "UI UX Pro Max",
    repository: "nextlevelbuilder/ui-ux-pro-max-skill",
    description: "本地搜索 UI/UX 规范、配色、字体和设计系统",
    runtime: "Python 3.13.7",
  },
] as const;
type Source = (typeof SKILL_SOURCES)[number];
const file = (path: string, bytes: Buffer): HubSkillFile => ({
  path: hubSkillPathSchema.parse(path),
  data: bytes.toString("base64"),
  sha256: skillDigest(bytes),
});

async function get(url: string): Promise<Buffer> {
  return readHubSkillResponse(
    await fetch(url, {
      headers: {
        "User-Agent": "TCode-Hub-Skill-Preparation",
        Accept: "application/vnd.github+json",
      },
      signal: AbortSignal.timeout(120000),
      redirect: "error",
    }),
  );
}

/** ZIP 仅在 Hub 准备阶段读取；终端使用已验证的统一离线包格式。 */
export async function readSkillZip(bytes: Buffer, prefix: string): Promise<HubSkillFile[]> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) {
        reject(error ?? new Error("压缩包打开失败"));
        return;
      }
      const files: HubSkillFile[] = [];
      let size = 0;
      const fail = (err: unknown) => {
        zip.close();
        reject(err);
      };
      zip.on("error", fail);
      zip.on("end", () => resolve(files));
      zip.on("entry", (entry: yauzl.Entry) => {
        const type = (entry.externalFileAttributes >>> 16) & 0o170000;
        if ((type && type !== 0o100000 && type !== 0o040000) || entry.generalPurposeBitFlag & 1) {
          fail(new Error("压缩包包含链接或特殊文件"));
          return;
        }
        if (entry.fileName.endsWith("/")) {
          zip.readEntry();
          return;
        }
        try {
          hubSkillPathSchema.parse(entry.fileName);
        } catch (err) {
          fail(err);
          return;
        }
        size += entry.uncompressedSize;
        if (files.length >= 20000 || size > 384 * 1024 * 1024) {
          fail(new Error("压缩包超过限制"));
          return;
        }
        zip.openReadStream(entry, (err, stream) => {
          if (err || !stream) {
            fail(err ?? new Error("读取压缩文件失败"));
            return;
          }
          const chunks: Buffer[] = [];
          stream.on("data", (chunk: Buffer) => chunks.push(chunk));
          stream.on("error", fail);
          stream.on("end", () => {
            files.push(file(`${prefix}/${entry.fileName}`, Buffer.concat(chunks)));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

async function pythonRuntime(): Promise<HubSkillFile[]> {
  const bytes = await get("https://www.python.org/ftp/python/3.13.7/python-3.13.7-embed-amd64.zip");
  const files = await readSkillZip(bytes, "runtime/python");
  const pathConfig = files.find((item) => item.path === "runtime/python/python313._pth");
  if (!pathConfig) throw new Error("Python 运行时缺少路径配置");
  // 嵌入式 Python 不自动把脚本目录放进 sys.path；只调整运行环境，保留上游技能原文。
  const config = Buffer.from(
    Buffer.from(pathConfig.data, "base64").toString("utf8").replace("#import site", "import site"),
  );
  Object.assign(pathConfig, file(pathConfig.path, config));
  files.push(
    file(
      "runtime/python/sitecustomize.py",
      Buffer.from(
        [
          "import os, sys",
          "if sys.argv and sys.argv[0] and not sys.argv[0].startswith('-'):",
          "    sys.path.insert(0, os.path.dirname(os.path.abspath(sys.argv[0])))",
          "sys.dont_write_bytecode = True",
          "for stream in (sys.stdout, sys.stderr):",
          "    if hasattr(stream, 'reconfigure'):",
          "        stream.reconfigure(encoding='utf-8', errors='backslashreplace')",
          "",
        ].join("\n"),
      ),
    ),
  );
  return files;
}
async function nodeRuntime(): Promise<HubSkillFile[]> {
  const base = "https://nodejs.org/dist/v24.14.0/";
  const [bytes, hashes, license] = await Promise.all([
    get(base + "win-x64/node.exe"),
    get(base + "SHASUMS256.txt"),
    get("https://raw.githubusercontent.com/nodejs/node/v24.14.0/LICENSE"),
  ]);
  const expected = hashes
    .toString("utf8")
    .split("\n")
    .find((line) => line.endsWith("win-x64/node.exe"))
    ?.split(/\s+/u)[0];
  if (!expected || skillDigest(bytes) !== expected) throw new Error("Node.js 官方摘要校验失败");
  return [file("runtime/node/node.exe", bytes), file("runtime/node/LICENSE", license)];
}

async function upstreamFiles(source: Source, report: (stage: string) => void) {
  const repo = JSON.parse(
    (await get(`https://api.github.com/repos/${source.repository}`)).toString("utf8"),
  );
  const latest = JSON.parse(
    (
      await get(`https://api.github.com/repos/${source.repository}/commits/${repo.default_branch}`)
    ).toString("utf8"),
  );
  const commit = String(latest.sha);
  if (!/^[a-f0-9]{40}$/u.test(commit)) throw new Error("无法固定上游提交");
  const root = `https://raw.githubusercontent.com/${source.repository}/${commit}/`;
  if (source.id === "archify") {
    report("下载原始 Archify 发布文件");
    const files = await readSkillZip(await get(root + "archify.zip"), "source");
    const skill = files.find((item) => item.path.endsWith("/SKILL.md"));
    if (!skill) throw new Error("上游发布包缺少技能入口");
    const skillRoot = skill.path.slice(0, -9);
    const packageFile = files.find((item) => item.path === `${skillRoot}/package.json`);
    const version = packageFile
      ? JSON.parse(Buffer.from(packageFile.data, "base64").toString("utf8")).version
      : null;
    if (typeof version !== "string") throw new Error("上游版本缺失");
    return { files, commit, skillRoot, pluginRoot: "source", version };
  }
  report("下载原始 UI UX Pro Max 文件");
  const tree = JSON.parse(
    (
      await get(`https://api.github.com/repos/${source.repository}/git/trees/${commit}?recursive=1`)
    ).toString("utf8"),
  );
  if (tree.truncated) throw new Error("上游文件列表不完整");
  const selected = (
    tree.tree as { path: string; mode: string; type: string; sha: string }[]
  ).filter(
    (item) =>
      item.type === "blob" &&
      (item.path.startsWith(".claude/skills/ui-ux-pro-max/") ||
        /^LICENSE(?:\.md|\.txt)?$/u.test(item.path)),
  );
  if (
    !selected.length ||
    selected.length > 2000 ||
    selected.some((item) => item.mode !== "100644" && item.mode !== "100755")
  )
    throw new Error("上游技能结构不受支持");
  const files: HubSkillFile[] = [];
  for (let start = 0; start < selected.length; start += 6) {
    const batch = await Promise.all(
      selected.slice(start, start + 6).map(async (item) => {
        hubSkillPathSchema.parse(item.path);
        const bytes = await get(root + item.path);
        const blob = createHash("sha1")
          .update(`blob ${bytes.length}\0`)
          .update(bytes)
          .digest("hex");
        if (blob !== item.sha) throw new Error("上游源文件摘要不一致");
        return file("source/" + item.path, bytes);
      }),
    );
    files.push(...batch);
    report(`下载原始技能文件 ${files.length}/${selected.length}`);
  }
  // 提交摘要进入版本，避免上游未提升版本号时内容变化被客户端误判为已安装。
  return {
    files,
    commit,
    skillRoot: "source/.claude/skills/ui-ux-pro-max",
    pluginRoot: "source",
    version: `1.0.0-${commit.slice(0, 12)}`,
  };
}

export async function prepareSkillSource(
  id: string,
  report: (stage: string) => void,
): Promise<Buffer> {
  const source = SKILL_SOURCES.find((item) => item.id === id);
  if (!source) throw new Error("未知技能来源");
  report("固定上游版本并准备 Windows x64 运行时");
  const [upstream, runtime] = await Promise.all([
    upstreamFiles(source, report),
    source.id === "archify" ? nodeRuntime() : pythonRuntime(),
  ]);
  const manifest: HubSkillManifest = {
    schemaVersion: 1,
    id: source.id,
    name: source.name,
    description: source.description,
    version: upstream.version,
    source: { repository: "https://github.com/" + source.repository, commit: upstream.commit },
    platform: "win32-x64",
    skillRoot: upstream.skillRoot,
    pluginRoot: upstream.pluginRoot,
    runtimes:
      source.id === "archify"
        ? { node: "runtime/node/node.exe" }
        : { python: "runtime/python/python.exe" },
    dependencies: [
      {
        name: source.id === "archify" ? "Node.js" : "Python",
        version: source.id === "archify" ? "24.14.0" : "3.13.7",
        kind: source.id === "archify" ? "node" : "python",
        path: source.id === "archify" ? "runtime/node" : "runtime/python",
      },
    ],
    disableArchifyUpdate: source.id === "archify",
    offlineVerified: true,
  };
  report("校验内容与生成离线包");
  return encodeHubSkillPackage({ manifest, files: [...upstream.files, ...runtime] });
}
