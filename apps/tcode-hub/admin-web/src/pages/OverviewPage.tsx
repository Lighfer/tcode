import { api } from "../api/endpoints.js";
import type { CatalogState, HubOverview } from "../api/types.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { AsyncView, Notice, Pill } from "../components/ui.js";
import { useAsync } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";
import type { Translate } from "../i18n/translate.js";
import { formatBytes, formatDuration } from "../lib/format.js";
import type { RouteId } from "../routes.js";

function CatalogStatus({ catalog, t }: { catalog: CatalogState; t: Translate }) {
  if (catalog.kind === "published") {
    return (
      <Pill tone="success">
        {t("overview.release.catalogPublished", { revision: catalog.catalog.revision })}
      </Pill>
    );
  }
  if (catalog.kind === "invalid") {
    return <Pill tone="danger">{t("overview.release.catalogInvalid")}</Pill>;
  }
  return <Pill>{t("overview.release.catalogMissing")}</Pill>;
}

function StatCard({ label, value, onOpen }: { label: string; value: number; onOpen: () => void }) {
  return (
    <button type="button" className="stat" onClick={onOpen}>
      <span className="stat__label">{label}</span>
      <span className="stat__value">{value}</span>
    </button>
  );
}

function OverviewBody({
  overview,
  onNavigate,
}: {
  overview: HubOverview;
  onNavigate: (route: RouteId) => void;
}) {
  const { t } = useI18n();
  const { counts, runtime, database } = overview;
  const metadataMissing = overview.updateMetadataFiles.length === 0;

  return (
    <>
      <div className="grid grid--stats">
        <StatCard
          label={t("overview.stat.scenes")}
          value={counts.scenes}
          onOpen={() => onNavigate("scenes")}
        />
        <StatCard
          label={t("overview.stat.presets")}
          value={counts.providerPresets}
          onOpen={() => onNavigate("presets")}
        />
        <StatCard
          label={t("overview.stat.plugins")}
          value={counts.plugins}
          onOpen={() => onNavigate("plugins")}
        />
        <StatCard
          label={t("overview.stat.shares")}
          value={counts.shares}
          onOpen={() => onNavigate("shares")}
        />
        <StatCard
          label={t("overview.stat.configs")}
          value={counts.configOverrides}
          onOpen={() => onNavigate("config")}
        />
      </div>
      <div className="grid grid--2">
        <section className="card">
          <h2 className="card__title">{t("overview.runtime.title")}</h2>
          <dl className="kv">
            <dt>{t("overview.runtime.dataDir")}</dt>
            <dd className="mono">{overview.dataDir}</dd>
            <dt>{t("overview.runtime.staticDir")}</dt>
            <dd className="mono">{overview.staticDir}</dd>
            <dt>{t("overview.runtime.database")}</dt>
            <dd className="mono">{database.path}</dd>
            <dt>{t("overview.runtime.schema")}</dt>
            <dd>{database.schemaVersion}</dd>
            <dt>{t("overview.runtime.node")}</dt>
            <dd>{runtime.nodeVersion}</dd>
            <dt>{t("overview.runtime.uptime")}</dt>
            <dd>{formatDuration(runtime.uptimeSeconds)}</dd>
            <dt>{t("overview.runtime.publicUrl")}</dt>
            <dd className="mono">{overview.publicUrl ?? t("common.notSet")}</dd>
            <dt>{t("overview.runtime.uploadLimit")}</dt>
            <dd>{formatBytes(overview.maxUploadBytes)}</dd>
          </dl>
        </section>
        <section className="card">
          <h2 className="card__title">{t("overview.release.title")}</h2>
          <dl className="kv">
            <dt>{t("overview.release.catalog")}</dt>
            <dd>
              <CatalogStatus catalog={overview.catalog} t={t} />
            </dd>
            <dt>{t("overview.release.updateMetadata")}</dt>
            <dd className={metadataMissing ? undefined : "mono"}>
              {metadataMissing ? (
                <Pill tone="warning">{t("overview.release.updateMetadataMissing")}</Pill>
              ) : (
                overview.updateMetadataFiles.join(", ")
              )}
            </dd>
            <dt>{t("overview.release.landing")}</dt>
            <dd>
              {overview.landingPageDeployed ? (
                <Pill tone="success">{t("overview.release.landingYes")}</Pill>
              ) : (
                <Pill>{t("overview.release.landingNo")}</Pill>
              )}
            </dd>
          </dl>
          {overview.catalog.kind === "invalid" ? (
            <Notice tone="danger">{overview.catalog.reason}</Notice>
          ) : null}
        </section>
      </div>
    </>
  );
}

export function OverviewPage({ onNavigate }: { onNavigate: (route: RouteId) => void }) {
  const { t } = useI18n();
  const state = useAsync(api.overview);

  return (
    <PageFrame
      title={t("nav.overview")}
      subtitle={t("overview.subtitle")}
      actions={<RefreshButton loading={state.loading} onClick={state.reload} />}
    >
      <AsyncView state={state}>
        {(overview) => <OverviewBody overview={overview} onNavigate={onNavigate} />}
      </AsyncView>
    </PageFrame>
  );
}
