export type TCodeAgentBinaryKind = "native-binary";

export interface TCodeAgentRuntimeDescriptor {
  binaryKind: TCodeAgentBinaryKind;
  binaryEnvVar: string;
  bundledResourceDir: string;
  version: string;
  spawnArgs: string[];
  nativeConfigDir: string;
  nativeConfigFileName: string;
  missingBinaryMessage: string;
  resolveEntrySegments(platform: string): string[];
  /**
   * 桌面端把 agent 的 JS bundle（tcode.cjs）打进 resources/glm，由 app 内置的 Electron Node runtime
   * （ELECTRON_RUN_AS_NODE）直接执行，避免再随包内置一份独立 Node 二进制。
   * 这里只放纯 JS 入口文件名，平台无关（与 resolveEntrySegments 的原生二进制路径平行）。
   */
  nodeBundleEntryFile: string;
  resolveNodeBundleSegments(): string[];
}

export function resolvePlatformBinaryName(binaryName: string, platform: string): string {
  return platform === "win32" ? `${binaryName}.exe` : binaryName;
}

export const TCODE_AGENT_RUNTIME: TCodeAgentRuntimeDescriptor = {
  binaryKind: "native-binary",
  binaryEnvVar: "GLM_BINARY_PATH",
  bundledResourceDir: "glm",
  version: "0.16.10",
  spawnArgs: ["app-server", "--stdio"],
  nativeConfigDir: ".tcode/cli",
  nativeConfigFileName: "config.json",
  missingBinaryMessage:
    "[TCode Agent] glm binary 未找到，请设置 TCODE_AGENT_WORKDIR、GLM_BINARY_PATH 或先准备 GLM 运行时资源",
  resolveEntrySegments: (platform) => [resolvePlatformBinaryName("tcode-agent", platform)],
  nodeBundleEntryFile: "tcode.cjs",
  resolveNodeBundleSegments() {
    return [this.nodeBundleEntryFile];
  },
};

export function getTCodeAgentRuntime(): TCodeAgentRuntimeDescriptor {
  return TCODE_AGENT_RUNTIME;
}
