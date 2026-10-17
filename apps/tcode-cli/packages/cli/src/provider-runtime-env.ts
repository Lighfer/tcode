import { access, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  materializeTCodeBuiltinProviderConfig,
  NodeTCodeBuiltinProviderConfigSource,
  PERSONAL_PROVIDER_CONFIG_FILE_NAME,
  TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV,
  TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV,
  TCODE_PERSONAL_PROVIDER_CONFIG_FILE_ENV,
} from "@tcode/provider-node";
import type { CliEnv } from "./env.js";

export const SEA_TCODE_BUILTIN_PROVIDER_CONFIG_ASSET_KEY = "tcode-provider/tcode-builtin.json";

type SeaProviderConfigAssets = Pick<typeof import("node:sea"), "getAsset" | "isSea">;

interface PrepareCliProviderRuntimeEnvOptions {
  readonly argv: readonly string[];
  readonly env: CliEnv;
  readonly dataBaseDir?: string;
  readonly entrypoint?: string;
  readonly sea?: SeaProviderConfigAssets;
}

/** 为运行 Core 或写入模型选择的 CLI Entry 定位同一 Environment 的 Provider Config。 */
export async function prepareCliProviderRuntimeEnv(
  options: PrepareCliProviderRuntimeEnvOptions,
): Promise<Record<string, string>> {
  if (!requiresProviderRuntime(options.argv)) return {};

  const explicitTCodeBuiltin = options.env[TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV]?.trim();
  const explicitPersonal = options.env[TCODE_PERSONAL_PROVIDER_CONFIG_FILE_ENV]?.trim();
  const dataBaseDir = options.dataBaseDir ?? options.env.TCODE_DATA_BASE_DIR?.trim() ?? homedir();
  if (explicitTCodeBuiltin && explicitPersonal) {
    return {
      [TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV]: explicitTCodeBuiltin,
      [TCODE_PERSONAL_PROVIDER_CONFIG_FILE_ENV]: explicitPersonal,
      ...(options.env[TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV]?.trim()
        ? {
            [TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV]:
              options.env[TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV]!.trim(),
          }
        : {}),
    };
  }

  const tcodeBuiltinFilePath =
    explicitTCodeBuiltin ??
    (await resolveBundledTCodeBuiltinProviderConfig({
      dataBaseDir,
      entrypoint: options.entrypoint ?? process.argv[1],
      sea: options.sea ?? getSeaProviderConfigAssets(),
    }));
  const personalFilePath =
    explicitPersonal ?? join(dataBaseDir, ".tcode", "v2", PERSONAL_PROVIDER_CONFIG_FILE_NAME);
  const source = new NodeTCodeBuiltinProviderConfigSource({
    bundledFilePath: tcodeBuiltinFilePath,
    bundledOnly: true,
    watch: false,
  });
  // 远端目录已退役，CLI 与桌面一样直接读取随包基础规则，不再生成活动目录缓存。
  try {
    await source.read();
  } finally {
    source.dispose();
  }

  return {
    [TCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV]: tcodeBuiltinFilePath,
    [TCODE_BUILTIN_PROVIDER_BUNDLED_CONFIG_FILE_ENV]: tcodeBuiltinFilePath,
    [TCODE_PERSONAL_PROVIDER_CONFIG_FILE_ENV]: personalFilePath,
  };
}

function requiresProviderRuntime(argv: readonly string[]): boolean {
  if (argv.some((arg) => arg === "--help" || arg === "-h" || arg === "--version" || arg === "-v")) {
    return false;
  }
  if (
    argv.some(
      (arg) =>
        arg === "--prompt" ||
        arg.startsWith("--prompt=") ||
        arg === "--target" ||
        arg.startsWith("--target="),
    )
  ) {
    return true;
  }

  const command = argv[0];
  if (command === undefined || command.startsWith("-")) return true;
  return (
    command === "tui" ||
    command === "app-server" ||
    command === "agent-server" ||
    command === "login" ||
    command === "logout"
  );
}

async function resolveBundledTCodeBuiltinProviderConfig(input: {
  readonly dataBaseDir: string;
  readonly entrypoint: string | undefined;
  readonly sea: SeaProviderConfigAssets | undefined;
}): Promise<string> {
  if (input.sea?.isSea()) {
    const content = input.sea.getAsset(SEA_TCODE_BUILTIN_PROVIDER_CONFIG_ASSET_KEY, "utf8");
    return materializeTCodeBuiltinProviderConfig({
      environmentConfigRoot: join(input.dataBaseDir, ".tcode", "v2"),
      content,
    });
  }

  const entrypoint = input.entrypoint?.trim();
  if (!entrypoint) throw new Error("无法定位 CLI 随包模型规则：缺少入口路径");
  // 全局 bin 可以是软链接，随包配置必须相对真实入口定位。
  const entryDirectory = dirname(await realpath(resolve(entrypoint)));
  const candidates = [
    join(entryDirectory, "provider", "tcode-builtin.json"),
    resolve(entryDirectory, "../../../../../config/provider/tcode-builtin.json"),
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  throw new Error(`无法定位 CLI 随包模型规则：${candidates.join(", ")}`);
}

function getSeaProviderConfigAssets(): SeaProviderConfigAssets | undefined {
  const getBuiltinModule = process.getBuiltinModule as
    | ((id: "node:sea") => typeof import("node:sea"))
    | undefined;
  return getBuiltinModule?.("node:sea");
}
