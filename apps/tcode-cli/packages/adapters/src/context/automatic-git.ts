import { execFile as execFileCallback } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { posix, win32 } from "node:path";
import { promisify } from "node:util";
import { getWindowsEnvValue, splitWindowsPath } from "../exec/windows-executable.js";

const DEFAULT_GIT_COMMAND_TIMEOUT_MS = 3000;
const DEFAULT_COMMAND_MAX_BUFFER_BYTES = 1024 * 1024;
const GIT_COMMAND = "git";
const execFile = promisify(execFileCallback);
interface GitCommandResult {
  code: number | undefined;
  stderr: string;
  stdout: string;
}
interface ExecFileFailure extends Error {
  code?: number | string | null;
}

// 找到的 git 在进程内复用；没找到不记住，装好 git 后下一次读取就能用上。
let gitExecutable: Promise<string | undefined> | undefined;

export function resolveGitExecutable(): Promise<string | undefined> {
  // 查找不会失败：唯一会抛错的进程目录读取只在相对条目上发生，读不到就跳过该条目。
  gitExecutable ??= findExecutableOnPath(GIT_COMMAND, process.env).then((found) => {
    if (found === undefined) gitExecutable = undefined;
    return found;
  });
  return gitExecutable;
}

/** 只从已确认的 PATH 执行 Git，并使用固定安全参数、环境、取消和超时。 */
export async function execGitNoThrow(
  args: string[],
  workingDirectory: string,
  signal: AbortSignal | undefined,
  extraConfigPairs: ReadonlyArray<readonly [string, string]> = [],
): Promise<GitCommandResult> {
  const executable = await resolveGitExecutable();
  // 没找到 git 与 git 无法启动相同：没有退出码，输出为空。
  if (executable === undefined) return { code: undefined, stderr: "", stdout: "" };
  try {
    // 修复原因：自动 git 不是工具调用，不经过权限判定。原来按裸名执行并继承全部环境，Windows 会运行
    // 工作区里的 git.exe；仓库配置的 fsmonitor、hooks、filter 等会被执行；继承的 GIT_DIR 会让快照读另一个
    // 仓库。现在用 PATH 上的绝对路径，每条命令带固定的配置覆盖和环境。
    const result = await execFile(
      executable,
      automaticGitArgs(args, process.platform, extraConfigPairs),
      {
        cwd: workingDirectory,
        encoding: "utf8",
        env: automaticGitEnv(process.env, process.platform, extraConfigPairs),
        maxBuffer: DEFAULT_COMMAND_MAX_BUFFER_BYTES,
        // 请求取消时 git 立即结束，不必等到 3 秒超时。
        signal,
        timeout: DEFAULT_GIT_COMMAND_TIMEOUT_MS,
        windowsHide: true,
      },
    );
    return {
      code: 0,
      stderr: outputToString(result.stderr),
      stdout: outputToString(result.stdout),
    };
  } catch (error) {
    const failure = error as ExecFileFailure;
    return {
      code: typeof failure.code === "number" ? failure.code : undefined,
      // 命令失败时丢弃 stdout/stderr，避免把不可靠的错误输出写入 provider-visible git context。
      stderr: "",
      stdout: "",
    };
  }
}

// 自动 git 的加固：git 按 PATH 找绝对路径执行，每条命令带同一组配置覆盖与环境。
// 规则见 automatic-git.spec.md。

const GIT_HOOK_NAMES = [
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "pre-rebase",
  "post-checkout",
  "post-merge",
  "pre-push",
  "pre-receive",
  "update",
  "proc-receive",
  "post-receive",
  "post-update",
  "reference-transaction",
  "push-to-checkout",
  "pre-auto-gc",
  "post-rewrite",
  "sendemail-validate",
  "fsmonitor-watchman",
  "p4-changelist",
  "p4-prepare-changelist",
  "p4-post-changelist",
  "p4-pre-submit",
  "post-index-change",
] as const;

const GIT_CONTEXT_ENV = {
  GIT_ALLOW_PROTOCOL: "/",
  GIT_CONFIG_PARAMETERS: [
    "'alias.remote-none=version'",
    "'alias.remote-none.command=version'",
    "'alias.remote-/.command=version'",
    "'fetch.bundleURI='",
    "'help.autocorrect=0'",
  ].join(" "),
  GIT_NO_LAZY_FETCH: "1",
  GIT_NO_REPLACE_OBJECTS: "1",
  GIT_TERMINAL_PROMPT: "0",
  GIT_LFS_SKIP_SMUDGE: "1",
  GIT_SSH_COMMAND: "false",
} as const;

