import { Button, Tooltip } from "antd";
import type { TableColumnsType } from "antd";
import type { ProviderPresetEntry } from "../../api/types.js";
import { RowActions } from "../../components/Toolbar.js";
import { StatusTag } from "../../components/StatusTag.js";
import { formatDateTime } from "../../lib/format.js";
import { PRESET_API_TYPE_LABELS } from "../../lib/presetForm.js";

interface PresetColumnActions {
  /** 客户端以列表中的第一个配置作为默认值。 */
  defaultId: string | undefined;
  onEdit: (preset: ProviderPresetEntry) => void;
  onRemove: (preset: ProviderPresetEntry) => void;
}

export function presetColumns({
  defaultId,
  onEdit,
  onRemove,
}: PresetColumnActions): TableColumnsType<ProviderPresetEntry> {
  return [
    {
      title: "名称",
      key: "name",
      width: 170,
      render: (_, preset) => (
        <span className="cell-inline">
          <span className="wrap-anywhere">{preset.name}</span>
          {preset.id === defaultId ? <StatusTag tone="info">客户端默认</StatusTag> : null}
        </span>
      ),
    },
    {
      title: "协议",
      key: "apiType",
      width: 150,
      render: (_, preset) => PRESET_API_TYPE_LABELS[preset.apiType],
    },
    {
      title: "接口地址",
      dataIndex: "baseUrl",
      width: 200,
      render: (baseUrl: string) => <span className="mono wrap-anywhere">{baseUrl}</span>,
    },
    {
      title: "模型",
      key: "models",
      width: 70,
      align: "right",
      render: (_, preset) => (
        <Tooltip
          trigger={["hover", "focus"]}
          title={
            <ul className="tooltip-list">
              {preset.modelIds.map((modelId) => (
                <li key={modelId}>{modelId}</li>
              ))}
            </ul>
          }
        >
          <span className="numeric" tabIndex={0}>
            {preset.modelIds.length} 个
          </span>
        </Tooltip>
      ),
    },
    {
      title: "默认模型",
      dataIndex: "defaultModelId",
      width: 130,
      render: (modelId: string) => <span className="mono wrap-anywhere">{modelId}</span>,
    },
    {
      title: "访问密钥",
      key: "apiKey",
      width: 112,
      render: (_, preset) => (
        <span className="cell-inline">
          <StatusTag tone={preset.hasApiKey ? "success" : "neutral"}>
            {preset.hasApiKey ? "已设置" : "未设置"}
          </StatusTag>
          {preset.apiKeyHint ? <span className="mono muted">{preset.apiKeyHint}</span> : null}
        </span>
      ),
    },
    {
      title: "更新时间",
      dataIndex: "updatedAt",
      width: 164,
      render: (updatedAt: number) => <span className="numeric">{formatDateTime(updatedAt)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 96,
      fixed: "right",
      render: (_, preset) => (
        <RowActions>
          <Button
            type="link"
            size="small"
            aria-label={`编辑 ${preset.name}`}
            onClick={() => onEdit(preset)}
          >
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            danger
            aria-label={`删除 ${preset.name}`}
            onClick={() => onRemove(preset)}
          >
            删除
          </Button>
        </RowActions>
      ),
    },
  ];
}
