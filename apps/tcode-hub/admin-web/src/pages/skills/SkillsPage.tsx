import { UploadOutlined } from "../../components/icons.js";
import { Button } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import { DataState } from "../../components/DataState.js";
import { PageHeader } from "../../components/PageHeader.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { useAsync } from "../../hooks/useAsync.js";
import { useAutoRefresh } from "../../hooks/useAutoRefresh.js";
import { DraftsPanel } from "./DraftsPanel.js";
import { PublishedPanel } from "./PublishedPanel.js";
import { SourcesPanel } from "./SourcesPanel.js";
import { UploadSkillDrawer } from "./UploadSkillDrawer.js";

/** 有技能正在准备时的进度轮询间隔。 */
const PREPARING_POLL_MS = 2000;

export function SkillsPage() {
  const state = useAsync(api.skills);
  const overview = useAsync(api.overview);
  const [uploading, setUploading] = useState(false);

  const preparing = state.data?.jobs.some((job) => job.status === "preparing") ?? false;
  useAutoRefresh(state.reload, preparing ? PREPARING_POLL_MS : undefined, state.loading);

  return (
    <>
      <PageHeader title="技能市场">
        <RefreshButton loading={state.loading} onClick={state.reload} />
        <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploading(true)}>
          上传技能离线包
        </Button>
      </PageHeader>
      <DataState state={state}>
        {(data) => (
          <>
            <SourcesPanel sources={data.sources} jobs={data.jobs} onChanged={state.reload} />
            <DraftsPanel drafts={data.drafts} onChanged={state.reload} />
            <PublishedPanel skills={data.skills} onChanged={state.reload} />
          </>
        )}
      </DataState>
      {uploading ? (
        <UploadSkillDrawer
          maxUploadBytes={overview.data?.maxUploadBytes}
          onClose={() => setUploading(false)}
          onUploaded={() => {
            setUploading(false);
            state.reload();
          }}
        />
      ) : null}
    </>
  );
}
