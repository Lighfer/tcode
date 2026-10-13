import { z } from "zod";

export const outputStyleSnapshotSchema = z
  .object({
    styleId: z.string().min(1).max(160),
    name: z.string().min(1).max(160),
    prompt: z
      .string()
      .trim()
      .min(1)
      .max(128 * 1024),
  })
  .strict();

export interface OutputStyle {
  id: string;
  name: string;
  description: string;
  content: string;
  isBuiltIn: boolean;
  enabled: boolean;
  filePath?: string; // 文件路径，用于编辑模式下打开文件
}

export interface OutputStyleConfig {
  name: string;
  description: string;
  content: string;
  enabled?: boolean;
}

/** 提交时捕获的内容；后续改设置不改写已接受的消息。 */
export interface OutputStyleSnapshot {
  styleId: string;
  name: string;
  prompt: string;
}

export type OutputStyleGenerationStatus = "idle" | "generating" | "completed" | "error";
