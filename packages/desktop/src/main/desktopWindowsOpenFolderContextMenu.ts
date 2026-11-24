import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { toZhOrEnLocale, type Locale, type WindowsExplorerContextMenuResult } from "@tcode/shared";
import { isDesktopSystemIntegrationEnabled } from "./desktopSystemIntegrationPolicy.js";

const MENU_KEY_NAME = "TCode.OpenInTCode";
const DIRECTORY_MENU_KEY = `HKCU\\Software\\Classes\\Directory\\shell\\${MENU_KEY_NAME}`;
const DRIVE_MENU_KEY = `HKCU\\Software\\Classes\\Drive\\shell\\${MENU_KEY_NAME}`;
// 系统右键菜单只内置中英；其它界面语言用英文。
const MENU_LABELS: Record<"zh-CN" | "en-US", string> = {
  "zh-CN": "在TCode中打开",
  "en-US": "Open in TCode",
};

/** 应用写入的两个菜单键：文件夹与磁盘根目录。规则见 desktop-explorer-context-menu.spec.md。 */
export const WINDOWS_OPEN_FOLDER_MENU_KEYS: readonly string[] = [
  DIRECTORY_MENU_KEY,
  DRIVE_MENU_KEY,
];

type WindowsOpenFolderMenuLogger = {
  info: (message: string, detail?: unknown) => void;
  warn: (message: string, detail?: unknown) => void;
};

export interface WindowsOpenFolderRegistryOperation {
  args: string[];
}

/** 注册当前安装所需的运行信息；开发态的 executablePath 是 Electron，必须配合 argv 取得应用入口。 */
interface WindowsOpenFolderMenuOptions {
  executablePath: string;
  argv: readonly string[];
  isDefaultApp: boolean;
  locale: Locale;
}

/**
 * 菜单键的注册表访问接口。默认实现调用 reg.exe；测试注入内存实现，避免触碰真实注册表。
 * 所有方法在失败时抛出带底层原因的 Error，由调用方决定提示或仅记录。
 */
export interface WindowsOpenFolderRegistry {
  /** 写入一批 `reg add` 操作；任一操作失败则抛错。 */
  add(operations: readonly WindowsOpenFolderRegistryOperation[]): Promise<void>;
  /** 删除整个菜单键；键本来就不存在视为成功，返回时键必须已不存在，否则抛错。 */
  remove(key: string): Promise<void>;
  /** 读取菜单键下 command 子键的默认值；键、子键或字符串值不存在时返回 null。 */
  readCommand(key: string): Promise<string | null>;
}

/** reg.exe 一次执行的结果；退出码非 0 不抛错，由调用方按各子命令的语义判断。 */
interface RegCommandResult {
  exitCode: number;
  stderr: string;
}

type RegCommandRunner = (args: readonly string[]) => Promise<RegCommandResult>;

function getWindowsOpenFolderMenuName(locale: Locale): string {
  return MENU_LABELS[toZhOrEnLocale(locale)];
}

