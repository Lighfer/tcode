import { z } from "zod";
import {
  EXTENSION_API_VERSION,
  extensionGlobalId,
  extensionIconNameSchema,
  extensionLocalIdSchema,
  extensionViewScopeSchema,
  localizedTextSchema,
  resolveActivationEvents,
  validateExtensionManifest,
  type ExtensionManifest,
} from "#src/extension-host/manifest.js";
import {
  manifestIssueSchema,
  parseManifestSlots,
  type ManifestIssue,
  type ParsedSlotItem,
} from "#src/extension-host/manifestSlots.js";
import { SLOT_TARGET_KINDS, extensionSlotIdSchema } from "#src/extension-host/slots.js";
import {
  extensionActivationHoldSchema,
  extensionGrantSchema,
  extensionProtocolsSchema,
  normalizeGrants,
} from "#src/extension-host/grants.js";

/** plugin.json 候选位置，与 CLI 发现插件时保持同一优先级（.tcode-plugin 优先并兼容 .zcode-plugin 等）。 */
export const PLUGIN_MANIFEST_CANDIDATES = [
  [".tcode-plugin", "plugin.json"],
  [".zcode-plugin", "plugin.json"],
  [".claude-plugin", "plugin.json"],
  [".codex-plugin", "plugin.json"],
] as const;

const pluginIdSchema = z.string().min(1);

export const staticCommandSchema = z.strictObject({
  id: z.string().min(1),
  pluginId: pluginIdSchema,
  title: localizedTextSchema,
});
export type StaticCommand = z.infer<typeof staticCommandSchema>;

export const staticViewSchema = z.strictObject({
  id: z.string().min(1),
  pluginId: pluginIdSchema,
  title: localizedTextSchema,
  icon: extensionIconNameSchema.optional(),
  scope: extensionViewScopeSchema.optional(),
});
export type StaticView = z.infer<typeof staticViewSchema>;

export const staticExtensionSchema = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("ok"),
    main: z.string().optional(),
    activationEvents: z.array(z.string()),
    commands: z.array(staticCommandSchema),
    views: z.array(staticViewSchema),
    grants: z.array(extensionGrantSchema),
    protocols: extensionProtocolsSchema,
  }),
  z.strictObject({ state: z.literal("invalid"), path: z.string(), reason: z.string() }),
  z.strictObject({ state: z.literal("incompatible"), required: z.string(), reason: z.string() }),
]);
export type StaticExtension = z.infer<typeof staticExtensionSchema>;

export const staticSlotTargetSchema = z.strictObject({
  kind: z.enum(SLOT_TARGET_KINDS),
  id: z.string().min(1),
});
export type StaticSlotTarget = z.infer<typeof staticSlotTargetSchema>;

export const staticSlotItemSchema = z.strictObject({
  id: z.string().min(1),
  pluginId: pluginIdSchema,
  slot: extensionSlotIdSchema,
  order: z.number().int(),
  icon: extensionIconNameSchema.optional(),
  title: localizedTextSchema.optional(),
  target: staticSlotTargetSchema,
  fileExtensions: z.array(z.string().min(2)).optional(),
});
export type StaticSlotItem = z.infer<typeof staticSlotItemSchema>;

export const staticPluginSchema = z.strictObject({
  pluginId: pluginIdSchema,
  name: z.string().min(1),
  version: z.string().optional(),
  extension: staticExtensionSchema.nullable(),
  activation: extensionActivationHoldSchema.optional(),
  slotItems: z.array(staticSlotItemSchema),
  problems: z.array(manifestIssueSchema),
  ignored: z.array(manifestIssueSchema),
});
export type StaticPlugin = z.infer<typeof staticPluginSchema>;

export const extensionStaticTableSchema = z.strictObject({
  rev: z.number().int().nonnegative(),
  plugins: z.array(staticPluginSchema),
});
export type ExtensionStaticTable = z.infer<typeof extensionStaticTableSchema>;

export const extensionDeclarationSchema = z.strictObject({
  pluginId: pluginIdSchema,
  version: z.string().optional(),
  rootPath: z.string().min(1),
  dataPath: z.string().min(1).optional(),
  main: z.string().optional(),
  activationEvents: z.array(z.string()),
  commands: z.array(extensionLocalIdSchema),
  views: z.array(extensionLocalIdSchema),
  slotItems: z.array(extensionLocalIdSchema),
});
export type ExtensionDeclaration = z.infer<typeof extensionDeclarationSchema>;

export const extensionDeclarationsSchema = z.strictObject({
  plugins: z.array(extensionDeclarationSchema),
});
export type ExtensionDeclarations = z.infer<typeof extensionDeclarationsSchema>;

export type PluginManifestRead =
  | { status: "missing" }
  | { status: "unreadable"; path: string; reason: string }
  | { status: "ok"; manifest: unknown };

export interface PluginManifestSource {
  pluginId: string;
  name: string;
  version?: string;
  rootPath: string;
  dataPath?: string;
}

