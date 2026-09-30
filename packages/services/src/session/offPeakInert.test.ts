import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import test from "node:test";

const WORKSPACE_ROOT = join(import.meta.dirname, "../../../..");
const PACKAGE_ROOTS = [
  join(WORKSPACE_ROOT, "packages"),
  join(WORKSPACE_ROOT, "apps/tcode-cli/packages"),
];
const SOURCE_FILE = /\.tsx?$/u;
const TEST_FILE = /\.test\.tsx?$/u;

interface OffPeakWiringRule {
  description: string;
  pattern: RegExp;
  /** 允许出现该写法的文件，即定义点本身。 */
  allowedFiles: readonly string[];
}

/**
 * 闲时任务在内网部署中不提供服务端，装配层从未构造或注册它。
 * 一旦有人接线，会带着账号凭据请求 `/api/v1/off-peak`，因此把"未接线"固化为可执行的约束。
 */
const OFF_PEAK_WIRING_RULES: readonly OffPeakWiringRule[] = [
  {
    description: "构造 OffPeakTaskService",
    pattern: /new\s+OffPeakTaskService\s*\(/u,
    allowedFiles: [],
  },
  {
    description: "创建闲时任务服务端 client",
    pattern: /createOffPeakServerClient\s*\(/u,
    allowedFiles: ["offPeakServerClient.ts"],
  },
  {
    description: "注册 IOffPeakTaskService",
    pattern: /\.register\(\s*IOffPeakTaskService\b/u,
    allowedFiles: [],
  },
  {
    description: "向 Agent 服务提供闲时任务解析器",
    pattern: /resolveOffPeak(?:ClientConfig|TaskService)\b/u,
    allowedFiles: ["tcodeAgentService.ts"],
  },
];

function* listSourceFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* listSourceFiles(path);
    } else if (SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)) {
      yield path;
    }
  }
}

function* listProductionSourceFiles(): Generator<string> {
  for (const packagesRoot of PACKAGE_ROOTS) {
    for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
      const sourceDirectory = join(packagesRoot, entry.name, "src");
      if (entry.isDirectory() && existsSync(sourceDirectory))
        yield* listSourceFiles(sourceDirectory);
    }
  }
}

test("闲时任务服务保持未接线：无构造、无注册、无解析器提供方", () => {
  const violations: string[] = [];
  for (const file of listProductionSourceFiles()) {
    const content = readFileSync(file, "utf8");
    for (const rule of OFF_PEAK_WIRING_RULES) {
      if (rule.pattern.test(content) && !rule.allowedFiles.includes(basename(file))) {
        violations.push(`${rule.description}: ${relative(WORKSPACE_ROOT, file)}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});
