import { z } from "zod";
import type { CapabilityDisposable } from "#src/extension-host/capabilities.js";
import {
  resolvedScopeSchema,
  workspaceRefSchema,
  type ResolvedScope,
} from "#src/extension-host/slots.js";

// 扩展视图：页面是 MCP App 页面，后端是扩展进程里的 MCP server。
// 两种写法（宿主帮手 / 插件自己的 McpServer）都经进程内 transport 连一个 MCP Client，之后走同一条路径。

/** 页面资源 URI 固定为 `ui://<pluginId>/<viewId>`，清单不写。 */
export function extensionViewResourceUri(pluginId: string, viewId: string): string {
  return `ui://${pluginId}/${viewId}`;
}

/**
 * 页面经 MCP App 页面层（window.tcode）发起、宿主转给视图 MCP server 的请求方法。
 * 表外的方法一律拒绝：页面不能借视图通道调别的 MCP 方法。
 */
export const EXTENSION_VIEW_REQUEST_METHODS = [
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/templates/list",
  "resources/read",
  "resources/subscribe",
  "resources/unsubscribe",
] as const;
export type ExtensionViewRequestMethod = (typeof EXTENSION_VIEW_REQUEST_METHODS)[number];

const instanceIdSchema = z.string().min(1).max(128);
const paramsSchema = z.record(z.string(), z.unknown());

export const extensionViewInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("file"),
    path: z.string().min(1).max(4096),
    workspace: workspaceRefSchema,
  }),
]);
export type ExtensionViewInput = z.infer<typeof extensionViewInputSchema>;

export const openViewInputSchema = z.strictObject({
  instanceId: instanceIdSchema,
  viewId: z.string().min(1),
  scope: resolvedScopeSchema,
  input: extensionViewInputSchema.optional(),
});
export type OpenViewInput = z.infer<typeof openViewInputSchema>;

export const openViewResultSchema = z.strictObject({
  contents: z.array(paramsSchema),
});
export type OpenViewResult = z.infer<typeof openViewResultSchema>;

export const viewRequestInputSchema = z.strictObject({
  instanceId: instanceIdSchema,
  method: z.enum(EXTENSION_VIEW_REQUEST_METHODS),
  params: paramsSchema.optional(),
});
export type ViewRequestInput = z.infer<typeof viewRequestInputSchema>;

export const closeViewInputSchema = z.strictObject({ instanceId: instanceIdSchema });
export type CloseViewInput = z.infer<typeof closeViewInputSchema>;

export const viewNotificationSchema = z.strictObject({
  instanceId: instanceIdSchema,
  method: z.string().min(1),
  params: paramsSchema.optional(),
});
export type ViewNotification = z.infer<typeof viewNotificationSchema>;

export type JsonSchemaObject = { type: "object" } & Record<string, unknown>;

export interface ViewInstance {
  readonly id: string;
  readonly viewId: string;
  readonly scope: ResolvedScope;
  readonly sessionId?: string;
  readonly input?: ExtensionViewInput;
  notify(uri: string): void;
  onDidClose(listener: () => void): CapabilityDisposable;
}

export interface ViewCall {
  view: ViewInstance;
}

export interface ViewTool {
  description?: string;
  inputSchema?: JsonSchemaObject;
  run(input: unknown, call: ViewCall): unknown;
}

export interface ViewResource {
  mimeType?: string;
  read(call: ViewCall): string | Promise<string>;
}

export interface ViewDefinition {
  entry: string;
  onDidOpen?(view: ViewInstance): void | Promise<void>;
  tools?: Record<string, ViewTool>;
  resources?: Record<string, ViewResource>;
}

export interface McpServerLike {
  connect(transport: unknown): Promise<void>;
  close?(): Promise<void>;
}

export type ViewServerFactory = (view: ViewInstance) => McpServerLike | Promise<McpServerLike>;
