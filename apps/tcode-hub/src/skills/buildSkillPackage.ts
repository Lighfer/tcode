import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hubSkillManifestSchema, type HubSkillManifest } from "@tcode/shared/hub-skills";
import {
  encodeHubSkillPackage,
  skillDigest,
  type HubSkillFile,
} from "@tcode/shared/hub-skills-node";
import { readSkillZip } from "./skillSources.js";

export const SKILL_DEPENDENCY_REGISTRIES = {
  npm: "http://192.168.9.164:8081/repository/npm-group/",
  // Nexus 仓库根是浏览页面；pip 必须使用标准 simple 索引才能找到依赖。
  python: "http://192.168.9.164:8081/repository/python-pip/simple/",
} as const;

async function collect(root: string, prefix = ""): Promise<HubSkillFile[]> {
  const files: HubSkillFile[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === ".bin") continue;
    if (entry.isSymbolicLink()) throw new Error("准备目录不能包含符号链接，请先物化所需文件");
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await collect(join(root, entry.name), path)));
    else if (entry.isFile()) {
      const bytes = await readFile(join(root, entry.name));
      files.push({ path, data: bytes.toString("base64"), sha256: skillDigest(bytes) });
    } else throw new Error("准备目录包含特殊文件");
  }
  return files;
}

/** 准备环境可访问内网包仓库；生成的最终包不需要终端联网安装依赖。 */
export async function buildSkillPackage(input: {
  directory: string;
  manifest: unknown;
  workDirectory: string;
  npmPackages?: string[];
  pythonPackages?: string[];
  npmExecutable?: string;
  pythonExecutable?: string;
}): Promise<Buffer> {
  const manifest: HubSkillManifest = hubSkillManifestSchema.parse(input.manifest);
  if (manifest.platform !== "win32-x64") throw new Error("首批依赖准备仅支持 Windows x64");
  const files = await collect(input.directory);
  const dependencies = [...manifest.dependencies];
  const run = promisify(execFile);
  await mkdir(input.workDirectory, { recursive: true });
  if (input.npmPackages?.length) {
    if (
      !manifest.runtimes.node ||
      input.npmPackages.some(
        (value) =>
          !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+@\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/iu.test(value),
      )
    )
      throw new Error("npm 依赖必须指定完整版本并提供 Node 运行时");
    const prefix = join(input.workDirectory, "npm");
    await mkdir(prefix, { recursive: true });
    await writeFile(join(prefix, "package.json"), JSON.stringify({ private: true }));
    const args = [
      "install",
      "--prefix",
      prefix,
      "--registry",
      SKILL_DEPENDENCY_REGISTRIES.npm,
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--os=win32",
      "--cpu=x64",
      "--save-exact",
      ...input.npmPackages,
    ];
    // Windows 使用 npm CLI 的脚本入口，避免经 cmd 拼接用户输入。
    const npm = input.npmExecutable ?? "npm";
    await run(
      npm.endsWith(".js") ? process.execPath : npm,
      npm.endsWith(".js") ? [npm, ...args] : args,
      { windowsHide: true, timeout: 300000, maxBuffer: 4 * 1024 * 1024 },
    );
    const modules = await collect(
      join(prefix, "node_modules"),
      `${manifest.pluginRoot}/node_modules`,
    );
    for (const item of modules) {
      if (item.path.endsWith("/package.json")) {
        const pkg = JSON.parse(Buffer.from(item.data, "base64").toString("utf8"));
        if (
          pkg.scripts?.install ||
          pkg.scripts?.preinstall ||
          pkg.scripts?.postinstall ||
          pkg.gypfile
        )
          throw new Error(
            "依赖包含安装脚本或原生构建，请在 Windows x64 单独准备并完成离线验证后上传",
          );
      }
    }
    files.push(...modules);
    const lock = await readFile(join(prefix, "package-lock.json"));
    files.push({
      path: "dependency-lock/npm-package-lock.json",
      data: lock.toString("base64"),
      sha256: skillDigest(lock),
    });
    dependencies.push(
      ...input.npmPackages.map((name) => ({
        name,
        version: name.slice(name.lastIndexOf("@") + 1),
        kind: "node" as const,
        path: `${manifest.pluginRoot}/node_modules`,
      })),
    );
  }
  if (input.pythonPackages?.length) {
    if (
      !manifest.runtimes.python ||
      input.pythonPackages.some(
        (value) => !/^[A-Za-z0-9_.-]+==\d+(?:\.\d+)+(?:[a-z0-9.]*)$/iu.test(value),
      )
    )
      throw new Error("Python 依赖必须指定完整版本并提供 Python 运行时");
    const wheels = join(input.workDirectory, "wheels");
    await mkdir(wheels, { recursive: true });
    await run(
      input.pythonExecutable ?? "python",
      [
        "-m",
        "pip",
        "download",
        "--disable-pip-version-check",
        "--index-url",
        SKILL_DEPENDENCY_REGISTRIES.python,
        "--trusted-host",
        "192.168.9.164",
        "--only-binary=:all:",
        "--platform",
        "win_amd64",
        "--python-version",
        "313",
        "--implementation",
        "cp",
        "--abi",
        "cp313",
        "--dest",
        wheels,
        ...input.pythonPackages,
      ],
      { windowsHide: true, timeout: 300000, maxBuffer: 4 * 1024 * 1024 },
    );
    const runtimeRoot = manifest.runtimes.python.slice(
      0,
      manifest.runtimes.python.lastIndexOf("/"),
    );
    for (const name of await readdir(wheels)) {
      if (!name.endsWith(".whl")) throw new Error("Python 依赖必须提供完整 wheel 包");
      const bytes = await readFile(join(wheels, name));
      const unpacked = await readSkillZip(bytes, `${runtimeRoot}/Lib/site-packages`);
      if (unpacked.some((item) => /\.data\/|\.pth$/u.test(item.path)))
        throw new Error("该 wheel 需要额外安装步骤，请单独准备并验证完整运行环境");
      files.push(...unpacked);
      dependencies.push({
        name,
        version: name.split("-")[1]!,
        kind: "python",
        path: `${runtimeRoot}/Lib/site-packages`,
      });
    }
    const config = files.find((item) => item.path === `${runtimeRoot}/python313._pth`);
    if (!config) throw new Error("Python 3.13 嵌入式运行时缺少路径配置");
    // 只调整独立 Python 运行时的搜索路径，技能源文件保持原样。
    const bytes = Buffer.from(
      Buffer.from(config.data, "base64").toString("utf8") + "\nLib/site-packages\n",
    );
    config.data = bytes.toString("base64");
    config.sha256 = skillDigest(bytes);
  }
  return encodeHubSkillPackage({ manifest: { ...manifest, dependencies }, files });
}
