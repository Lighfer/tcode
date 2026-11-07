import { getModelImageInputUnsupportedIssue } from "@tcode/shared/model-image-limit";

/** 选型视图中本规则读取的最小形状；`ModelSelectionView` 可直接赋值给它。 */
export interface ImageInputSelectionView {
  readonly providers: ReadonlyArray<{
    readonly providerId: string;
    readonly models: ReadonlyArray<{
      readonly modelId: string;
      readonly config: {
        readonly properties?: {
          readonly inputFormat?: { readonly supportsImage?: boolean | null } | null;
        };
      };
    }>;
  }>;
}

interface ModelRef {
  readonly providerId: string;
  readonly modelId: string;
}

/**
 * 按选型取出模型的输入格式声明；视图缺失、选型缺失或模型不在目录时返回 undefined。
 * 发送前的图片数量预检与输入区的“图片不会发送”提醒共用这一处查找，避免两处各查一遍。
 */
export function resolveModelInputFormat(
  view: ImageInputSelectionView | null | undefined,
  selection: ModelRef | null | undefined,
) {
  if (!view || !selection) return undefined;
  return (
    view.providers
      .find((provider) => provider.providerId === selection.providerId)
      ?.models.find((model) => model.modelId === selection.modelId)?.config.properties
      ?.inputFormat ?? undefined
  );
}

/**
 * 输入区草稿含图片、且当前生效模型明确不支持图片输入时，返回需要展示的提醒数据，否则返回 null。
 * 提醒是状态派生的：换成支持图片的模型或移除图片后自然消失，不需要额外的清除时机。
 */
export function resolveImageInputUnsupportedNotice(params: {
  view: ImageInputSelectionView | null | undefined;
  selection: ModelRef | null | undefined;
  imageCount: number;
}): { imageCount: number } | null {
  const issue = getModelImageInputUnsupportedIssue(
    resolveModelInputFormat(params.view, params.selection),
    params.imageCount,
  );
  return issue ? { imageCount: issue.imageCount } : null;
}
