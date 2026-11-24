import { z } from "zod";
import { extensionGrantSchema, extensionProtocolsSchema } from "#src/extension-host/grants.js";

// 插件清单 `extension` 键（插槽条目在清单顶层 `slots`，见 manifestSlots.ts）。

/** 扩展 API 的版本，不是 App 版本。清单兼容字段 `engines.zcode` 按它判断兼容。 */
export const EXTENSION_API_VERSION = "1.4.0";

/** 清单里各种 id：小写字母、数字、`.`、`_`、`-`。全局 id 是 `<pluginId>/<id>`。 */
export const extensionLocalIdSchema = z
  .string()
  .regex(/^[a-z0-9._-]{1,64}$/, "id must use lowercase letters, digits, '.', '_' or '-'");

export const localizedTextSchema = z.union([
  z.string().min(1).max(80),
  z
    .record(z.string().min(2).max(16), z.string().min(1).max(80))
    .refine((value) => Object.keys(value).length > 0, "title map must not be empty"),
]);
export type LocalizedText = z.infer<typeof localizedTextSchema>;

/** Lucide 图标名（kebab-case）。壳层只渲染白名单里的图标，其余显示通用插件图标。 */
export const extensionIconNameSchema = z.string().regex(/^[a-z0-9-]{1,48}$/, "invalid icon name");

const relativeMainSchema = z
  .string()
  .min(1)
  .refine(
    (value) =>
      !/^([a-zA-Z]:|[\\/])/.test(value) && !value.split(/[\\/]+/).some((part) => part === ".."),
    "main must be a path inside the plugin root",
  );

const activationEventSchema = z
  .string()
  .regex(
    /^(onAvailable|onCommand:[a-z0-9._-]{1,64}|onView:[a-z0-9._-]{1,64})$/,
    "unknown activation event",
  );

const commandSchema = z.strictObject({ id: extensionLocalIdSchema, title: localizedTextSchema });
/** 视图的作用域声明：只有 "app"；不写时跟随侧栏目标（会话或工作区）。 */
export const extensionViewScopeSchema = z.literal("app");
export type ExtensionViewScope = z.infer<typeof extensionViewScopeSchema>;

const viewSchema = z.strictObject({
  id: extensionLocalIdSchema,
  title: localizedTextSchema,
  icon: extensionIconNameSchema.optional(),
  scope: extensionViewScopeSchema.optional(),
});

const ENGINE_RANGE_PATTERN = /^(\^)?(\d+)\.(\d+)\.(\d+)$/;

// 保持 upstream 清单兼容键 engines.zcode，避免既有扩展包解析失败。
const extensionEnginesSchema = z.strictObject({
  zcode: z.string().regex(ENGINE_RANGE_PATTERN, "engines.zcode must be ^x.y.z or x.y.z"),
});

/** 第一步：只读 engines.zcode，其余字段原样放过。 */
const extensionEnginesProbeSchema = z.object({
  engines: z.object({
    zcode: z.string().regex(ENGINE_RANGE_PATTERN, "engines.zcode must be ^x.y.z or x.y.z"),
  }),
});

/** 第二步：版本兼容后按严格对象校验整个 extension。 */
export const extensionManifestSchema = z
  .strictObject({
    engines: extensionEnginesSchema,
    main: relativeMainSchema.optional(),
    activationEvents: z.array(activationEventSchema).optional(),
    grants: z.array(extensionGrantSchema).optional(),
    protocols: extensionProtocolsSchema.optional(),
    contributes: z
      .strictObject({
        commands: z.array(commandSchema).optional(),
        views: z.array(viewSchema).optional(),
      })
      .optional(),
  })
  .superRefine((manifest, ctx) => {
    const commands = new Set<string>();
    manifest.contributes?.commands?.forEach((command, index) => {
      if (commands.has(command.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["contributes", "commands", index, "id"],
          message: `duplicate command id: ${command.id}`,
        });
      }
      commands.add(command.id);
    });
    const views = new Set<string>();
    manifest.contributes?.views?.forEach((view, index) => {
      if (views.has(view.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["contributes", "views", index, "id"],
          message: `duplicate view id: ${view.id}`,
        });
      }
      views.add(view.id);
    });
    manifest.activationEvents?.forEach((event, index) => {
      const [kind, id] = event.split(":");
      const declared = kind === "onCommand" ? commands : kind === "onView" ? views : null;
      if (declared && id && !declared.has(id)) {
        ctx.addIssue({
          code: "custom",
          path: ["activationEvents", index],
          message: `activation event refers to an undeclared id: ${event}`,
        });
      }
    });
  });
