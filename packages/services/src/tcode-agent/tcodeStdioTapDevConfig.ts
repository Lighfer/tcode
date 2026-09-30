import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TCodeStdioTapDevState } from "@tcode/shared";
import { getAppConfigDir } from "#src/paths.js";
import { isEffectiveDevelopmentNodeEnv } from "#src/runtime-tools/nodeEnv.js";

interface TCodeStdioTapStateFile {
  enabled?: boolean;
}

function isTCodeStdioTapDevVisible(): boolean {
  return isEffectiveDevelopmentNodeEnv();
}

function getTCodeStdioTapDevDir(): string {
  return join(getAppConfigDir(), "dev");
}

export function getTCodeStdioTapDevLogDir(): string {
  return join(getTCodeStdioTapDevDir(), "stdio-traffic");
}

function getTCodeStdioTapDevStatePath(): string {
  return join(getTCodeStdioTapDevDir(), "tcode-stdio-tap.json");
}

function readStateFile(path: string): TCodeStdioTapStateFile {
  if (!existsSync(path)) {
    return {};
  }

  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as TCodeStdioTapStateFile) : {};
  } catch {
    return {};
  }
}

export function readTCodeStdioTapDevState(): TCodeStdioTapDevState {
  const visible = isTCodeStdioTapDevVisible();
  const statePath = getTCodeStdioTapDevStatePath();
  const fileState = readStateFile(statePath);
  return {
    enabled: visible && fileState.enabled === true,
    visible,
    logDir: getTCodeStdioTapDevLogDir(),
    statePath,
  };
}

export function setTCodeStdioTapDevEnabled(enabled: boolean): TCodeStdioTapDevState {
  const visible = isTCodeStdioTapDevVisible();
  const statePath = getTCodeStdioTapDevStatePath();
  mkdirSync(getTCodeStdioTapDevDir(), { recursive: true });
  writeFileSync(
    statePath,
    `${JSON.stringify(
      {
        // 开发态 stdio 抓包是高频原始协议帧，只能通过显式开关写旁路文件，避免误进生产日志。
        enabled: visible && enabled,
        updatedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
  );
  return readTCodeStdioTapDevState();
}
