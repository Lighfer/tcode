import { mkdir } from "node:fs/promises";
import { join, normalize } from "node:path";
import { ExtensionError } from "@tcode/shared/extension-host";
import type { AppProjectRef } from "@tcode/session-control/contracts";
import type { IProjectService, VirtualProject } from "#src/project/contract.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";

export const PLUGIN_WORKSPACE_DIRNAME = "workspace";

export interface PluginProjectSource {
  name: string;
  dataPath?: string;
}

export interface PluginProjectsDeps {
  projects: Pick<IProjectService, "readProjects" | "saveProject">;
  plugin(pluginId: string): PluginProjectSource | null;
  sourceServerId(): string | undefined;
  logger: Pick<ServiceLogger, "info" | "debug" | "warn">;
}

export interface PluginProjects {
  ensure(pluginId: string): Promise<AppProjectRef>;
  projectIds(pluginId: string): Promise<ReadonlySet<string>>;
}

function pluginProjectCandidates(
  projects: readonly VirtualProject[],
  workspace: string,
): VirtualProject[] {
  return projects.filter(
    (project) =>
      !project.deleted && project.roots.some((root) => normalize(root.rootPath) === workspace),
  );
}

function findPluginProject(
  projects: readonly VirtualProject[],
  workspace: string,
): VirtualProject | undefined {
  const candidates = pluginProjectCandidates(projects, workspace);
  return (
    candidates.find((project) =>
      project.roots.some((root) => root.isPrimary && normalize(root.rootPath) === workspace),
    ) ?? candidates[0]
  );
}

export function createPluginProjects(deps: PluginProjectsDeps): PluginProjects {
  const inFlight = new Map<string, Promise<AppProjectRef>>();

  const resolve = async (pluginId: string): Promise<AppProjectRef> => {
    const plugin = deps.plugin(pluginId);
    if (!plugin?.dataPath)
      throw new ExtensionError("unavailable", "the plugin data path is unavailable");
    const workspace = normalize(join(plugin.dataPath, PLUGIN_WORKSPACE_DIRNAME));
    await mkdir(workspace, { recursive: true });
    const sourceServerId = deps.sourceServerId();
    const ref = (projectId: string): AppProjectRef => ({
      kind: "app",
      projectId,
      ...(sourceServerId ? { sourceServerId } : {}),
    });
    const existing = findPluginProject(await deps.projects.readProjects(), workspace);
    if (existing) {
      deps.logger.debug(
        undefined,
        `plugin project reused plugin=${pluginId} project=${existing.id}`,
      );
      return ref(existing.id);
    }
    const created = await deps.projects.saveProject({
      name: plugin.name,
      roots: [workspace],
      primaryRoot: workspace,
    });
    deps.logger.info(undefined, `plugin project created plugin=${pluginId} project=${created.id}`);
    return ref(created.id);
  };

  return {
    async projectIds(pluginId) {
      const plugin = deps.plugin(pluginId);
      if (!plugin?.dataPath) return new Set();
      const workspace = normalize(join(plugin.dataPath, PLUGIN_WORKSPACE_DIRNAME));
      return new Set(
        pluginProjectCandidates(await deps.projects.readProjects(), workspace).map(
          (project) => project.id,
        ),
      );
    },
    ensure(pluginId) {
      const current = inFlight.get(pluginId);
      if (current) return current;
      const next = resolve(pluginId).finally(() => {
        if (inFlight.get(pluginId) === next) inFlight.delete(pluginId);
      });
      inFlight.set(pluginId, next);
      return next;
    },
  };
}