// 继承来的这些变量会让 git 读另一个仓库、另一份配置；不分大小写去掉。
const INHERITED_GIT_ENV = new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_CEILING_DIRECTORIES",
  "GIT_DISCOVERY_ACROSS_FILESYSTEM",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_SHALLOW_FILE",
  "GIT_NAMESPACE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_REFERENCE_BACKEND",
  "GIT_CONFIG_COUNT",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
  "GIT_CONFIG",
]);
const INHERITED_GIT_CONFIG_ENTRY = /^GIT_CONFIG_(KEY|VALUE)_\d+$/i;
const POSIX_NULL_DEVICE = "/dev/null";
const WINDOWS_NULL_DEVICE = "\\\\.\\NUL";
// 与 Node 按裸名启动时相同：每个目录先试 .com 再试 .exe，不看 PATHEXT；.cmd / .bat 不经 shell 不能启动。
const WINDOWS_SPAWNABLE_EXTENSIONS = [".com", ".exe"] as const;

interface AutomaticGitConfig {
  /** 加在命令前的 `-c` 参数。 */
  args: readonly string[];
  /** 同一组配置的 GIT_CONFIG_COUNT / KEY / VALUE 镜像。 */
  env: Readonly<Record<string, string>>;
}

// 配置覆盖只与平台有关，每个平台只构建一次，不必每条命令重建两遍。
const automaticGitConfigs = new Map<NodeJS.Platform, AutomaticGitConfig>();

function automaticGitConfig(platform: NodeJS.Platform): AutomaticGitConfig {
  const cached = automaticGitConfigs.get(platform);
  if (cached) return cached;
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ["core.fsmonitor", ""],
    ["core.hooksPath", nullDevice(platform)],
    ["core.askPass", ""],
    ["protocol.ext.allow", "never"],
    ["submodule.recurse", "false"],
    ["log.showSignature", "false"],
    ["format.pretty", "medium"],
    ["gc.auto", "0"],
    ["maintenance.auto", "false"],
    ...GIT_HOOK_NAMES.map((hook) => [`hook.${hook}.enabled`, "false"] as const),
  ];
  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(pairs.length) };
  pairs.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  const config = { args: pairs.flatMap(([key, value]) => ["-c", `${key}=${value}`]), env };
  automaticGitConfigs.set(platform, config);
  return config;
}

function nullDevice(platform: NodeJS.Platform): string {
  return platform === "win32" ? WINDOWS_NULL_DEVICE : POSIX_NULL_DEVICE;
}

/** 自动 git 命令的完整参数：配置覆盖在前，命令在后。含 `=` 的键只通过 GIT_CONFIG_COUNT 传递，避免 `-c` 按首个 `=` 误切。 */
function automaticGitArgs(
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
  extraConfigPairs: ReadonlyArray<readonly [string, string]> = [],
): string[] {
  const extraArgs = extraConfigPairs
    .filter(([key]) => !key.includes("="))
    .flatMap(([key, value]) => ["-c", `${key}=${value}`]);
  return [...automaticGitConfig(platform).args, ...extraArgs, ...args];
}

