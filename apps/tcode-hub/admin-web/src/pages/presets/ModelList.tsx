import { Button } from "antd";
import { DeleteOutlined } from "../../components/icons.js";
import { StatusTag } from "../../components/StatusTag.js";

export interface ModelRowInfo {
  /** 客户端内置规则里有该模型的具体规则。 */
  readonly recognized: boolean;
  /** 与客户端默认值不同的参数项数量。 */
  readonly modified: number;
}

interface ModelListProps {
  modelIds: readonly string[];
  info: ReadonlyMap<string, ModelRowInfo>;
  selectedId: string;
  defaultId: string;
  onSelect: (modelId: string) => void;
  onSetDefault: (modelId: string) => void;
  onRemove: (modelId: string) => void;
}

/** 已添加的模型：点击一行编辑它的参数；单选按钮指定客户端默认选中的模型。 */
export function ModelList({
  modelIds,
  info,
  selectedId,
  defaultId,
  onSelect,
  onSetDefault,
  onRemove,
}: ModelListProps) {
  if (modelIds.length === 0) {
    return (
      <p className="model-list__empty">还没有模型。在上方输入模型 ID，或先测试连接获取上游模型。</p>
    );
  }
  return (
    <ul className="model-list" aria-label="已添加的模型">
      {modelIds.map((modelId) => {
        const row = info.get(modelId);
        const selected = modelId === selectedId;
        return (
          <li key={modelId} className={selected ? "model-row model-row--selected" : "model-row"}>
            <button
              type="button"
              className="model-row__main"
              aria-current={selected ? "true" : undefined}
              onClick={() => onSelect(modelId)}
            >
              <span className="model-row__id mono wrap-anywhere">{modelId}</span>
              <span className="model-row__tags">
                <StatusTag tone={row?.recognized ? "success" : "neutral"}>
                  {row?.recognized ? "已识别" : "通用默认"}
                </StatusTag>
                {row && row.modified > 0 ? (
                  <StatusTag tone="info">已修改 {row.modified} 项</StatusTag>
                ) : null}
              </span>
            </button>
            <label className="model-row__default">
              <input
                type="radio"
                name="preset-default-model"
                aria-label={`默认：${modelId}`}
                checked={modelId === defaultId}
                onChange={() => onSetDefault(modelId)}
              />
              <span>默认</span>
            </label>
            <Button
              type="text"
              size="small"
              icon={<DeleteOutlined />}
              aria-label={`移除模型 ${modelId}`}
              onClick={() => onRemove(modelId)}
            />
          </li>
        );
      })}
    </ul>
  );
}
