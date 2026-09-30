import { Eraser, Trash2 } from "lucide-react";
import { api } from "../api/endpoints.js";
import type { ShareAccessMode } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";
import type { MessageKey } from "../i18n/zh.js";
import { formatDateTime } from "../lib/format.js";

const MODE_LABEL_KEYS: Readonly<Record<ShareAccessMode, MessageKey>> = {
  private: "shares.modePrivate",
  public_readonly: "shares.modeReadonly",
  public_importable: "shares.modeImportable",
};

export function SharesPage() {
  const { t, dateLocale } = useI18n();
  const toast = useToast();
  const state = useAsync(api.shares);
  const { busy, run } = useAction();
  const { confirm, dialog } = useConfirm();

  const purgeExpired = async () => {
    const result = await run(() => api.purgeShares());
    if (result) {
      toast.success(t("shares.gcDone", { count: result.purged }));
      state.reload();
    }
  };

  const revoke = (code: string, title: string) =>
    confirm({
      title: t("shares.revokeTitle"),
      message: t("shares.revokeMessage", { code, title }),
      confirmLabel: t("shares.revoke"),
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.revokeShare(code))) {
          toast.success(t("shares.revoked", { code }));
          state.reload();
        }
      },
    });

  return (
    <PageFrame
      title={t("shares.title")}
      subtitle={t("shares.subtitle")}
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button type="button" className="btn" disabled={busy} onClick={purgeExpired}>
            <Eraser size={14} />
            {t("shares.gc")}
          </button>
        </>
      }
    >
      <AsyncView state={state}>
        {({ shares }) => (
          <div className="panel panel--grow">
            <div className="panel__scroll">
              {shares.length === 0 ? (
                <div className="empty">{t("shares.empty")}</div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("shares.code")}</th>
                      <th>{t("shares.shareTitle")}</th>
                      <th>{t("shares.mode")}</th>
                      <th>{t("shares.attachments")}</th>
                      <th>{t("shares.createdAt")}</th>
                      <th>{t("shares.expiresAt")}</th>
                      <th>{t("shares.owner")}</th>
                      <th className="cell-actions">{t("common.actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shares.map((share) => (
                      <tr key={share.code}>
                        <td className="mono">{share.code}</td>
                        <td className="cell-path truncate" title={share.title}>
                          {share.title}
                        </td>
                        <td>
                          <Pill>{t(MODE_LABEL_KEYS[share.accessMode])}</Pill>
                        </td>
                        <td>{share.uploadedArtifacts}</td>
                        <td>{formatDateTime(share.createdAt, dateLocale)}</td>
                        <td>
                          {formatDateTime(share.expiresAt, dateLocale)}{" "}
                          {share.expiresAt < Date.now() ? (
                            <Pill tone="danger">{t("shares.expired")}</Pill>
                          ) : null}
                        </td>
                        <td className="mono">{share.ownerPrefix}</td>
                        <td className="cell-actions">
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm btn--icon"
                            aria-label={t("shares.revoke")}
                            title={t("shares.revoke")}
                            onClick={() => revoke(share.code, share.title)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="panel__foot muted">{t("shares.ownerNote")}</div>
          </div>
        )}
      </AsyncView>
      {dialog}
    </PageFrame>
  );
}
