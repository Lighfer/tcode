export type ReplyLanguageKeyDownAction =
  | { type: "blur" }
  | { type: "revert"; draft: string }
  | null;

export function resolveReplyLanguageKeyDown(
  event: {
    key: string;
    compositionActive?: boolean;
    isComposing?: boolean;
    nativeEvent?: { isComposing?: boolean };
  },
  savedValue: string,
): ReplyLanguageKeyDownAction {
  if (event.compositionActive || event.isComposing || event.nativeEvent?.isComposing) {
    return null;
  }
  if (event.key === "Enter") {
    return { type: "blur" };
  }
  if (event.key === "Escape") {
    return { type: "revert", draft: savedValue };
  }
  return null;
}

export async function commitReplyLanguageDraft(input: {
  draft: string;
  savedValue: string;
  setReplyLanguage: (language: string) => Promise<void>;
}): Promise<{ draft: string; error?: unknown }> {
  const next = input.draft.trim();
  if (next === input.savedValue) {
    return { draft: next };
  }
  try {
    await input.setReplyLanguage(next);
    return { draft: next };
  } catch (error) {
    return { draft: input.savedValue, error };
  }
}
