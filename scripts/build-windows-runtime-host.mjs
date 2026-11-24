import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const source = join(root, "scripts/windows-runtime-host");
const portableToolchainRoot = join(root, ".agent-runtime/toolchain");
const portableManifestPath = join(portableToolchainRoot, "manifest.json");

function readPortableToolchainManifest() {
  if (!existsSync(portableManifestPath)) return null;
  try {
    return JSON.parse(readFileSync(portableManifestPath, "utf8"));
  } catch {
    return null;
  }
}

function findExecutableInDirs(names, dirs) {
  const extensions = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of names) {
      for (const ext of extensions) {
        const candidate = join(dir, name.endsWith(ext) ? name : `${name}${ext}`);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function findExecutable(names, extraDirs = []) {
  const pathDirs = (process.env.PATH || "").split(delimiter).filter(Boolean);
  return findExecutableInDirs(names, [...extraDirs, ...pathDirs]);
}

function getPortableBinDirs(manifest) {
  const dirs = [];
  if (manifest && Array.isArray(manifest.binDirs)) {
    for (const dir of manifest.binDirs) {
      if (typeof dir === "string" && existsSync(dir)) dirs.push(dir);
    }
  }
  for (const fallbackDir of [
    join(portableToolchainRoot, "cmake/bin"),
    join(portableToolchainRoot, "ninja"),
    join(portableToolchainRoot, "llvm-mingw/bin"),
  ]) {
    if (existsSync(fallbackDir) && !dirs.includes(fallbackDir)) dirs.push(fallbackDir);
  }
  return dirs;
}

function hasVisualStudio2022(arch) {
  const envInstallDir = process.env.VSINSTALLDIR || process.env.VCINSTALLDIR;
  if (envInstallDir && /2022|17\./i.test(envInstallDir) && existsSync(envInstallDir)) {
    return true;
  }
  const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const vswherePath = join(programFilesX86, "Microsoft Visual Studio", "Installer", "vswhere.exe");
  if (!existsSync(vswherePath)) return false;
  try {
    const component =
      arch === "arm64"
        ? "Microsoft.VisualStudio.Component.VC.Tools.ARM64"
        : "Microsoft.VisualStudio.Component.VC.Tools.x86.x64";
    const result = execFileSync(
      vswherePath,
      [
        "-products",
        "*",
        "-version",
        "[17.0,18.0)",
        "-requires",
        component,
        "-property",
        "installationPath",
      ],
      { encoding: "utf8", windowsHide: true },
    ).trim();
    return result.length > 0;
  } catch {
    return false;
  }
}

export function resolveCmakeCommand() {
  if (process.env.CMAKE) return process.env.CMAKE;
  const manifest = readPortableToolchainManifest();
  if (manifest?.executables?.cmake && existsSync(manifest.executables.cmake)) {
    return manifest.executables.cmake;
  }
  const portableCmake = findExecutable(["cmake"], getPortableBinDirs(manifest));
  return portableCmake || "cmake";
}

function resolveNinjaCommand(manifest, binDirs) {
  if (process.env.NINJA && existsSync(process.env.NINJA)) return process.env.NINJA;
  if (manifest?.executables?.ninja && existsSync(manifest.executables.ninja)) {
    return manifest.executables.ninja;
  }
  return findExecutable(["ninja"], binDirs);
}

function resolveMingwCompiler(arch, manifest, binDirs) {
  const candidates =
    arch === "arm64"
      ? ["aarch64-w64-mingw32-clang++", "aarch64-w64-mingw32-g++"]
      : ["x86_64-w64-mingw32-clang++", "x86_64-w64-mingw32-g++"];
  if (manifest?.executables) {
    for (const candidate of candidates) {
      const configured = manifest.executables[candidate];
      if (typeof configured === "string" && existsSync(configured)) return configured;
    }
  }
  return findExecutable(candidates, binDirs);
}

function buildToolchainEnv(extraDirs) {
  const validDirs = extraDirs.filter((dir) => typeof dir === "string" && existsSync(dir));
  if (validDirs.length === 0) return process.env;
  const nextPath = [
    ...validDirs,
    ...(process.env.PATH || "").split(delimiter).filter(Boolean),
  ].join(delimiter);
  return {
    ...process.env,
    PATH: nextPath,
  };
}

export function resolveRuntimeHostBuild(
  arch,
  hostPlatform = process.platform,
  compiler = process.env.TCODE_WINDOWS_CXX,
  options = {},
) {
  if (arch !== "x64" && arch !== "arm64") {
    throw new Error(`Unsupported runtime host architecture: ${arch}`);
  }
  const cmakeCommand = options.cmakeCommand || resolveCmakeCommand();

  if (hostPlatform === "win32") {
    const manifest = readPortableToolchainManifest();
    const portableBinDirs = getPortableBinDirs(manifest);

    if (compiler) {
      const resolvedCompiler = existsSync(compiler)
        ? compiler
        : findExecutable([compiler], portableBinDirs) || compiler;
      const ninjaPath = resolveNinjaCommand(manifest, portableBinDirs);
      const configureArgs = ninjaPath
        ? [
            "-G",
            "Ninja",
            `-DCMAKE_MAKE_PROGRAM=${ninjaPath}`,
            `-DCMAKE_CXX_COMPILER=${resolvedCompiler}`,
          ]
        : [`-DCMAKE_CXX_COMPILER=${resolvedCompiler}`];
      return {
        cmakeCommand,
        generator: ninjaPath ? "Ninja" : "default",
        multiConfig: false,
        configureArgs,
        env: buildToolchainEnv([
          dirname(cmakeCommand),
          ...(ninjaPath ? [dirname(ninjaPath)] : []),
          ...(existsSync(resolvedCompiler) ? [dirname(resolvedCompiler)] : []),
          ...portableBinDirs,
        ]),
      };
    }

    const msvcAvailable =
      typeof options.hasMsvc === "boolean" ? options.hasMsvc : hasVisualStudio2022(arch);
    if (msvcAvailable) {
      return {
        cmakeCommand,
        generator: "Visual Studio 17 2022",
        multiConfig: true,
        configureArgs: ["-G", "Visual Studio 17 2022", "-A", arch === "arm64" ? "ARM64" : "x64"],
        env: buildToolchainEnv([dirname(cmakeCommand)]),
      };
    }

    const ninjaPath = resolveNinjaCommand(manifest, portableBinDirs);
    const mingwCompiler = resolveMingwCompiler(arch, manifest, portableBinDirs);
    if (ninjaPath && mingwCompiler) {
      return {
        cmakeCommand,
        generator: "Ninja",
        multiConfig: false,
        configureArgs: [
          "-G",
          "Ninja",
          `-DCMAKE_MAKE_PROGRAM=${ninjaPath}`,
          `-DCMAKE_CXX_COMPILER=${mingwCompiler}`,
        ],
        env: buildToolchainEnv([
          dirname(cmakeCommand),
          dirname(ninjaPath),
          dirname(mingwCompiler),
          ...portableBinDirs,
        ]),
      };
    }

    throw new Error(
      `No Windows C++ toolchain found for ${arch}: Visual Studio 17 2022 was not detected, TCODE_WINDOWS_CXX is unset, and Ninja + llvm-mingw fallback was not found in PATH or ${portableToolchainRoot}.`,
    );
  }

  return {
    cmakeCommand,
    generator: "cross",
    multiConfig: false,
    configureArgs: [
      "-DCMAKE_SYSTEM_NAME=Windows",
      `-DCMAKE_CXX_COMPILER=${compiler || (arch === "arm64" ? "aarch64-w64-mingw32-clang++" : "x86_64-w64-mingw32-g++")}`,
    ],
    env: process.env,
  };
}

export function verifyRuntimeHostPe(bytes, arch) {
  const header = bytes.length >= 64 ? bytes.readUInt32LE(60) : -1;
  if (
    bytes.toString("ascii", 0, 2) !== "MZ" ||
    header < 0 ||
    header + 6 > bytes.length ||
    bytes.toString("ascii", header, header + 4) !== "PE\0\0"
  ) {
    throw new Error("Invalid runtime host PE binary");
  }
  if (bytes.readUInt16LE(header + 4) !== (arch === "arm64" ? 0xaa64 : 0x8664)) {
    throw new Error("Runtime host architecture mismatch");
  }
}

async function sourceDigest(includeAcceptance = false) {
  const hash = createHash("sha256");
  const files = [
    "main.cpp",
    "installer-process-helper.cpp",
    "CMakeLists.txt",
    ...(includeAcceptance ? ["acceptance.cpp", "installer-process-fixture.cpp"] : []),
  ];
  for (const name of files) {
    hash.update(await readFile(join(source, name)));
  }
  return hash.digest("hex");
}

function run(cmakeCommand, args, env = process.env) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(cmakeCommand, args, { stdio: "inherit", env });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolveRun() : reject(new Error(`Runtime host CMake failed: ${code}`)),
    );
  });
}

