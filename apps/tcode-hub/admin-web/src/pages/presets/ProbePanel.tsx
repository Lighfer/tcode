import { Alert, Button } from "antd";
import type { ProbeKind } from "../../api/types.js";
import { ApiOutlined } from "../../components/icons.js";
import type { ProbeState } from "./useProbe.js";

const KIND_TITLE: Readonly<Record<ProbeKind, string>> = {
  ok: "连接正常",
  auth: "鉴权失败",
  "not-found": "地址不存在",
  redirect: "地址被重定向",
  "http-error": "上游返回错误",
  timeout: "连接超时",
  network: "无法连接",
  tls: "证书校验失败",
  "invalid-response": "返回内容无法识别",
};

interface ProbePanelProps {
  probe: ProbeState;
  /** 地址还没填时不能测试。 */
  disabled: boolean;
  /** 上游返回的模型里尚未添加的数量。 */
  addable: number;
  onAddAll: () => void;
}

/** 连通测试：由 Hub 发起一次获取模型列表的请求，用来确认地址与密钥可用，并带回上游模型清单。 */
export function ProbePanel({ probe, disabled, addable, onAddAll }: ProbePanelProps) {
  const { result } = probe;
  return (
    <div className="probe-panel">
      <div className="probe-panel__bar">
        <Button
          icon={<ApiOutlined />}
          loading={probe.running}
          disabled={disabled}
          onClick={probe.run}
        >
          测试连接并获取模型列表
        </Button>
        <span className="probe-panel__note">
          由 Hub 向该地址发一次「获取模型列表」请求，不消耗 Token；结果反映 Hub
          所在网络，不代表终端网络。
        </span>
      </div>
      {/* 测试进行中不显示上一次的结果，避免与正在发出的请求混淆。 */}
      <div role="status" aria-live="polite">
        {probe.error && !probe.running ? (
          <Alert type="error" showIcon title="未能发起测试" description={probe.error} />
        ) : null}
        {result && !probe.running ? (
          <Alert
            type={probe.stale ? "warning" : result.ok ? "success" : "error"}
            showIcon
            title={probe.stale ? `${KIND_TITLE[result.kind]}（已过期）` : KIND_TITLE[result.kind]}
            description={
              <>
                <div>{result.message}</div>
                <div className="probe-panel__detail">
                  请求地址 <span className="mono wrap-anywhere">{result.url}</span> · 耗时{" "}
                  {result.latencyMs} ms
                  {result.truncated ? " · 上游模型超过 1000 个，只列出前 1000 个" : ""}
                </div>
                {probe.stale ? (
                  <div className="probe-panel__stale">
                    接口类型或地址已修改，此结果不再适用，请重新测试。
                  </div>
                ) : null}
                {result.ok && !probe.stale ? (
                  <Button
                    className="probe-panel__add"
                    size="small"
                    disabled={addable === 0}
                    onClick={onAddAll}
                  >
                    {addable === 0 ? "上游模型已全部添加" : `全部添加（${addable}）`}
                  </Button>
                ) : null}
              </>
            }
          />
        ) : null}
      </div>
    </div>
  );
}
