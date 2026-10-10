import { CircleAlert, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { useId, useRef } from "react";
import type { ReactNode } from "react";
import { describeError } from "../api/describeError.js";
import type { AsyncState } from "../hooks/useAsync.js";
import { useI18n } from "../i18n/index.js";

type Tone = "success" | "warning" | "danger";

export function Pill({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className={tone ? `pill pill--${tone}` : "pill"}>{children}</span>;
}

const NOTICE_ICONS = { info: Info, warning: TriangleAlert, danger: CircleAlert } as const;

export function Notice({
  tone = "info",
  children,
}: {
  tone?: keyof typeof NOTICE_ICONS;
  children: ReactNode;
}) {
  const Icon = NOTICE_ICONS[tone];
  return (
    <div className={tone === "info" ? "notice" : `notice notice--${tone}`} role="note">
      <Icon size={16} />
      <div>{children}</div>
    </div>
  );
}

/** 标签与控件成对出现；控件通过渲染函数拿到用于关联的 id。 */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  );
}

export function FilePicker({
  file,
  accept,
  disabled,
  onChange,
}: {
  file: File | null;
  accept?: string;
  disabled?: boolean;
  onChange: (file: File | null) => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="file-picker">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          onChange(event.target.files?.[0] ?? null);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        className="btn"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        {t("common.chooseFile")}
      </button>
      <span className={file ? "truncate" : "truncate muted"}>
        {file ? file.name : t("common.noFile")}
      </span>
    </div>
  );
}

export function ProgressBar({ fraction }: { fraction: number }) {
  const percent = Math.round(Math.min(Math.max(fraction, 0), 1) * 100);
  return (
    <div
      className="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div className="progress__bar" style={{ width: `${percent}%` }} />
    </div>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <div className="empty">
      <LoaderCircle size={16} className="spinner" /> {t("common.loading")}
    </div>
  );
}

/** 统一处理加载中与失败两种状态；已有数据时刷新失败不会清掉旧内容，由调用方的刷新按钮重试。 */
export function AsyncView<T>({
  state,
  children,
}: {
  state: AsyncState<T>;
  children: (data: T) => ReactNode;
}) {
  const { t } = useI18n();
  if (state.data !== undefined)
    return (
      <>
        {state.error ? (
          <Notice tone="danger">
            {describeError(state.error, t)}{" "}
            <button
              type="button"
              className="btn btn--sm"
              disabled={state.loading}
              onClick={state.reload}
            >
              {t("common.retry")}
            </button>
          </Notice>
        ) : null}
        {children(state.data)}
      </>
    );
  if (state.loading) return <Loading />;
  return (
    <div className="panel">
      <div className="empty">
        <p>{state.error ? describeError(state.error, t) : t("error.loadFailed")}</p>
        <button type="button" className="btn" onClick={state.reload}>
          {t("common.retry")}
        </button>
      </div>
    </div>
  );
}
