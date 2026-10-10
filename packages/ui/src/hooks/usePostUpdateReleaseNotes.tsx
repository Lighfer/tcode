import { useEffect, useRef, useState } from "react";
import type { IPlatformService, PostUpdateReleaseNotesPayload } from "@tcode/shared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { Button } from "@/components/ui/button.js";
import { MessageResponse } from "@/components/ai-elements/message.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { getLocalizedUpdateReleaseNotes } from "@/updateReleaseNotes.js";

export function usePostUpdateReleaseNotes(platform: IPlatformService) {
  const { locale } = useTCodeIntl();
  const [payload, setPayload] = useState<PostUpdateReleaseNotesPayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  useEffect(
    () =>
      platform.onPostUpdateReleaseNotes((value) => {
        if (value.markdown.trim()) {
          setPayload(value);
          setFailed(false);
        }
      }),
    [platform],
  );
  const close = async () => {
    if (!payload || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFailed(false);
    try {
      // 用户读完后才确认；确认失败保留弹窗，避免静默丢失本次说明。
      await platform.acknowledgePostUpdateReleaseNotes(payload.version);
      setPayload(null);
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  const notes = getLocalizedUpdateReleaseNotes(payload ?? undefined, locale);
  return payload && notes ? (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void close();
      }}
    >
      <DialogContent
        className="max-h-[85vh] max-w-2xl overflow-hidden"
        data-testid="post-update-release-notes"
      >
        <DialogHeader>
          <DialogTitle>{locale === "zh-CN" ? "TCode 更新内容" : "What's new in TCode"}</DialogTitle>
          <DialogDescription>{payload.version}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] min-w-0 overflow-y-auto break-words text-ui-base">
          <MessageResponse>{notes.markdown}</MessageResponse>
        </div>
        {failed ? (
          <p role="alert" className="text-destructive">
            {locale === "zh-CN" ? "保存确认失败，请重试。" : "Unable to save. Please retry."}
          </p>
        ) : null}
        <Button disabled={saving} onClick={() => void close()}>
          {locale === "zh-CN" ? "我知道了" : "Got it"}
        </Button>
      </DialogContent>
    </Dialog>
  ) : null;
}
