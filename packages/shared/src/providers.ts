import { z } from "zod";

/**
 * TCode agent 提供方的单一真源。
 *
 * 类型 TCodeProvider、运行时 schema tcodeProviderSchema 都从这里派生,
 * 避免各处内联 z.enum([...]) 副本随新增/删除 provider 漂移。
 * 本模块只依赖 zod(叶子),可被 validation / tcode-protocol 等无环引用。
 */
const TCODE_PROVIDERS = ["glm"] as const;

export const tcodeProviderSchema = z.enum(TCODE_PROVIDERS);

export type TCodeProvider = (typeof TCODE_PROVIDERS)[number];
