import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PLUGIN_MANIFEST_CANDIDATES, type PluginManifestRead } from "@tcode/shared/extension-host";

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

export async function readPluginManifest(rootPath: string): Promise<PluginManifestRead> {
  for (const segments of PLUGIN_MANIFEST_CANDIDATES) {
    const path = segments.join("/");
    let text: string;
    try {
      text = await readFile(join(rootPath, ...segments), "utf8");
    } catch (error) {
      if (isMissing(error)) continue;
      return { status: "unreadable", path, reason: describe(error) };
    }
    try {
      return { status: "ok", manifest: JSON.parse(text) as unknown };
    } catch (error) {
      return { status: "unreadable", path, reason: `invalid JSON: ${describe(error)}` };
    }
  }
  return { status: "missing" };
}