function quoteWindowsCommandArg(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

function buildWindowsOpenFolderCommand(
  executablePath: string,
  appArgs: readonly string[] = [],
): string {
  return [
    quoteWindowsCommandArg(executablePath),
    ...appArgs.map(quoteWindowsCommandArg),
    "--open-workspace",
    '"%1"',
  ].join(" ");
}

export function buildWindowsOpenFolderRegistryOperations(options: {
  executablePath: string;
  appArgs?: readonly string[];
  locale: Locale;
}): WindowsOpenFolderRegistryOperation[] {
  const command = buildWindowsOpenFolderCommand(options.executablePath, options.appArgs ?? []);
  const menuName = getWindowsOpenFolderMenuName(options.locale);

  return WINDOWS_OPEN_FOLDER_MENU_KEYS.flatMap((menuKey) => [
    { args: ["add", menuKey, "/ve", "/d", menuName, "/f"] },
    { args: ["add", menuKey, "/v", "MUIVerb", "/t", "REG_SZ", "/d", menuName, "/f"] },
    { args: ["add", menuKey, "/v", "Icon", "/t", "REG_SZ", "/d", options.executablePath, "/f"] },
    { args: ["add", `${menuKey}\\command`, "/ve", "/d", command, "/f"] },
  ]);
}

function resolveMenuAppArgs(options: WindowsOpenFolderMenuOptions): string[] {
  // 开发态 Windows 的 process.execPath 是 Electron 可执行文件。
  // 注册表命令必须同时带上应用入口，否则 Explorer 右键菜单只能启动空 Electron。
  return options.isDefaultApp && options.argv[1] ? [resolve(options.argv[1])] : [];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 保存 OEM 代码页的注册表位置；reg.exe 的控制台输出按该代码页编码。 */
const OEM_CODE_PAGE_REGISTRY_KEY = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage";

/**
 * OEM 代码页到 TextDecoder 编码名的映射，覆盖中日韩与俄语系统。
 * 其他代码页（如 437、850）下 reg.exe 的错误文本是英文，按 UTF-8 解码即可。
 */
const OEM_CODE_PAGE_DECODER_LABELS: Readonly<Record<string, string>> = {
  "65001": "utf-8",
  "936": "gbk",
  "950": "big5",
  "932": "shift_jis",
  "949": "euc-kr",
  "866": "ibm866",
};

/** 从 `reg query ... /v OEMCP` 的输出里取出 OEM 代码页编号；没有该值时返回 null。 */
export function parseOemCodePage(text: string): string | null {
  return /^\s*OEMCP\s+REG_SZ\s+(\d+)\s*$/mu.exec(text)?.[1] ?? null;
}

/**
 * 按 OEM 代码页解码 reg.exe 的 stderr。
 * reg.exe 的错误文本随系统语言本地化，并按控制台 OEM 代码页输出（中文系统是 GBK），
 * 直接按 UTF-8 解码会得到乱码，用户和日志都无法看到真实原因。
 */
export function decodeRegExeOutput(output: Buffer, oemCodePage: string | null): string {
  const label = (oemCodePage !== null && OEM_CODE_PAGE_DECODER_LABELS[oemCodePage]) || "utf-8";

  return new TextDecoder(label).decode(output).trim();
}

interface RawRegCommandResult {
  exitCode: number;
  stdout: Buffer;
  stderr: Buffer;
}

function spawnRegExe(args: readonly string[]): Promise<RawRegCommandResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("reg.exe", [...args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutChunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });
    child.on("error", reject);
    // 用 close 而不是 exit，确保 stdout 与 stderr 已读完再取文本。
    child.on("close", (code) => {
      resolvePromise({
        exitCode: code ?? -1,
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks),
      });
    });
  });
}

let oemCodePageProbe: Promise<string | null> | undefined;

/** 读取本机 OEM 代码页，进程内只探测一次；仅在需要解码错误文本时才会触发。 */
function readOemCodePage(): Promise<string | null> {
  oemCodePageProbe ??= spawnRegExe(["query", OEM_CODE_PAGE_REGISTRY_KEY, "/v", "OEMCP"]).then(
    (result) => (result.exitCode === 0 ? parseOemCodePage(result.stdout.toString("latin1")) : null),
  );

  return oemCodePageProbe;
}

/** 默认的 reg.exe 执行器：stderr 按 OEM 代码页解码，成功时没有 stderr，不会额外探测代码页。 */
export async function runRegExe(args: readonly string[]): Promise<RegCommandResult> {
  const raw = await spawnRegExe(args);
  if (raw.stderr.length === 0) {
    return { exitCode: raw.exitCode, stderr: "" };
  }

  return {
    exitCode: raw.exitCode,
    stderr: decodeRegExeOutput(raw.stderr, await readOemCodePage()),
  };
}

/**
 * 解析 `reg export` 生成的文本，取出默认值（`@="..."`）。
 * .reg 文件里字符串值的反斜杠与双引号以反斜杠转义；hex(2) 等非字符串类型不解析，返回 null。
 */
export function parseRegExportDefaultValue(text: string): string | null {
  const value = /^@="((?:[^"\\]|\\.)*)"\s*$/mu.exec(text)?.[1];
  if (value === undefined) {
    return null;
  }

  return value.replace(/\\(.)/gu, "$1");
}

/**
 * 基于 reg.exe 的菜单键访问。
 * 读取 command 时用 `reg export` 而不是 `reg query`：query 的输出按控制台代码页编码，
 * 用户名含中文时无法可靠还原路径；export 固定写 UTF-16 文件，路径不会被破坏。
 */
