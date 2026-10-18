import { useMemo, useState } from "react";
import { api } from "../../api/endpoints.js";
import { DataState } from "../../components/DataState.js";
import { PageHeader } from "../../components/PageHeader.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { useAsync } from "../../hooks/useAsync.js";
import { LocalPluginsPanel } from "./LocalPluginsPanel.js";
import { MirrorPanel } from "./MirrorPanel.js";
import { PublishPluginDrawer } from "./PublishPluginDrawer.js";

const COMMON_CATEGORIES = ["文档", "开发工具", "浏览器", "效率工具"];

export function PluginsPage() {
  const state = useAsync(api.plugins);
  const overview = useAsync(api.overview);
  const mirror = useAsync(api.pluginMirror);
  const [publishing, setPublishing] = useState(false);

  // 顶部刷新代表页面全部事实，不能只更新本地包而留下过期的镜像缓存标记。
  const reload = () => {
    state.reload();
    overview.reload();
    mirror.reload();
  };

  const categories = useMemo(
    () => [
      ...new Set([
        ...COMMON_CATEGORIES,
        ...(state.data?.plugins.flatMap((plugin) => (plugin.category ? [plugin.category] : [])) ??
          []),
      ]),
    ],
    [state.data],
  );

  return (
    <>
      <PageHeader title="插件市场">
        <RefreshButton
          loading={state.loading || overview.loading || mirror.loading}
          onClick={reload}
        />
      </PageHeader>
      <DataState state={state}>
        {({ plugins }) => (
          <LocalPluginsPanel
            plugins={plugins}
            categories={categories}
            onUpload={() => setPublishing(true)}
            onChanged={state.reload}
          />
        )}
      </DataState>
      <MirrorPanel state={mirror} />
      {publishing ? (
        <PublishPluginDrawer
          maxUploadBytes={overview.data?.maxUploadBytes}
          categories={categories}
          onClose={() => setPublishing(false)}
          onPublished={() => {
            setPublishing(false);
            state.reload();
          }}
        />
      ) : null}
    </>
  );
}
