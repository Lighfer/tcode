import type { TerminalSyncInput } from "../src/store/terminals.js";

/** 生成格式合法且互不相同的终端：安装标识为小写 UUID，凭据为 43 位 URL 安全字符。 */
export function terminalFixture(
  index: number,
  overrides: Partial<TerminalSyncInput> = {},
): TerminalSyncInput {
  return {
    id: `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`,
    credential: `credential-${index}`.padEnd(43, "x"),
    platform: "win32",
    osVersion: "10.0.22631",
    architecture: "x64",
    appVersion: "0.0.18",
    ...overrides,
  };
}

/** 与终端已登记凭据格式相同、内容不同的凭据，用来触发「凭据不匹配」而非「格式不正确」。 */
export function otherCredential(index: number): string {
  return `intruder-${index}`.padEnd(43, "y");
}
