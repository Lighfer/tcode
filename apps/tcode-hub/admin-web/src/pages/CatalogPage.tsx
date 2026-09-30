import { Ban, Upload } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { api } from "../api/endpoints.js";
import type { CatalogState } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Field, FilePicker, Notice, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";
import { formatBytes, formatDateTime } from "../lib/format.js";

function PublishCard({ onPublished }: { onPublished: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const { busy, run } = useAction();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const loadFile = async (picked: File | null) => {
    setFile(picked);
    if (picked) setText(await picked.text());
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await run(() => api.publishCatalog(text));
    if (!result) return;
    toast.success(
      t(result.outcome === "published" ? "catalog.publishedDone" : "catalog.unchanged", {
        revision: result.revision,
      }),
    );
    setText("");
    setFile(null);
    onPublished();
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2 className="card__title">{t("catalog.publishTitle")}</h2>
      <p className="card__desc">{t("catalog.publishDesc")}</p>
      <div className="card__body">
        <FilePicker
          file={file}
          accept=".json,application/json"
          disabled={busy}
          onChange={loadFile}
        />
        <Field label={t("catalog.placeholder")}>
          {(id) => (
            <textarea
              id={id}
              className="textarea"
              rows={12}
              spellCheck={false}
              placeholder={t("catalog.placeholder")}
              value={text}
              disabled={busy}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </Field>
        <div>
          <button type="submit" className="btn btn--primary" disabled={busy || text.trim() === ""}>
            <Upload size={14} />
            {t("catalog.publish")}
          </button>
        </div>
      </div>
    </form>
  );
}

function StateCard({ catalog, onUnpublish }: { catalog: CatalogState; onUnpublish: () => void }) {
  const { t, dateLocale } = useI18n();
  return (
    <section className="card">
      <div className="card__head">
        <h2 className="card__title">{t("catalog.stateTitle")}</h2>
        {catalog.kind === "published" ? (
          <Pill tone="success">{t("catalog.statePublished")}</Pill>
        ) : null}
        {catalog.kind === "invalid" ? <Pill tone="danger">{t("catalog.stateInvalid")}</Pill> : null}
        {catalog.kind === "missing" ? <Pill>{t("catalog.stateMissing")}</Pill> : null}
        {catalog.kind !== "missing" ? (
          <button type="button" className="btn btn--sm" onClick={onUnpublish}>
            <Ban size={14} />
            {t("catalog.unpublish")}
          </button>
        ) : null}
      </div>
      {catalog.kind === "published" ? (
        <dl className="kv">
          <dt>{t("catalog.revision")}</dt>
          <dd>{catalog.catalog.revision}</dd>
          <dt>{t("catalog.templates")}</dt>
          <dd>
            {catalog.catalog.templates.map((template) => template.name || template.id).join(", ") ||
              t("common.none")}
          </dd>
          <dt>{t("catalog.providers")}</dt>
          <dd>{catalog.catalog.providerIds.length}</dd>
          <dt>{t("catalog.modelRules")}</dt>
          <dd>{catalog.catalog.modelRuleCount}</dd>
          <dt>{t("common.size")}</dt>
          <dd>{formatBytes(catalog.catalog.sizeBytes)}</dd>
          <dt>{t("catalog.updatedAt")}</dt>
          <dd>{formatDateTime(catalog.catalog.updatedAt, dateLocale)}</dd>
        </dl>
      ) : null}
      {catalog.kind === "invalid" ? (
        <Notice tone="danger">
          {t("catalog.invalidReason")}: {catalog.reason}
        </Notice>
      ) : null}
    </section>
  );
}

export function CatalogPage() {
  const { t } = useI18n();
  const toast = useToast();
  const state = useAsync(api.catalog);
  const { run } = useAction();
  const { confirm, dialog } = useConfirm();

  const unpublish = () =>
    confirm({
      title: t("catalog.unpublishTitle"),
      message: t("catalog.unpublishMessage"),
      confirmLabel: t("catalog.unpublish"),
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.removeCatalog())) {
          toast.success(t("catalog.unpublished"));
          state.reload();
        }
      },
    });

  return (
    <PageFrame
      title={t("catalog.title")}
      subtitle={t("catalog.subtitle")}
      actions={<RefreshButton loading={state.loading} onClick={state.reload} />}
    >
      <AsyncView state={state}>
        {(catalog) => <StateCard catalog={catalog} onUnpublish={unpublish} />}
      </AsyncView>
      <PublishCard onPublished={state.reload} />
      {dialog}
    </PageFrame>
  );
}
