/** Lexical正文发布投影；组合期的编辑内容仍由编辑器拥有。 */
export interface TextContentPublicationState {
  lastPublishedText: string;
  pendingComposition: boolean;
}

/** 组合期保留最后发布值，提交后只向草稿owner发布变化的正文。 */
export function resolveTextContentPublication(params: {
  composing: boolean;
  nextText: string;
  state: TextContentPublicationState;
}): { publish: string | null; state: TextContentPublicationState } {
  if (params.composing)
    return { publish: null, state: { ...params.state, pendingComposition: true } };
  if (params.nextText === params.state.lastPublishedText) {
    return {
      publish: null,
      state: params.state.pendingComposition
        ? { ...params.state, pendingComposition: false }
        : params.state,
    };
  }
  return {
    publish: params.nextText,
    state: { lastPublishedText: params.nextText, pendingComposition: false },
  };
}