export function createRegExeRegistry(
  dependencies: {
    runReg?: RegCommandRunner;
    createTempDirectory?: () => Promise<string>;
  } = {},
): WindowsOpenFolderRegistry {
  const runReg = dependencies.runReg ?? runRegExe;
  const createTempDirectory =
    dependencies.createTempDirectory ?? (() => mkdtemp(join(tmpdir(), "tcode-open-folder-menu-")));

  return {
    async add(operations) {
      await Promise.all(
        operations.map(async (operation) => {
          const result = await runReg(operation.args);
          if (result.exitCode !== 0) {
            throw new Error(
              `reg.exe ${operation.args[0]} 失败，退出码 ${result.exitCode}：${result.stderr}`,
            );
          }
        }),
      );
    },

    async remove(key) {
      const deleteResult = await runReg(["delete", key, "/f"]);
      // reg delete 对“键不存在”同样返回非 0，且提示语随系统语言变化，无法可靠区分，
      // 因此只以删除之后键是否仍然存在作为判据。
      const stillExists = (await runReg(["query", key])).exitCode === 0;
      if (stillExists) {
        throw new Error(
          `注册表项仍存在：${key}（reg delete 退出码 ${deleteResult.exitCode}：${deleteResult.stderr}）`,
        );
      }
    },

    async readCommand(key) {
      const directory = await createTempDirectory();
      try {
        const exportFile = join(directory, "command.reg");
        const result = await runReg(["export", `${key}\\command`, exportFile, "/y"]);
        if (result.exitCode !== 0) {
          return null;
        }

        return parseRegExportDefaultValue((await readFile(exportFile)).toString("utf16le"));
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

/**
 * 写入两个菜单键。用户在设置页主动开启时调用，失败时抛出带底层原因的错误。
 * 同名键已存在时直接覆盖，菜单以最后一次写入的安装为准。
 */
export async function registerWindowsOpenFolderContextMenu(
  options: WindowsOpenFolderMenuOptions & { registry?: WindowsOpenFolderRegistry },
): Promise<void> {
  const registry = options.registry ?? createRegExeRegistry();
  const operations = buildWindowsOpenFolderRegistryOperations({
    executablePath: options.executablePath,
    appArgs: resolveMenuAppArgs(options),
    locale: options.locale,
  });

  await registry.add(operations);
}

/**
 * 删除两个菜单键。用户在设置页主动关闭时调用，不论命令指向哪个安装都删除。
 * 两个键都会尝试删除，任一失败时在全部尝试后抛出第一个失败，尽量缩小残留范围。
 */
export async function unregisterWindowsOpenFolderContextMenu(
  options: { registry?: WindowsOpenFolderRegistry } = {},
): Promise<void> {
  const registry = options.registry ?? createRegExeRegistry();
  const results = await Promise.allSettled(
    WINDOWS_OPEN_FOLDER_MENU_KEYS.map((key) => registry.remove(key)),
  );
  const failure = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (failure) {
    throw failure.reason;
  }
}

function isSameCommand(left: string, right: string): boolean {
  // Windows 路径不区分大小写；注册表里读到的命令大小写可能与当前进程路径不同。
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/**
 * 启动与语言变更时按设置收敛注册表，不向外抛错（失败只记录，下次启动再收敛）：
 * - 设置开启：重写两个键，使可执行文件路径与菜单文案保持最新；
 * - 设置关闭：只删除命令恰好指向当前可执行文件的键，用来清理旧版本自动注册的残留，
 *   指向其他安装的键保持不动，预览版或开发版启动时不会拆掉正式版的注册。
 * `TCODE_SKIP_SYSTEM_INTEGRATION=1` 时不读也不写注册表。
 */
export async function reconcileWindowsOpenFolderContextMenu(
  options: WindowsOpenFolderMenuOptions & {
    platform: NodeJS.Platform;
    enabled: boolean;
    logger: WindowsOpenFolderMenuLogger;
    env?: Readonly<NodeJS.ProcessEnv>;
    registry?: WindowsOpenFolderRegistry;
  },
): Promise<void> {
  if (options.platform !== "win32") {
    return;
  }

  if (!isDesktopSystemIntegrationEnabled(options.env)) {
    options.logger.info(
      "[open-folder] 已按 TCODE_SKIP_SYSTEM_INTEGRATION 跳过 Windows Explorer 右键菜单对账",
      { enabled: options.enabled },
    );
    return;
  }

  const registry = options.registry ?? createRegExeRegistry();

  if (options.enabled) {
    try {
      await registerWindowsOpenFolderContextMenu({ ...options, registry });
      options.logger.info("[open-folder] Windows Explorer 右键菜单已安装或更新", {
        executablePath: options.executablePath,
        hasDefaultAppEntry: resolveMenuAppArgs(options).length > 0,
        locale: options.locale,
      });
    } catch (error) {
      options.logger.warn("[open-folder] Windows Explorer 右键菜单安装失败", {
        error: errorMessage(error),
      });
    }
    return;
  }

  const ownCommand = buildWindowsOpenFolderCommand(
    options.executablePath,
    resolveMenuAppArgs(options),
  );
  for (const key of WINDOWS_OPEN_FOLDER_MENU_KEYS) {
    try {
      const command = await registry.readCommand(key);
      if (command === null) {
        continue;
      }

      if (!isSameCommand(command, ownCommand)) {
        options.logger.info(
          "[open-folder] Windows Explorer 右键菜单项指向其他安装，设置关闭时保持不动",
          { key, command },
        );
        continue;
      }

      await registry.remove(key);
      options.logger.info("[open-folder] 设置已关闭，已清理指向当前安装的右键菜单项", { key });
    } catch (error) {
      options.logger.warn("[open-folder] 清理 Windows Explorer 右键菜单残留失败", {
        key,
        error: errorMessage(error),
      });
    }
  }
}

export interface WindowsOpenFolderMenuControllerDependencies {
  platform: NodeJS.Platform;
  /** 每次切换时读取，使语言变更后重新开启的菜单使用最新文案。 */
  getMenuOptions: () => WindowsOpenFolderMenuOptions;
  /** 把开关写入设置；只在注册表操作成功之后调用。 */
  persistEnabled: (enabled: boolean) => Promise<void>;
  /** 设置写入成功后通知所有窗口刷新设置。 */
  notifySettingsChanged: () => void;
  logger: WindowsOpenFolderMenuLogger;
  /** 仅供测试注入；默认使用 reg.exe。 */
  registry?: WindowsOpenFolderRegistry;
}

/**
 * 设置页「Explorer 右键菜单」开关的唯一所有者，运行在 Main 进程。
 *
 * 持有期望状态的内存副本，供启动对账与语言变更读取；切换时按「注册表 → 设置 → 通知」的顺序执行，
 * 任一步失败都不继续后续步骤，也不改动内存状态，保证设置不会领先于注册表。
 * 若注册表已改动而设置写入失败，注册表与设置会暂时不一致，下次启动对账按设置值收敛。
 * 切换请求在同一实例内串行执行，避免连续点击使两次注册表操作交错。
 */
interface WindowsOpenFolderMenuController {
  /** 启动时用已读取的设置初始化内存状态；不触碰注册表。 */
  syncEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  /**
   * 用户显式切换：不受 TCODE_SKIP_SYSTEM_INTEGRATION 影响，因为这是用户主动要求的操作。
   * 失败不抛出，以 `{ success: false, error }` 返回底层原因；非 Windows 平台直接失败。
   */
  setEnabled(enabled: boolean): Promise<WindowsExplorerContextMenuResult>;
}

export function createWindowsOpenFolderMenuController(
  dependencies: WindowsOpenFolderMenuControllerDependencies,
): WindowsOpenFolderMenuController {
  const { platform, getMenuOptions, persistEnabled, notifySettingsChanged, logger, registry } =
    dependencies;
  let enabled = false;
  // 串行队列的尾部；只表示“前一次已结束”，永远不会 reject，前一次失败也不阻塞后一次。
  let queueTail: Promise<void> = Promise.resolve();

  async function apply(next: boolean): Promise<WindowsExplorerContextMenuResult> {
    if (platform !== "win32") {
      logger.warn("[open-folder] 当前平台不支持资源管理器右键菜单，已拒绝切换", {
        platform,
        enabled: next,
      });
      return {
        success: false,
        error: `仅 Windows 支持资源管理器右键菜单，当前平台：${platform}`,
      };
    }

    logger.info("[open-folder] 用户切换 Windows Explorer 右键菜单", { enabled: next });
    try {
      if (next) {
        await registerWindowsOpenFolderContextMenu({ ...getMenuOptions(), registry });
      } else {
        await unregisterWindowsOpenFolderContextMenu({ registry });
      }
      await persistEnabled(next);
    } catch (error) {
      const message = errorMessage(error);
      logger.warn("[open-folder] 切换 Windows Explorer 右键菜单失败", {
        enabled: next,
        error: message,
      });
      return { success: false, error: message };
    }

    enabled = next;
    try {
      notifySettingsChanged();
    } catch (error) {
      // 注册表与设置都已生效，窗口刷新失败不改变切换结果；其他窗口下次读取设置时同步。
      logger.warn("[open-folder] 右键菜单设置已保存，但通知窗口刷新失败", {
        enabled: next,
        error: errorMessage(error),
      });
    }
    logger.info("[open-folder] Windows Explorer 右键菜单已切换", { enabled: next });
    return { success: true };
  }

  return {
    syncEnabled(value) {
      enabled = value;
    },

    isEnabled() {
      return enabled;
    },

    setEnabled(next) {
      const result = queueTail.then(() => apply(next));
      queueTail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };
}