export async function isRuntimeHostReady(outputDir, arch, { includeAcceptance = false } = {}) {
  try {
    const hostBytes = await readFile(join(outputDir, "tcode-runtime-host.exe"));
    const helperBytes = await readFile(join(outputDir, "tcode-installer-process-helper.exe"));
    verifyRuntimeHostPe(hostBytes, arch);
    verifyRuntimeHostPe(helperBytes, arch);
    const manifest = JSON.parse(await readFile(join(outputDir, "build.json"), "utf8"));
    if (
      manifest.source !== (await sourceDigest(includeAcceptance)) ||
      manifest.binary !== createHash("sha256").update(hostBytes).digest("hex") ||
      manifest.installerProcessHelper !== createHash("sha256").update(helperBytes).digest("hex")
    ) {
      return false;
    }
    if (!includeAcceptance) {
      return true;
    }
    const acceptanceBytes = await readFile(join(outputDir, "tcode-runtime-host-acceptance.exe"));
    const fixtureBytes = await readFile(join(outputDir, "tcode-installer-process-fixture.exe"));
    verifyRuntimeHostPe(acceptanceBytes, arch);
    verifyRuntimeHostPe(fixtureBytes, arch);
    return (
      manifest.acceptance === createHash("sha256").update(acceptanceBytes).digest("hex") &&
      manifest.installerProcessFixture === createHash("sha256").update(fixtureBytes).digest("hex")
    );
  } catch {
    return false;
  }
}

