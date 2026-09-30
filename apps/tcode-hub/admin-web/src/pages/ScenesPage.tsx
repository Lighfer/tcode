import { Download, Upload } from "lucide-react";
import { useRef } from "react";
import type { ChangeEvent } from "react";
import { api } from "../api/endpoints.js";
import type { SceneEntry } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";
import { downloadJson } from "../lib/download.js";
import { formatDateTime } from "../lib/format.js";
import { countScenes, parseJson } from "../lib/jsonText.js";

const EXPORT_FILE_NAME = "scenes.json";

export function ScenesPage() {
  const { t, dateLocale } = useI18n();
  const toast = useToast();
  const state = useAsync(api.scenes);
  const { run } = useAction();
  const { confirm, dialog } = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  const scenes: SceneEntry[] = state.data?.scenes ?? [];

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const parsed = parseJson(await file.text());
    if (!parsed.ok) return toast.error(t("scenes.parseError"));
    const incoming = countScenes(parsed.value);
    if (incoming === null) return toast.error(t("scenes.shapeError"));
    confirm({
      title: t("scenes.importTitle"),
      message: t("scenes.importMessage", { incoming, current: scenes.length }),
      confirmLabel: t("scenes.import"),
      danger: true,
      onConfirm: async () => {
        const result = await run(() => api.replaceScenes(parsed.value));
        if (result) {
          toast.success(t("scenes.imported", { count: result.count }));
          state.reload();
        }
      },
    });
  };

  const exportScenes = () =>
    downloadJson(
      EXPORT_FILE_NAME,
      scenes.map(({ namespace, scene, options }) => ({ namespace, scene, options })),
    );

  return (
    <PageFrame
      title={t("scenes.title")}
      subtitle={t("scenes.subtitle")}
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button
            type="button"
            className="btn"
            disabled={scenes.length === 0}
            onClick={exportScenes}
          >
            <Download size={14} />
            {t("scenes.export")}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={14} />
            {t("scenes.import")}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={importFile}
          />
        </>
      }
    >
      <AsyncView state={state}>
        {(data) => (
          <div className="panel panel--grow">
            <div className="panel__scroll">
              {data.scenes.length === 0 ? (
                <div className="empty">{t("scenes.empty")}</div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("scenes.namespace")}</th>
                      <th>{t("scenes.scene")}</th>
                      <th>{t("scenes.optionCount")}</th>
                      <th>{t("common.updatedAt")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.scenes.map((scene) => (
                      <tr key={`${scene.namespace}/${scene.scene}`}>
                        <td className="mono">{scene.namespace}</td>
                        <td className="mono">{scene.scene}</td>
                        <td>{Object.keys(scene.options).length}</td>
                        <td>{formatDateTime(scene.updated_at ?? Number.NaN, dateLocale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </AsyncView>
      {dialog}
    </PageFrame>
  );
}
