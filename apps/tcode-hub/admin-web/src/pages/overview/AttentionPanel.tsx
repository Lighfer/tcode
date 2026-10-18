import { Button } from "antd";
import { CheckOutlined, ExclamationCircleFilled, WarningFilled } from "../../components/icons.js";
import { Panel } from "../../components/Panel.js";
import { PageLoading } from "../../components/DataState.js";
import type { AttentionItem, AttentionSeverity, OverviewBlockId } from "../../lib/overviewModel.js";
import type { RouteId } from "../../routes.js";

const SEVERITY_LABELS: Readonly<Record<AttentionSeverity, string>> = {
  error: "错误",
  warning: "警告",
  info: "提示",
};

function SeverityIcon({ severity }: { severity: AttentionSeverity }) {
  const Icon = severity === "info" ? ExclamationCircleFilled : WarningFilled;
  return (
    <span className={`attention-item__icon attention-item__icon--${severity}`}>
      <Icon />
    </span>
  );
}

interface AttentionPanelProps {
  items: readonly AttentionItem[];
  /** 判断所依据的数据都已读到（或确认失败）；之前不能断言「没有事项」。 */
  ready: boolean;
  onNavigate: (route: RouteId) => void;
  onRetry: (block: OverviewBlockId) => void;
}

/** 待处理清单：只列需要管理员动手的事项，每项有严重度、一句话与处理入口。 */
export function AttentionPanel({ items, ready, onNavigate, onRetry }: AttentionPanelProps) {
  return (
    <Panel
      title="待处理"
      extra={items.length > 0 ? <span className="muted">共 {items.length} 项</span> : null}
    >
      {items.length > 0 ? (
        <ul className="attention-list">
          {items.map((item) => (
            <li key={item.id} className="attention-item">
              <SeverityIcon severity={item.severity} />
              <span className="sr-only">{SEVERITY_LABELS[item.severity]}：</span>
              <span className="attention-item__text">{item.text}</span>
              <Button
                type="link"
                size="small"
                onClick={() =>
                  item.action.route ? onNavigate(item.action.route) : onRetry(item.action.retry)
                }
              >
                {item.action.label}
              </Button>
            </li>
          ))}
        </ul>
      ) : ready ? (
        <div className="attention-empty" role="status">
          <span className="attention-empty__icon">
            <CheckOutlined />
          </span>
          没有需要处理的事项
        </div>
      ) : (
        <PageLoading text="检查中…" />
      )}
    </Panel>
  );
}
