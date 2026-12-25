import { useEffect, useState } from "react";
import { REPLY_LANGUAGE_MAX_LENGTH, TID_SETTINGS_REPLY_LANGUAGE_INPUT } from "@tcode/shared";
import { Input } from "@/components/ui/input.js";
import { toast } from "@/components/ui/toast.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { logger } from "@/logger.js";
import { SettingsRow } from "@/settings/SettingsPageParts.js";
import {
  commitReplyLanguageDraft,
  resolveReplyLanguageKeyDown,
} from "@/settings/replyLanguageSettingState.js";

/**
 * 设置页的回复语言输入行。值由本地桌面端主进程持有，这里只保留编辑草稿；
 * 失焦或 Enter 通过平台接口提交，失败或 Esc 恢复最近一次已保存值。
 */
export function ReplyLanguageSetting({ value = "" }: { value?: string }) {
  const { intl } = useTCodeIntl();
  const platform = usePlatform();
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const label = intl.formatMessage({ id: "settings.replyLanguage" });

  const commit = async () => {
    if (!platform.setReplyLanguage) {
      return;
    }
    const result = await commitReplyLanguageDraft({
      draft,
      savedValue: value,
      setReplyLanguage: (language) => platform.setReplyLanguage!(language),
    });
    setDraft(result.draft);
    if ("error" in result) {
      logger.warn("[settings] 保存回复语言失败", { error: String(result.error) });
      toast(intl.formatMessage({ id: "settings.replyLanguageSaveError" }));
    }
  };

  return (
    <SettingsRow
      searchId="settings.replyLanguage"
      label={label}
      description={intl.formatMessage({ id: "settings.replyLanguageDescription" })}
      controlLayout="wide"
      control={
        platform.setReplyLanguage ? (
          <Input
            size="lg"
            value={draft}
            maxLength={REPLY_LANGUAGE_MAX_LENGTH}
            spellCheck={false}
            placeholder={intl.formatMessage({ id: "settings.replyLanguagePlaceholder" })}
            aria-label={label}
            data-testid={TID_SETTINGS_REPLY_LANGUAGE_INPUT}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onBlur={() => void commit()}
            onKeyDown={(event) => {
              const action = resolveReplyLanguageKeyDown(event, value);
              if (!action) {
                return;
              }
              if (action.type === "blur") {
                event.currentTarget.blur();
              } else {
                event.preventDefault();
                setDraft(action.draft);
              }
            }}
            className="w-full"
          />
        ) : (
          <p className="text-ui-sm leading-5 text-foreground-subtle">
            {intl.formatMessage({ id: "settings.replyLanguageLocalOnly" })}
          </p>
        )
      }
    />
  );
}
