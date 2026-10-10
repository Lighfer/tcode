import { z } from "zod";
import {
  completeEnumOptionSpecDataSchema,
  completeLimitOptionSpecDataSchema,
  modelConfigDataSchema,
  modelInputFormatDataSchema,
} from "./model-config.js";

/** Hub 只发布逐模型差异，未指定叶子继续继承现有目录与协议规则。 */
export const hubModelSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    contextWindow: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    supportsImage: z.boolean().optional(),
    maxImages: modelInputFormatDataSchema.shape.maxImages,
    supportsVideo: z.boolean().optional(),
    supportsAudio: z.boolean().optional(),
    supportsPdf: z.boolean().optional(),
    supportsToolCall: z.boolean().optional(),
    supportsJsonSchemaOutput: z.boolean().optional(),
    supportsNativeWebSearch: z.boolean().optional(),
    supportsMidConversationSystem: z.boolean().optional(),
    reasoningLevel: completeEnumOptionSpecDataSchema.partial().optional(),
    maxOutputTokens: completeLimitOptionSpecDataSchema.partial().optional(),
  })
  .strict()
  .refine((value) => value.supportsImage !== false || value.maxImages == null, {
    message: "未启用图片输入时不能指定图片数量上限",
    path: ["maxImages"],
  });

export type HubModelSettings = z.infer<typeof hubModelSettingsSchema>;

/** 复用同一模型规则投影，不创建 Hub 独立的请求参数或会话设置。 */
export function projectHubModelSettings(settings: HubModelSettings) {
  const {
    enabled,
    contextWindow,
    supportsImage,
    maxImages,
    supportsVideo,
    supportsAudio,
    supportsPdf,
    supportsToolCall,
    supportsJsonSchemaOutput,
    supportsNativeWebSearch,
    supportsMidConversationSystem,
    reasoningLevel,
    maxOutputTokens,
  } = settings;
  const defined = (input: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
  const inputFormat = defined({
    supportsImage,
    maxImages,
    supportsVideo,
    supportsAudio,
    supportsPdf,
  });
  const properties = defined({
    contextWindow,
    ...(Object.keys(inputFormat).length ? { inputFormat } : {}),
    supportsToolCall,
    supportsJsonSchemaOutput,
    supportsNativeWebSearch,
    supportsMidConversationSystem,
  });
  const optionSpecs = defined({ reasoningLevel, maxOutputTokens });
  return modelConfigDataSchema.parse({
    ...defined({ enabled }),
    ...(Object.keys(properties).length ? { properties } : {}),
    ...(Object.keys(optionSpecs).length ? { optionSpecs } : {}),
  });
}

/** 0.0.8 严格解码器仅接受图片字段；其它差异必须在协商后才能发布。 */
export function projectHubImageSettings(settings: Record<string, HubModelSettings>) {
  return Object.fromEntries(
    Object.entries(settings).flatMap(([modelId, value]) =>
      value.supportsImage === undefined
        ? []
        : [
            [
              modelId,
              {
                supportsImage: value.supportsImage,
                ...(value.maxImages !== undefined ? { maxImages: value.maxImages } : {}),
              },
            ],
          ],
    ),
  );
}
