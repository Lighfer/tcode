import { Alert, Checkbox, Modal } from "antd";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { describeError } from "../api/describeError.js";

interface ConfirmRequest {
  title: string;
  content: ReactNode;
  okText: string;
  /** 不可逆或影响客户端的操作：主按钮为红色。 */
  danger?: boolean;
  /** 需要先勾选的声明；未勾选时不能确认。 */
  acknowledgement?: string;
  /** 执行确认的操作；抛出异常表示失败，原因常驻在确认框内，解除忙碌后可重试或取消。 */
  onConfirm: () => Promise<void>;
  /**
   * 确认成功且确认框完全关闭之后执行。从抽屉里发起确认、成功后要关闭该抽屉的流程在这里关闭抽屉：
   * 确认框先把焦点还给抽屉里的按钮，抽屉再卸载并还焦点；抽屉先卸载会让确认框的归还目标消失。
   */
  afterConfirmed?: () => void;
}

type Ask = (request: ConfirmRequest) => void;

const ConfirmContext = createContext<Ask | null>(null);

/** 取得居中确认框的入口；确认框同一时间只有一个。 */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm 必须在 ConfirmProvider 内使用");
  return ask;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  // 同帧重复点击发生在忙碌状态渲染之前，用同步入口锁防止同一操作提交两次。
  const submitting = useRef(false);
  // 本次确认是否已成功：确认框关闭动画结束时据此决定要不要执行 afterConfirmed，取消不执行。
  const succeeded = useRef(false);

  const ask = useCallback<Ask>((next) => {
    setRequest(next);
    setError(null);
    setAcknowledged(false);
    succeeded.current = false;
    setOpen(true);
  }, []);

  const confirm = async () => {
    if (!request || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      await request.onConfirm();
      succeeded.current = true;
      setOpen(false);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const needsAcknowledgement = request?.acknowledgement !== undefined && !acknowledged;

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Modal
        open={open}
        centered
        destroyOnHidden
        width={440}
        title={request?.title}
        okText={request?.okText}
        cancelText="取消"
        okButtonProps={{ danger: request?.danger, disabled: needsAcknowledgement }}
        cancelButtonProps={{ disabled: busy }}
        confirmLoading={busy}
        closable={!busy}
        keyboard={!busy}
        mask={{ closable: !busy }}
        onOk={confirm}
        onCancel={() => setOpen(false)}
        afterClose={() => {
          const followUp = succeeded.current ? request?.afterConfirmed : undefined;
          succeeded.current = false;
          setRequest(null);
          followUp?.();
        }}
      >
        <div className="confirm-body">
          <div className="wrap-anywhere">{request?.content}</div>
          {request?.acknowledgement === undefined ? null : (
            <Checkbox
              checked={acknowledged}
              disabled={busy}
              onChange={(event) => setAcknowledged(event.target.checked)}
            >
              {request.acknowledgement}
            </Checkbox>
          )}
          {error ? <Alert type="error" showIcon title={error} /> : null}
        </div>
      </Modal>
    </ConfirmContext.Provider>
  );
}
