import { useEffect, useRef, useState } from "react";
import type { PluginUiModelContext } from "../domain/pluginUiModelContext.js";
import { buildPluginUiImageFileName } from "../domain/pluginUiImageBlocks.js";

export interface ContextImageAttachmentsPort {
  addAttachmentFiles(files: File[]): string[];
  removeAttachment(id: string): void;
}

/**
 * 撤附件的语义按调用方区分，插件上下文保持原有行为：
 * - removeStrategy "current"：撤销时用当下的 removeAttachment；
 * - removeStrategy "attached"：用附加那一刻的 removeAttachment（网页元素 chip 切会话时同步撤回截图）。
 */
export interface ContextImageAttachmentsOptions<T> {
  toFiles: (context: T) => File[];
  removeStrategy: "current" | "attached";
}

interface MaterializedContext<T> {
  context: T;
  ids: string[];
  remove: (id: string) => void;
}

/** 把上下文条目带的图片物化成 composer 图片附件，插件上下文与网页元素 chip 共用。 */
export function useContextImageAttachments<T extends { id: string }>(
  contexts: readonly T[],
  port: ContextImageAttachmentsPort,
  options: ContextImageAttachmentsOptions<T>,
): ReadonlySet<string> {
  const materialized = useRef(new Map<string, MaterializedContext<T>>());
  const [managedIds, setManagedIds] = useState<ReadonlySet<string>>(() => new Set());
  const portRef = useRef(port);
  portRef.current = port;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  useEffect(() => {
    const { toFiles, removeStrategy } = optionsRef.current;
    const release = (entry: MaterializedContext<T>) => {
      const remove =
        removeStrategy === "attached" ? entry.remove : portRef.current.removeAttachment;
      for (const id of entry.ids) {
        remove(id);
      }
    };
    const seen = new Set<string>();
    for (const context of contexts) {
      seen.add(context.id);
      const existing = materialized.current.get(context.id);
      if (existing?.context === context) continue;
      if (existing) {
        release(existing);
        materialized.current.delete(context.id);
      }
      const files = toFiles(context);
      if (files.length === 0) continue;
      materialized.current.set(context.id, {
        context,
        ids: portRef.current.addAttachmentFiles(files),
        remove: portRef.current.removeAttachment,
      });
    }
    for (const [id, existing] of materialized.current) {
      if (seen.has(id)) continue;
      release(existing);
      materialized.current.delete(id);
    }
    const ids = new Set([...materialized.current.values()].flatMap((entry) => entry.ids));
    setManagedIds((current) =>
      current.size === ids.size && [...ids].every((id) => current.has(id)) ? current : ids,
    );
  }, [contexts]);
  useEffect(() => {
    const entries = materialized.current;
    return () => {
      if (optionsRef.current.removeStrategy !== "attached") return;
      for (const entry of entries.values()) {
        for (const id of entry.ids) entry.remove(id);
      }
      entries.clear();
    };
  }, []);
  return managedIds;
}

function decodeBase64(dataBase64: string): ArrayBuffer {
  const binary = atob(dataBase64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return buffer;
}

function pluginUiContextImageFiles(context: PluginUiModelContext): File[] {
  return (context.images ?? []).map(
    (image, index) =>
      new File(
        [decodeBase64(image.dataBase64)],
        buildPluginUiImageFileName(context.pluginId, index, image.mimeType),
        { type: image.mimeType },
      ),
  );
}

const PLUGIN_UI_CONTEXT_IMAGE_OPTIONS: ContextImageAttachmentsOptions<PluginUiModelContext> = {
  toFiles: pluginUiContextImageFiles,
  removeStrategy: "current",
};

/** 插件上下文里的 image 块 -> 本条上下文名下的图片附件，随下一回合发送。 */
export function usePluginUiContextImages(
  contexts: readonly PluginUiModelContext[],
  port: ContextImageAttachmentsPort,
): void {
  useContextImageAttachments(contexts, port, PLUGIN_UI_CONTEXT_IMAGE_OPTIONS);
}