export interface ResolvedPluginManifest {
  entry: StaticPlugin;
  declaration: ExtensionDeclaration | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function checkExtensionTarget(
  parsed: ParsedSlotItem,
  extension: StaticExtension | null,
  manifest: ExtensionManifest | null,
): ManifestIssue | null {
  const { kind, id } = parsed.target;
  if (kind !== "view" && kind !== "command") return null;
  const path = `${parsed.path}.target.${kind}`;
  if (!extension) return { path, reason: `the plugin has no extension for this ${kind}` };
  if (extension.state !== "ok") return { path, reason: `the extension is ${extension.state}` };
  const declared =
    kind === "view"
      ? (manifest?.contributes?.views ?? []).some((view) => view.id === id)
      : (manifest?.contributes?.commands ?? []).some((command) => command.id === id);
  return declared ? null : { path, reason: `${kind} is not declared: ${id}` };
}

/** 校验一个插件的清单，生成它在静态表里的一项与（可选的）扩展声明。纯函数，不做 IO。 */
export function resolvePluginManifest(
  source: PluginManifestSource,
  read: PluginManifestRead,
  hostVersion: string = EXTENSION_API_VERSION,
): ResolvedPluginManifest {
  const { pluginId } = source;
  const entry: StaticPlugin = {
    pluginId,
    name: source.name,
    ...(source.version ? { version: source.version } : {}),
    extension: null,
    slotItems: [],
    problems: [],
    ignored: [],
  };
  if (read.status === "missing") return { entry, declaration: null };
  if (read.status === "unreadable") {
    entry.problems.push({ path: read.path, reason: read.reason });
    return { entry, declaration: null };
  }
  const raw = read.manifest;
  if (!isPlainObject(raw)) {
    entry.problems.push({ path: "plugin.json", reason: "plugin.json must be a JSON object" });
    return { entry, declaration: null };
  }

  let manifest: ExtensionManifest | null = null;
  if ("extension" in raw) {
    const validation = validateExtensionManifest(raw.extension, hostVersion);
    if (validation.status === "ok") {
      manifest = validation.manifest;
      entry.extension = {
        state: "ok",
        ...(manifest.main ? { main: manifest.main } : {}),
        activationEvents: [...resolveActivationEvents(manifest)],
        commands: (manifest.contributes?.commands ?? []).map((command) => ({
          id: extensionGlobalId(pluginId, command.id),
          pluginId,
          title: command.title,
        })),
        views: (manifest.contributes?.views ?? []).map((view) => ({
          id: extensionGlobalId(pluginId, view.id),
          pluginId,
          title: view.title,
          ...(view.icon ? { icon: view.icon } : {}),
          ...(view.scope ? { scope: view.scope } : {}),
        })),
        grants: normalizeGrants(manifest.grants ?? []),
        protocols: manifest.protocols ?? {},
      };
    } else if (validation.status === "invalid") {
      entry.extension = { state: "invalid", path: validation.path, reason: validation.reason };
    } else {
      entry.extension = {
        state: "incompatible",
        required: validation.required,
        reason: validation.reason,
      };
    }
  }

  const slots = parseManifestSlots(raw.slots);
  entry.problems.push(...slots.problems);
  entry.ignored.push(...slots.ignored);
  const usableItemIds: string[] = [];
  for (const parsed of slots.items) {
    const problem = checkExtensionTarget(parsed, entry.extension, manifest);
    if (problem) {
      entry.problems.push(problem);
      continue;
    }
    const { item, target } = parsed;
    usableItemIds.push(item.id);
    entry.slotItems.push({
      id: extensionGlobalId(pluginId, item.id),
      pluginId,
      slot: parsed.slot,
      order: item.order ?? 0,
      ...(item.icon ? { icon: item.icon } : {}),
      ...(item.title ? { title: item.title } : {}),
      ...(item.fileExtensions
        ? {
            fileExtensions: [
              ...new Set(item.fileExtensions.map((extension) => extension.toLowerCase())),
            ],
          }
        : {}),
      target: {
        kind: target.kind,
        id:
          target.kind === "view" || target.kind === "command"
            ? extensionGlobalId(pluginId, target.id)
            : target.id,
      },
    });
  }

  if (!manifest || entry.extension?.state !== "ok") return { entry, declaration: null };
  return {
    entry,
    declaration: {
      pluginId,
      ...(source.version ? { version: source.version } : {}),
      rootPath: source.rootPath,
      ...(source.dataPath ? { dataPath: source.dataPath } : {}),
      ...(manifest.main ? { main: manifest.main } : {}),
      activationEvents: entry.extension.activationEvents,
      commands: (manifest.contributes?.commands ?? []).map((command) => command.id),
      views: (manifest.contributes?.views ?? []).map((view) => view.id),
      slotItems: usableItemIds,
    },
  };
}

/** 按全局 id 找扩展视图（只在合法、兼容的 extension 里）。 */
export function findStaticView(
  table: ExtensionStaticTable | null,
  viewId: string,
): StaticView | undefined {
  for (const plugin of table?.plugins ?? []) {
    if (plugin.extension?.state !== "ok") continue;
    const view = plugin.extension.views.find((candidate) => candidate.id === viewId);
    if (view) return view;
  }
  return undefined;
}
