import { PlusOutlined } from "../../components/icons.js";
import { App, Button, Input, Spin, Table } from "antd";
import { lazy, Suspense, useEffect, useState } from "react";
import { api } from "../../api/endpoints.js";
import type { ProviderPresetEntry } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { DataState, EmptyState } from "../../components/DataState.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { Toolbar } from "../../components/Toolbar.js";
import { useAction } from "../../hooks/useAction.js";
import { useAsync } from "../../hooks/useAsync.js";
import { loadBuiltinRules } from "../../lib/modelRules/builtinRelease.js";
import type { PresetDraft } from "./PresetDrawer.js";
import { presetColumns } from "./presetColumns.js";

// 编辑器体积较大，只在打开抽屉时才加载。
const PresetDrawer = lazy(() =>
  import("./PresetDrawer.js").then((module) => ({ default: module.PresetDrawer })),
);

const SYNC_NOTE =
  "在线客户端 30 秒内收到变更；Hub 下发的配置在客户端只读，客户端可同时保留个人模型。列表中的第一个配置是客户端的默认配置。";

function matches(preset: ProviderPresetEntry, keyword: string): boolean {
  return [preset.name, preset.baseUrl, ...preset.modelIds].some((value) =>
    value.toLowerCase().includes(keyword),
  );
}

export function PresetsPage() {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const state = useAsync(api.providerPresets);
  const { busy: opening, run } = useAction();
  const [draft, setDraft] = useState<PresetDraft | null>(null);
  const [search, setSearch] = useState("");

  // 内置模型规则体积较大，进入页面后在后台预取；预取失败不打扰，打开抽屉时会重新加载并提示原因。
  useEffect(() => {
    loadBuiltinRules().catch(() => undefined);
  }, []);

  const openDrawer = (preset: ProviderPresetEntry | null) =>
    void run(async () => setDraft({ preset, rules: await loadBuiltinRules() }));

  const remove = (preset: ProviderPresetEntry) =>
    confirm({
      title: "删除模型配置",
      content: `删除“${preset.name}”后，在线客户端将在 30 秒内移除对应的 Hub 模型；客户端个人配置不受影响。`,
      okText: "删除配置",
      danger: true,
      onConfirm: async () => {
        await api.deleteProviderPreset(preset.id);
        message.success("模型配置已删除");
        state.reload();
      },
    });

  return (
    <>
      <PageHeader title="模型配置" hint={SYNC_NOTE} />
      <DataState state={state}>
        {({ presets }) => {
          const keyword = search.trim().toLowerCase();
          const visible = keyword ? presets.filter((preset) => matches(preset, keyword)) : presets;
          return (
            <>
              <Toolbar
                actions={
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    loading={opening}
                    onClick={() => openDrawer(null)}
                  >
                    添加模型配置
                  </Button>
                }
              >
                <Input.Search
                  className="toolbar__search"
                  allowClear
                  placeholder="搜索名称、地址或模型"
                  aria-label="搜索模型配置"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <RefreshButton loading={state.loading} onClick={state.reload} />
              </Toolbar>
              <Panel
                flush
                title={
                  keyword
                    ? `匹配 ${visible.length} / ${presets.length} 项`
                    : `共 ${presets.length} 项`
                }
              >
                <Table<ProviderPresetEntry>
                  rowKey="id"
                  size="small"
                  columns={presetColumns({
                    defaultId: presets[0]?.id,
                    onEdit: openDrawer,
                    onRemove: remove,
                  })}
                  dataSource={visible}
                  tableLayout="fixed"
                  scroll={{ x: 1092 }}
                  pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
                  locale={{
                    emptyText: presets.length ? (
                      <EmptyState
                        title="没有匹配的模型配置"
                        action={<Button onClick={() => setSearch("")}>清除搜索</Button>}
                      />
                    ) : (
                      <EmptyState
                        title="还没有模型配置。添加后，所有客户端都可以使用其中的模型。"
                        action={
                          <Button type="primary" loading={opening} onClick={() => openDrawer(null)}>
                            添加模型配置
                          </Button>
                        }
                      />
                    ),
                  }}
                />
              </Panel>
              {draft ? (
                <Suspense fallback={<Spin fullscreen delay={200} />}>
                  <PresetDrawer
                    draft={draft}
                    presets={presets}
                    onClose={() => setDraft(null)}
                    onSaved={() => {
                      setDraft(null);
                      state.reload();
                    }}
                  />
                </Suspense>
              ) : null}
            </>
          );
        }}
      </DataState>
    </>
  );
}