export type ExtensionManifest = z.infer<typeof extensionManifestSchema>;

export type ExtensionManifestValidation =
  | { status: "ok"; manifest: ExtensionManifest }
  | { status: "invalid"; path: string; reason: string }
  | { status: "incompatible"; required: string; reason: string };

export function formatManifestPath(root: string, path: readonly PropertyKey[]): string {
  let out = root;
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`;
    else if (typeof part === "string" && /^[A-Za-z_$][\w$]*$/.test(part)) out += `.${part}`;
    else out += `[${JSON.stringify(String(part))}]`;
  }
  return out;
}

export function formatExtensionManifestPath(path: readonly PropertyKey[]): string {
  return formatManifestPath("extension", path);
}

/** 取第一条校验问题，格式化为 `{ path, reason }`。root 是清单顶层键。 */
export function firstManifestIssue(
  error: z.ZodError,
  root: string,
): { path: string; reason: string } {
  const issue = error.issues.find((item) => item.code === "unrecognized_keys") ?? error.issues[0];
  if (!issue) return { path: root, reason: "invalid manifest" };
  if (issue.code === "unrecognized_keys" && issue.keys[0]) {
    return {
      path: formatManifestPath(root, [...issue.path, issue.keys[0]]),
      reason: `unknown field: ${issue.keys[0]}`,
    };
  }
  return { path: formatManifestPath(root, issue.path), reason: issue.message };
}

function parseVersion(value: string): [number, number, number] | null {
  const match = ENGINE_RANGE_PATTERN.exec(value);
  if (!match) return null;
  return [Number(match[2]), Number(match[3]), Number(match[4])];
}

function compareVersions(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** 只支持 `^x.y.z` 与精确版本；主版本必须与宿主一致。 */
export function isExtensionEngineCompatible(
  range: string,
  hostVersion: string = EXTENSION_API_VERSION,
): boolean {
  const required = parseVersion(range);
  const host = parseVersion(hostVersion);
  if (!required || !host) return false;
  if (!range.startsWith("^")) return compareVersions(required, host) === 0;
  if (required[0] !== host[0]) return false;
  if (required[0] === 0 && required[1] !== host[1]) return false;
  return compareVersions(host, required) >= 0;
}

/**
 * 两步校验：先只读 engines.zcode，版本兼容后再按严格对象校验整个 extension。
 */
export function validateExtensionManifest(
  raw: unknown,
  hostVersion: string = EXTENSION_API_VERSION,
): ExtensionManifestValidation {
  const engines = extensionEnginesProbeSchema.safeParse(raw);
  if (!engines.success) {
    return { status: "invalid", ...firstManifestIssue(engines.error, "extension") };
  }
  const required = engines.data.engines.zcode;
  if (!isExtensionEngineCompatible(required, hostVersion)) {
    return {
      status: "incompatible",
      required,
      reason: `requires extension API ${required}, host provides ${hostVersion}`,
    };
  }
  const manifest = extensionManifestSchema.safeParse(raw);
  if (!manifest.success) {
    return { status: "invalid", ...firstManifestIssue(manifest.error, "extension") };
  }
  return { status: "ok", manifest: manifest.data };
}

/** 激活事件：显式声明 ∪ 每个命令的 onCommand ∪ 每个视图的 onView。 */
export function resolveActivationEvents(manifest: ExtensionManifest): Set<string> {
  const events = new Set(manifest.activationEvents ?? []);
  for (const command of manifest.contributes?.commands ?? []) events.add(`onCommand:${command.id}`);
  for (const view of manifest.contributes?.views ?? []) events.add(`onView:${view.id}`);
  return events;
}

export function extensionGlobalId(pluginId: string, localId: string): string {
  return `${pluginId}/${localId}`;
}
