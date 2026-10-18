import { DownloadOutlined } from "../../components/icons.js";
import { App, Button, Table } from "antd";
import type { TableColumnsType } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import type { SceneEntry } from "../../api/types.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { DataState } from "../../components/DataState.js";
import { ImportButton } from "../../components/ImportButton.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { useAsync } from "../../hooks/useAsync.js";
import { downloadJson } from "../../lib/download.js";
import { formatDateTime } from "../../lib/format.js";
import { countScenes, parseJson } from "../../lib/jsonText.js";
import { createSceneDraft } from "../../lib/visualDrafts.js";
import { ScenePanel, type SceneKind } from "./ScenePanel.js";
import { SceneDrawer, type SceneDraft } from "./SceneDrawer.js";

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const KINDS: readonly { kind: SceneKind; title: string; description: string }[] = [
  {
    kind: "draft-suggestion",
    title: "首页提示词",
    description: "在客户端首页提供可点击的提示词卡片，帮助用户开始工作。",
  },
  {
    kind: "scheduled-task",
    title: "定时任务",
    description: "预填创建任务的提示词与时间，实际任务由用户确认后创建。",
  },
];

const isSupported = (scene: SceneEntry) => KINDS.some(({ kind }) => kind === scene.scene);

export function ScenesPage() {
  const { message, notification } = App.useApp();
  const confirm = useConfirm();
  const state = useAsync(api.scenes);
  const [draft, setDraft] = useState<SceneDraft | null>(null);
  const scenes = state.data?.scenes ?? [];

  const exportScenes = () =>
    downloadJson(
      "场景模板.json",
      scenes.map(({ namespace, scene, options }) => ({ namespace, scene, options })),
    );

  const rejectImport = (description: string) =>
    notification.error({ title: "无法导入", description, duration: 0 });

  const importScenes = async (file: File) => {
    if (file.size > MAX_IMPORT_BYTES) {
      rejectImport("模板文件不能超过 2 MiB。");
      return;
    }
    const parsed = parseJson(await file.text());
    if (!parsed.ok) {
      rejectImport("无法读取模板文件，请选择有效的 JSON 文件。");
      return;
    }
    const count = countScenes(parsed.value);
    if (count === null) {
      rejectImport("文件不是可导入的场景模板。");
      return;
    }
    confirm({
      title: "导入场景模板",
      content: `将使用文件中的 ${count} 个模板集替换当前 ${scenes.length} 个模板集。`,
      okText: "确认导入",
      danger: true,
      onConfirm: async () => {
        await api.replaceScenes(parsed.value);
        message.success("场景模板已导入");
        state.reload();
      },
    });
  };

  const remove = (scene: SceneEntry) =>
    confirm({
      title: "删除场景模板",
      content: "客户端将不再展示此模板集中的提示词，已经创建的会话与任务不受影响。",
      okText: "删除模板",
      danger: true,
      onConfirm: async () => {
        await api.removeScene(scene);
        message.success("场景模板已删除");
        state.reload();
      },
    });

  const legacyColumns: TableColumnsType<SceneEntry> = [
    {
      title: "场景",
      key: "scene",
      render: (_, scene) => (
        <span className="mono wrap-anywhere">{`${scene.namespace} / ${scene.scene}`}</span>
      ),
    },
    {
      title: "最近更新",
      dataIndex: "updated_at",
      width: 180,
      render: (updatedAt: number | undefined) =>
        updatedAt === undefined ? (
          "尚无记录"
        ) : (
          <span className="numeric">{formatDateTime(updatedAt)}</span>
        ),
    },
    {
      title: "操作",
      key: "actions",
      width: 90,
      render: (_, scene) => (
        <Button
          type="link"
          size="small"
          danger
          aria-label={`删除 ${scene.scene}`}
          onClick={() => remove(scene)}
        >
          删除
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="场景模板">
        <RefreshButton loading={state.loading} onClick={state.reload} />
        <Button icon={<DownloadOutlined />} disabled={scenes.length === 0} onClick={exportScenes}>
          导出模板
        </Button>
        <ImportButton accept=".json,application/json" onFile={(file) => void importScenes(file)}>
          导入模板
        </ImportButton>
      </PageHeader>
      <DataState state={state}>
        {(data) => {
          const legacy = data.scenes.filter((scene) => !isSupported(scene));
          return (
            <>
              {KINDS.map(({ kind, title, description }) => {
                const current = data.scenes.find((scene) => scene.scene === kind);
                return (
                  <ScenePanel
                    key={kind}
                    kind={kind}
                    title={title}
                    description={description}
                    scene={current}
                    onEdit={() =>
                      setDraft({
                        scene: current ?? createSceneDraft(kind),
                        previous: current ?? null,
                      })
                    }
                    onRemove={() => current && remove(current)}
                  />
                );
              })}
              {legacy.length > 0 ? (
                <Panel
                  flush
                  title="历史兼容场景"
                  footer={
                    <span className="muted">
                      这些场景不属于当前客户端支持的两类用途，请通过导入导出维护。
                    </span>
                  }
                >
                  <Table<SceneEntry>
                    rowKey={(scene) => `${scene.namespace}/${scene.scene}`}
                    size="small"
                    columns={legacyColumns}
                    dataSource={legacy}
                    pagination={false}
                  />
                </Panel>
              ) : null}
              <SceneDrawer
                draft={draft}
                onClose={() => setDraft(null)}
                onSaved={() => {
                  setDraft(null);
                  state.reload();
                }}
              />
            </>
          );
        }}
      </DataState>
    </>
  );
}
