import { Alert, App, Input, Modal, Radio, Spin } from "antd";
import { useEffect, useMemo, useState } from "react";
import { describeError } from "../../api/describeError.js";
import { api } from "../../api/endpoints.js";
import type { TerminalRemovalResult } from "../../api/types.js";
import {
  DEFAULT_OFFLINE_DAYS,
  describeRemoval,
  MAX_OFFLINE_DAYS,
  parseOfflineDays,
} from "../../lib/terminalRemoval.js";

/** 删除所选离线终端，或清理超过指定天数没有连接的终端。 */
export type RemovalTarget =
  | { kind: "delete"; ids: readonly string[]; skippedOnline: number }
  | { kind: "cleanup" };

type PreviewState =
  | { status: "loading" }
  | { status: "ready"; result: TerminalRemovalResult }
  | { status: "error"; message: string };

const PRESET_DAYS = [7, DEFAULT_OFFLINE_DAYS, 90] as const;
type DaysChoice = (typeof PRESET_DAYS)[number] | "custom";
/** 自定义天数输入时等待片刻再预览，避免每敲一个数字就请求一次。 */
const CUSTOM_PREVIEW_DELAY_MS = 300;

/** 向服务端预览本次删除或清理的数量；`load` 为 null（输入无效）时不请求。 */
function useRemovalPreview(
  load: (() => Promise<TerminalRemovalResult>) | null,
  delayMs: number,
): PreviewState {
  const [state, setState] = useState<PreviewState>({ status: "loading" });
  useEffect(() => {
    if (load === null) return;
    let stale = false;
    setState({ status: "loading" });
    const timer = setTimeout(() => {
      load().then(
        (result) => {
          if (!stale) setState({ status: "ready", result });
        },
        (failure: unknown) => {
          if (!stale) setState({ status: "error", message: describeError(failure) });
        },
      );
    }, delayMs);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [load, delayMs]);
  return state;
}

function PreviewLine({ preview, verb }: { preview: PreviewState; verb: string }) {
  if (preview.status === "loading") {
    return (
      <p className="removal-preview" role="status">
        <Spin size="small" /> 正在统计…
      </p>
    );
  }
  if (preview.status === "error") {
    return <Alert type="error" showIcon title={`无法统计：${preview.message}`} />;
  }
  return (
    <p className="removal-preview" role="status">
      {preview.result.terminals === 0
        ? "没有符合条件的终端。"
        : `将${verb} ${describeRemoval(preview.result)}。`}
    </p>
  );
}

interface TerminalRemovalDialogProps {
  target: RemovalTarget;
  /** 删除或清理成功后调用，用于刷新列表。 */
  onDone: () => void;
  /** 对话框完全关闭之后调用。 */
  onClosed: () => void;
}

/**
 * 删除与清理共用的确认框：先向服务端预览将删除的终端数、用量明细与消息送达记录数，
 * 确认后才真正删除，成功提示以服务端返回的实际数量为准。
 */
export function TerminalRemovalDialog({ target, onDone, onClosed }: TerminalRemovalDialogProps) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<DaysChoice>(DEFAULT_OFFLINE_DAYS);
  const [customDays, setCustomDays] = useState("");

  const cleanup = target.kind === "cleanup";
  const days = choice === "custom" ? parseOfflineDays(customDays) : choice;
  const ids = target.kind === "delete" ? target.ids : null;
  const title = ids === null ? "清理长期离线终端" : `删除 ${ids.length} 台终端`;

  const request = useMemo(() => {
    if (ids !== null) return (dryRun: boolean) => api.removeTerminals(ids, dryRun);
    if (days !== null) return (dryRun: boolean) => api.cleanupTerminals(days, dryRun);
    return null;
  }, [ids, days]);
  const previewLoader = useMemo(() => (request ? () => request(true) : null), [request]);
  const preview = useRemovalPreview(
    previewLoader,
    cleanup && choice === "custom" ? CUSTOM_PREVIEW_DELAY_MS : 0,
  );

  const canConfirm =
    request !== null && preview.status === "ready" && preview.result.terminals > 0 && !busy;

  const confirm = async () => {
    if (!request || !canConfirm) return;
    setBusy(true);
    setError(null);
    try {
      const result = await request(false);
      message.success(`已${cleanup ? "清理" : "删除"} ${describeRemoval(result)}`);
      onDone();
      setOpen(false);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      centered
      destroyOnHidden
      width={480}
      title={title}
      okText={cleanup ? "清理" : "删除"}
      cancelText="取消"
      okButtonProps={{ danger: true, disabled: !canConfirm }}
      cancelButtonProps={{ disabled: busy }}
      confirmLoading={busy}
      closable={!busy}
      keyboard={!busy}
      mask={{ closable: !busy }}
      onOk={confirm}
      onCancel={() => setOpen(false)}
      afterClose={onClosed}
    >
      <div className="removal-dialog">
        {cleanup ? (
          <>
            <p>
              删除超过所选天数没有连接的终端，连同它们的用量明细与消息送达记录；在线终端不会被清理。
            </p>
            <Radio.Group
              aria-label="清理范围"
              optionType="button"
              value={choice}
              disabled={busy}
              onChange={(event) => setChoice(event.target.value as DaysChoice)}
              options={[
                ...PRESET_DAYS.map((value) => ({ value, label: `超过 ${value} 天` })),
                { value: "custom", label: "自定义" },
              ]}
            />
            {choice === "custom" ? (
              <div className="removal-custom">
                <Input
                  className="removal-custom__input"
                  inputMode="numeric"
                  value={customDays}
                  disabled={busy}
                  placeholder={`1–${MAX_OFFLINE_DAYS}`}
                  suffix="天未连接"
                  aria-label="自定义未连接天数"
                  aria-invalid={days === null ? true : undefined}
                  onChange={(event) => setCustomDays(event.target.value)}
                />
                {days === null ? (
                  <span className="removal-custom__hint">
                    请输入 1–{MAX_OFFLINE_DAYS} 的整数天数。
                  </span>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p>将删除所选的离线终端，连同它们的用量明细与消息送达记录；消息本身保留。</p>
            {target.kind === "delete" && target.skippedOnline > 0 ? (
              <Alert
                type="info"
                showIcon
                title={`所选中有 ${target.skippedOnline} 台在线终端，已跳过：在线终端会被下一次心跳重新登记，不能删除。`}
              />
            ) : null}
          </>
        )}
        {request === null ? null : (
          <PreviewLine preview={preview} verb={cleanup ? "清理" : "删除"} />
        )}
        <p className="removal-dialog__warning">
          删除后不可恢复；仍在运行的 TCode 下次连接 Hub 时会重新登记为新终端。
        </p>
        {error ? <Alert type="error" showIcon title={error} /> : null}
      </div>
    </Modal>
  );
}