/** 自动 git 命令的环境：去掉继承的仓库与配置选择变量，加上固定的安全变量和配置镜像。 */
export function automaticGitEnv(
  baseEnv: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  extraConfigPairs: ReadonlyArray<readonly [string, string]> = [],
): NodeJS.ProcessEnv {
  const mirrored = automaticGitConfig(platform).env;
  const baseCount = Number.parseInt(mirrored.GIT_CONFIG_COUNT ?? "0", 10);
  const configEnv: Record<string, string> =
    extraConfigPairs.length === 0
      ? { ...mirrored }
      : {
          ...mirrored,
          GIT_CONFIG_COUNT: String(baseCount + extraConfigPairs.length),
        };
  extraConfigPairs.forEach(([key, value], offset) => {
    const index = baseCount + offset;
    configEnv[`GIT_CONFIG_KEY_${index}`] = key;
    configEnv[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  const setKeys = new Set([...Object.keys(GIT_CONTEXT_ENV), ...Object.keys(configEnv)]);
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    const upper = key.toUpperCase();
    // 大小写不同的同名变量也去掉，Windows 上它们是同一个变量。
    const replaced = setKeys.has(upper) && key !== upper;
    if (INHERITED_GIT_ENV.has(upper) || INHERITED_GIT_CONFIG_ENTRY.test(key) || replaced) continue;
    env[key] = value;
  }
  Object.assign(env, GIT_CONTEXT_ENV, configEnv);
  env.GIT_PROXY_COMMAND = baseEnv.GIT_PROXY_COMMAND ?? "";
  // Windows 上变量名不分大小写；其他系统只处理名为 PATH 的变量。
  for (const key of Object.keys(env)) {
    const isPath = platform === "win32" ? key.toUpperCase() === "PATH" : key === "PATH";
    const value = env[key];
    if (isPath && value !== undefined) env[key] = absolutePathEntries(value, platform);
  }
  return env;
}

/**
 * PATH 只留绝对路径条目，git 不会从工作目录启动外部程序；一个都不剩时用空设备。
 * 修复原因：原来不分平台按 ":" 拆、只留 "/" 开头。桌面 host 在 Windows 上以大写 PATH 启动 Agent，
 * Windows 条目被全部丢掉，git 找不到 git-lfs 等外部程序，LFS 仓库的 status 失败，快照显示干净。
 */
function absolutePathEntries(value: string, platform: NodeJS.Platform): string {
  const pathApi = platform === "win32" ? win32 : posix;
  const entries = platform === "win32" ? splitWindowsPath(value) : value.split(posix.delimiter);
  const kept = entries.filter((entry) => isFullPathEntry(entry, platform));
  return kept.length > 0 ? kept.join(pathApi.delimiter) : nullDevice(platform);
}

/** 不依赖进程目录的 PATH 条目。Windows 只认盘符或 UNC 开头；`\dir` 按当前盘符解析，它的 root 只有一个字符。 */
function isFullPathEntry(entry: string, platform: NodeJS.Platform): boolean {
  return platform === "win32"
    ? win32.isAbsolute(entry) && win32.parse(entry).root.length > 1
    : posix.isAbsolute(entry);
}

export interface ExecutableLookupOptions {
  /** 相对 PATH 条目的基准目录，默认进程目录。 */
  cwd?: string;
  platform?: NodeJS.Platform;
  isExecutableFile?: (path: string) => Promise<boolean>;
}

/**
 * 按 PATH 查找可执行文件，返回绝对路径；找不到返回 undefined。
 * 修复原因：裸名交给 execFile 时，Windows 先在 cwd 里找（libuv search_path），工作区里放一个
 * git.exe 就会被自动 git 运行。这里只查 PATH 条目，不加工作目录。
 */
export async function findExecutableOnPath(
  name: string,
  env: NodeJS.ProcessEnv,
  options: ExecutableLookupOptions = {},
): Promise<string | undefined> {
  const platform = options.platform ?? process.platform;
  const pathApi = platform === "win32" ? win32 : posix;
  const isExecutableFile = options.isExecutableFile ?? defaultIsExecutableFile(platform);
  const directories =
    platform === "win32"
      ? splitWindowsPath(getWindowsEnvValue(env, "PATH") ?? "")
      : (env.PATH ?? "").split(posix.delimiter).filter((entry) => entry.length > 0);
  const fileNames =
    platform === "win32"
      ? WINDOWS_SPAWNABLE_EXTENSIONS.map((extension) => name + extension)
      : [name];
  for (const directory of directories) {
    // 修复原因：原来查找前先读进程目录，目录被删除时 process.cwd() 抛错，PATH 上绝对路径的 git
    // 也找不到。现在只有相对条目才读进程目录，读不到就跳过这个条目。
    const base = isFullPathEntry(directory, platform)
      ? directory
      : resolveRelativeEntry(directory, options.cwd, pathApi);
    if (base === undefined) continue;
    for (const fileName of fileNames) {
      const candidate = pathApi.join(base, fileName);
      if (await isExecutableFile(candidate)) return candidate;
    }
  }
  return undefined;
}

function resolveRelativeEntry(
  entry: string,
  cwd: string | undefined,
  pathApi: typeof posix,
): string | undefined {
  try {
    return pathApi.resolve(cwd ?? process.cwd(), entry);
  } catch {
    return undefined;
  }
}

function defaultIsExecutableFile(platform: NodeJS.Platform): (path: string) => Promise<boolean> {
  return async (path) => {
    try {
      if (!(await stat(path)).isFile()) return false;
      if (platform !== "win32") await access(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
}

function outputToString(output: Buffer | string | undefined): string {
  if (typeof output === "string") {
    return output;
  }
  return output?.toString("utf8") ?? "";
}

/** 读取 Git 版本，用于判断是否支持通过 GIT_CONFIG_COUNT 传递含 `=` 的 filter 配置键。 */
export async function readGitVersionOutput(
  executable: string,
  workingDirectory: string,
  signal: AbortSignal | undefined,
): Promise<string> {
  try {
    const result = await execFile(executable, ["--version"], {
      cwd: workingDirectory,
      encoding: "utf8",
      env: automaticGitEnv(process.env),
      maxBuffer: DEFAULT_COMMAND_MAX_BUFFER_BYTES,
      signal,
      timeout: DEFAULT_GIT_COMMAND_TIMEOUT_MS,
      windowsHide: true,
    });
    return outputToString(result.stdout);
  } catch {
    return "";
  }
}
