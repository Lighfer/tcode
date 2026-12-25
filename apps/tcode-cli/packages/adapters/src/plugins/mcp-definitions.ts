import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginDiagnostic } from "@tcode/contracts";
import {
  isNotFoundError,
  isRecord,
  resolveInside,
  rethrowPluginMaterialInterrupt,
} from "./helpers.js";
import type { LoadedPlugin } from "./types.js";

export async function loadPluginMcpServerDefinitions(input: {
  diagnostics: PluginDiagnostic[];
  loaded: LoadedPlugin;
}): Promise<Record<string, unknown>> {
  const fromFile = await loadMcpServersFromFile(join(input.loaded.rootPath, ".mcp.json"), input);
  const fromManifest = await loadMcpServersFromSpec(input.loaded.manifest.mcpServers, input);
  return { ...fromFile, ...fromManifest };
}

async function loadMcpServersFromSpec(
  spec: unknown,
  input: {
    diagnostics: PluginDiagnostic[];
    loaded: LoadedPlugin;
  },
): Promise<Record<string, unknown>> {
  if (spec === undefined) return {};
  if (typeof spec === "string") {
    const path = resolveInside(input.loaded.rootPath, spec);
    if (!path) {
      input.diagnostics.push({
        code: "plugin_component_path_invalid",
        message: `Plugin mcpServers path escapes plugin root: ${spec}`,
        path: input.loaded.manifestPath,
        pluginId: input.loaded.id,
        severity: "error",
      });
      return {};
    }
    return await loadMcpServersFromFile(path, input);
  }
  if (Array.isArray(spec)) {
    const servers: Record<string, unknown> = {};
    for (const item of spec) Object.assign(servers, await loadMcpServersFromSpec(item, input));
    return servers;
  }
  return normalizeMcpServersShape(spec, input);
}

async function loadMcpServersFromFile(
  path: string,
  input: {
    diagnostics: PluginDiagnostic[];
    loaded: LoadedPlugin;
  },
): Promise<Record<string, unknown>> {
  try {
    return normalizeMcpServersShape(
      input.loaded.materials
        ? await input.loaded.materials.json(path)
        : JSON.parse(await readFile(path, "utf8")),
      input,
    );
  } catch (error) {
    rethrowPluginMaterialInterrupt(error);
    if (isNotFoundError(error)) return {};
    input.diagnostics.push({
      code: "plugin_mcp_read_failed",
      message: error instanceof Error ? error.message : `Failed to read MCP config: ${path}`,
      path,
      pluginId: input.loaded.id,
      severity: "error",
    });
    return {};
  }
}

export function normalizeMcpServersShape(
  value: unknown,
  input: {
    diagnostics: PluginDiagnostic[];
    loaded: LoadedPlugin;
  },
): Record<string, unknown> {
  if (!isRecord(value)) {
    input.diagnostics.push({
      code: "plugin_mcp_invalid",
      message: "Plugin MCP config must be an object",
      path: input.loaded.manifestPath,
      pluginId: input.loaded.id,
      severity: "error",
    });
    return {};
  }
  const servers = isRecord(value.mcpServers) ? value.mcpServers : value;
  return Object.fromEntries(Object.entries(servers).filter(([, config]) => isRecord(config)));
}
