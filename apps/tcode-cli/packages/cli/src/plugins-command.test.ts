import assert from "node:assert/strict";
import test from "node:test";
import type { GlobalOptions, RunContext } from "@tcode/shared-types";
import { runPluginsCommand } from "./plugins-command.js";

type CapturedWriteStream = NodeJS.WriteStream & { output(): string };

function stream(): CapturedWriteStream {
  let output = "";
  return {
    output: () => output,
    write(chunk: string | Uint8Array): boolean {
      output += typeof chunk === "string" ? chunk : chunk.toString();
      return true;
    },
  } as CapturedWriteStream;
}

function context(argv: string[]): RunContext & {
  stdout: CapturedWriteStream;
  stderr: CapturedWriteStream;
} {
  return {
    argv,
    stdin: { isTTY: false } as NodeJS.ReadStream,
    stdout: stream(),
    stderr: stream(),
  };
}

const JSON_OUT: GlobalOptions = { force: false, json: true, noColor: false, verbose: false };

const loadedPlugin = (overrides: Record<string, unknown> = {}) =>
  ({
    commandRootCount: 1,
    dataPath: "/tmp/tcode/plugins/data/ios-dev@tcode-plugins-official",
    declaredMcpServerNames: [],
    enabled: true,
    hookDetails: [],
    id: "ios-dev@tcode-plugins-official",
    manifestPath: "/plugins/ios/.tcode-plugin/plugin.json",
    marketplace: "tcode-plugins-official",
    mcpServerNames: ["ios-simulator"],
    name: "ios-dev",
    rootPath: "/plugins/ios",
    skillCount: 1,
    skillRootCount: 1,
    source: "official",
    ...overrides,
  }) as never;

const asyncListOutcome = (plugins: unknown[], diagnostics: unknown[] = []) =>
  (async () => ({
    commandRoots: [],
    diagnostics,
    mcpServers: {},
    plugins,
    skillRoots: [],
  })) as never;

test("plugins list --available --json awaits async listPlugins and getPluginsOverview", async () => {
  const ctx = context([]);
  const code = await runPluginsCommand(
    ctx,
    JSON_OUT,
    {
      cwd: () => "/work",
      listPlugins: asyncListOutcome([loadedPlugin()]),
      getPluginsOverview: (async () => ({
        availablePlugins: [
          {
            description: "Design workflow",
            id: "design@tcode-plugins-official",
            installed: false,
            marketplace: "tcode-plugins-official",
            name: "design",
            version: "0.7.2",
          },
        ],
        diagnostics: [],
        marketplaces: [],
      })) as never,
    },
    ["list"],
    { available: true },
  );
  assert.equal(code, 0);
  const parsed = JSON.parse(ctx.stdout.output()) as {
    installed: Array<{ id: string }>;
    available: Array<{ id: string }>;
  };
  assert.equal(parsed.installed[0]?.id, "ios-dev@tcode-plugins-official");
  assert.equal(parsed.available[0]?.id, "design@tcode-plugins-official");
});

test("plugins disable --all awaits async listPlugins before and after disabling", async () => {
  let calls = 0;
  const ctx = context([]);
  const code = await runPluginsCommand(
    ctx,
    JSON_OUT,
    {
      cwd: () => "/work",
      listPlugins: (async () => {
        calls += 1;
        return {
          commandRoots: [],
          diagnostics: [],
          mcpServers: {},
          plugins: [loadedPlugin({ enabled: calls === 1 })],
          skillRoots: [],
        };
      }) as never,
      setPluginEnabled: (async ({ enabled, plugin }: { enabled: boolean; plugin: string }) => ({
        enabled,
        path: "/user/config.json",
        plugin: loadedPlugin({ enabled, id: plugin }),
      })) as never,
    },
    ["disable"],
    { all: true },
  );
  assert.equal(code, 0);
  assert.equal(calls, 2);
});

test("plugins marketplace list --json awaits async getPluginsOverview", async () => {
  const ctx = context([]);
  const code = await runPluginsCommand(
    ctx,
    JSON_OUT,
    {
      cwd: () => "/work",
      getPluginsOverview: (async () => ({
        availablePlugins: [],
        diagnostics: [],
        marketplaces: [
          {
            id: "tcode-plugins-official",
            name: "tcode-plugins-official",
            pluginCount: 15,
            source: { source: "bundled" },
          },
        ],
      })) as never,
    },
    ["marketplace", "list"],
  );
  assert.equal(code, 0);
  const parsed = JSON.parse(ctx.stdout.output()) as Array<{ id: string }>;
  assert.equal(parsed[0]?.id, "tcode-plugins-official");
});
