import { DownloadOutlined } from "../../components/icons.js";
import { App, Button, Table } from "antd";
import type { TableColumnsType } from "antd";
import { isUnpublishedClientConfigKey } from "../../../../src/contract.js";
import { api } from "../../api/endpoints.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { DataState } from "../../components/DataState.js";
import { ImportButton } from "../../components/ImportButton.js";
import { PageHeader } from "../../components/PageHeader.js";
import { Panel } from "../../components/Panel.js";
import { RefreshButton } from "../../components/RefreshButton.js";
import { StatusTag } from "../../components/StatusTag.js";
import { useAsync } from "../../hooks/useAsync.js";
import { exportConfigOverrides, readConfigFile } from "../../lib/configFile.js";
import { downloadJson } from "../../lib/download.js";
import { compactJson } from "../../lib/jsonText.js";
import { DesktopContextRow } from "./DesktopContextRow.js";
import { MarketOrderRow } from "./MarketOrderRow.js";
import { UiRecommendationsRow } from "./UiRecommendationsRow.js";

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/** 已有专门表单或已停用的键；其余键属于历史兼容配置。 */
const FORM_KEYS: ReadonlySet<string> = new Set([
  "desktopContextPrompt",
  "builtin_provider_config_json",
  "pluginStoreOrder",
  "uiPluginRecommendations",
]);

interface LegacyRow {
  key: string;
  value: unknown;
}

const legacyColumns: TableColumnsType<LegacyRow> = [
  {
    title: "配置键",
    dataIndex: "key",
    width: 260,
    render: (key: string) => <span className="mono wrap-anywhere">{key}</span>,
  },
  {
    title: "当前值",
    dataIndex: "value",
    render: (value: unknown) => <span className="mono clamp-2">{compactJson(value)}</span>,
  },
  {
    title: "状态",
    key: "status",
    width: 160,
    render: () => <StatusTag tone="neutral">当前客户端未消费</StatusTag>,
  },
];

export function ConfigPage() {
  const { message, notification } = App.useApp();
  const confirm = useConfirm();
  const state = useAsync(api.config);

  const rejectImport = (description: string) =>
    notification.error({ title: "无法导入", description, duration: 0 });

  const importConfig = async (file: File) => {
    let overrides: Record<string, unknown>;
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error("配置文件不能超过 2 MiB。");
      overrides = readConfigFile(JSON.parse(await file.text()));
      if (Object.keys(overrides).length === 0) throw new Error("文件中没有可导入的配置项。");
    } catch (error) {
      rejectImport(
        error instanceof SyntaxError
          ? "文件不是有效的 JSON 配置，原设置已保留。"
          : error instanceof Error
            ? error.message
            : "无法读取配置文件。",
      );
      return;
    }
    const keys = Object.keys(overrides);
    confirm({
      title: "导入配置文件",
      content: (
        <>
          <p>文件：{file.name}</p>
          <p>将合并以下 {keys.length} 个配置项，文件之外的现有配置会保留。</p>
          <ul className="key-list">
            {keys.map((key) => (
              <li className="mono" key={key}>
                {key}
              </li>
            ))}
          </ul>
        </>
      ),
      okText: "确认导入",
      onConfirm: async () => {
        await api.mergeConfig(overrides);
        message.success("配置文件已合并导入");
        state.reload();
      },
    });
  };

  return (
    <>
      <PageHeader title="客户端配置">
        <RefreshButton loading={state.loading} onClick={state.reload} />
        <Button
          icon={<DownloadOutlined />}
          disabled={!state.data}
          onClick={() =>
            downloadJson("客户端配置.json", exportConfigOverrides(state.data?.overrides ?? {}))
          }
        >
          导出配置
        </Button>
        <ImportButton
          accept=".json,application/json"
          disabled={!state.data}
          onFile={(file) => void importConfig(file)}
        >
          导入配置
        </ImportButton>
      </PageHeader>
      <p className="page-note">管理已有服务端配置；个人偏好和个人资源在各自客户端设置。</p>
      <DataState state={state}>
        {(config) => {
          const legacy: LegacyRow[] = Object.entries(config.overrides)
            .filter(([key]) => !FORM_KEYS.has(key) && !isUnpublishedClientConfigKey(key))
            .map(([key, value]) => ({ key, value }));
          return (
            <>
              <Panel flush title="客户端读取的配置">
                {/* 已保存的值变化（保存、恢复默认、导入）后重新挂载，丢弃未保存的开关草稿。 */}
                <DesktopContextRow
                  key={compactJson(config.overrides.desktopContextPrompt)}
                  config={config}
                  onChanged={state.reload}
                />
                <MarketOrderRow config={config} onChanged={state.reload} />
                <UiRecommendationsRow config={config} onChanged={state.reload} />
              </Panel>
              {legacy.length > 0 ? (
                <Panel
                  flush
                  title={`历史兼容配置 · ${legacy.length} 项`}
                  footer={
                    <span className="muted">
                      这些兼容项会随导出配置一并带出，修改上面的设置不会删除它们。
                    </span>
                  }
                >
                  <Table<LegacyRow>
                    rowKey="key"
                    size="small"
                    columns={legacyColumns}
                    dataSource={legacy}
                    pagination={false}
                    tableLayout="fixed"
                    scroll={{ x: 720 }}
                  />
                </Panel>
              ) : null}
            </>
          );
        }}
      </DataState>
    </>
  );
}