export async function buildRuntimeHost({ arch, outputDir, includeAcceptance = false }) {
  const plan = resolveRuntimeHostBuild(arch);
  const work = await mkdtemp(join(tmpdir(), "tcode-runtime-host-"));
  const targets = [
    "tcode-runtime-host",
    "tcode-installer-process-helper",
    ...(includeAcceptance
      ? ["tcode-runtime-host-acceptance", "tcode-installer-process-fixture"]
      : []),
  ];
  try {
    await run(
      plan.cmakeCommand,
      ["-S", source, "-B", work, ...plan.configureArgs, "-DCMAKE_BUILD_TYPE=Release"],
      plan.env,
    );
    await run(
      plan.cmakeCommand,
      [
        "--build",
        work,
        ...(plan.multiConfig ? ["--config", "Release"] : []),
        "--target",
        ...targets,
      ],
      plan.env,
    );
    const releaseDir = plan.multiConfig ? join(work, "Release") : work;
    const hostBytes = await readFile(join(releaseDir, "tcode-runtime-host.exe"));
    const helperBytes = await readFile(join(releaseDir, "tcode-installer-process-helper.exe"));
    verifyRuntimeHostPe(hostBytes, arch);
    verifyRuntimeHostPe(helperBytes, arch);
    await mkdir(outputDir, { recursive: true });
    await copyFile(
      join(releaseDir, "tcode-runtime-host.exe"),
      join(outputDir, "tcode-runtime-host.exe"),
    );
    await copyFile(
      join(releaseDir, "tcode-installer-process-helper.exe"),
      join(outputDir, "tcode-installer-process-helper.exe"),
    );
    const acceptanceDigests = {};
    if (includeAcceptance) {
      for (const [extraName, manifestKey] of [
        ["tcode-runtime-host-acceptance.exe", "acceptance"],
        ["tcode-installer-process-fixture.exe", "installerProcessFixture"],
      ]) {
        const extraBytes = await readFile(join(releaseDir, extraName));
        verifyRuntimeHostPe(extraBytes, arch);
        await copyFile(join(releaseDir, extraName), join(outputDir, extraName));
        acceptanceDigests[manifestKey] = createHash("sha256").update(extraBytes).digest("hex");
      }
    }
    await writeFile(
      join(outputDir, "build.json"),
      JSON.stringify({
        source: await sourceDigest(includeAcceptance),
        binary: createHash("sha256").update(hostBytes).digest("hex"),
        installerProcessHelper: createHash("sha256").update(helperBytes).digest("hex"),
        ...acceptanceDigests,
      }),
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const arch =
    args.find((arg) => arg.startsWith("--arch="))?.slice(7) ||
    process.env.TCODE_TARGET_ARCH ||
    process.arch;
  const outputDir =
    args.find((arg) => arg.startsWith("--output-dir="))?.slice(13) ||
    join(root, "packages/desktop/bundled-tools", `win32-${arch}`, "runtime-host");
  const includeAcceptance = args.includes("--include-acceptance");
  if (!args.includes("--if-windows") || process.platform === "win32") {
    if (
      !args.includes("--ensure") ||
      !(await isRuntimeHostReady(outputDir, arch, { includeAcceptance }))
    ) {
      await buildRuntimeHost({
        arch,
        outputDir,
        includeAcceptance,
      });
    }
  }
}
