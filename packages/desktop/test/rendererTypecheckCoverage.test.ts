import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

test("根类型检查覆盖 Renderer 的远程服务接口装配", async () => {
  const root = resolve(import.meta.dirname, "../../..");
  const packageJson = JSON.parse(await readFile(resolve(root, "package.json"), "utf8")) as {
    scripts: { typecheck: string };
  };
  const buildCommand = packageJson.scripts.typecheck
    .split("&&")
    .map((command) => command.trim())
    .find((command) => command.startsWith("tsc -b "));
  assert.ok(buildCommand, "根 package.json scripts.typecheck 缺少 tsc -b 命令");

  const pending = buildCommand
    .slice("tsc -b ".length)
    .split(/\s+/u)
    .filter((token) => token.length > 0 && !token.startsWith("-"));
  const visited = new Set<string>();
  const checkedFiles = new Set<string>();
  const host: ts.ParseConfigFileHost = {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    },
  };

  while (pending.length > 0) {
    const entry = resolve(root, pending.pop()!);
    const configPath = entry.endsWith(".json") ? entry : resolve(entry, "tsconfig.json");
    if (visited.has(configPath)) continue;
    visited.add(configPath);
    // TypeScript 配置解析器只提供同步文件系统接口；与真实 tsc 共用配置继承和 include 规则。
    const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, host);
    assert.ok(config, `无法解析 TypeScript 配置: ${configPath}`);
    config.fileNames.forEach((file) => checkedFiles.add(resolve(file)));
    config.projectReferences?.forEach((reference) => pending.push(reference.path));
  }

  // 缺少 Renderer 工程时，服务接口已新增方法而远程占位未实现也会被根检查漏过。
  assert.ok(
    checkedFiles.has(
      resolve(root, "packages/desktop/src/renderer/src/remoteWorkspaceSessionServices.ts"),
    ),
    "根 typecheck 未覆盖 remoteWorkspaceSessionServices.ts",
  );
});
