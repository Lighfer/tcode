import { useRef, useState, type ChangeEvent } from "react";
import { Monitor, RotateCcw, Download, Upload } from "lucide-react";
import { api } from "../api/endpoints.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { Dialog } from "../components/Dialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { AsyncView, Notice, Pill } from "../components/ui.js";
import { useToast } from "../components/Toast.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { buildContextSetting } from "../lib/contextSetting.js";
import { downloadJson } from "../lib/download.js";
import { exportConfigOverrides, readConfigFile } from "../lib/configFile.js";
import { isUnpublishedClientConfigKey } from "../../../src/contract.js";
import { SharedClientConfigSections } from "./SharedClientConfigSections.js";

export function ConfigPage() {
  const state = useAsync(api.config);
  const { busy, run } = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [draft, setDraft] = useState<boolean | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [imported, setImported] = useState<{
    name: string;
    overrides: Record<string, unknown>;
  } | null>(null);
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("配置文件不能超过 2 MiB。");
      const overrides = readConfigFile(JSON.parse(await file.text()));
      setImported({ name: file.name, overrides });
    } catch (error) {
      toast.error(
        error instanceof SyntaxError
          ? "文件不是有效的 JSON 配置，原设置已保留。"
          : error instanceof Error
            ? error.message
            : "无法读取配置文件。",
      );
    }
  };
  const mergeImported = async () => {
    if (!imported) return;
    if (await run(() => api.mergeConfig(imported.overrides))) {
      setImported(null);
      setDraft(null);
      state.reload();
      toast.success("配置文件已合并导入");
    }
  };
  const reset = () =>
    confirm({
      title: "恢复桌面上下文默认设置",
      message: "恢复为默认启用；客户端下一次读取时应用。",
      confirmLabel: "恢复默认",
      onConfirm: async () => {
        if (await run(() => api.unsetConfig("desktopContextPrompt"))) {
          setDraft(null);
          state.reload();
          toast.success("已恢复默认设置");
        }
      },
    });
  return (
    <PageFrame
      title="客户端配置"
      subtitle="管理已有服务端配置；个人偏好和个人资源在各自客户端设置。"
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button
            type="button"
            className="btn"
            disabled={!state.data}
            onClick={() =>
              downloadJson("客户端配置.json", exportConfigOverrides(state.data?.overrides ?? {}))
            }
          >
            <Download size={16} />
            导出配置
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || !state.data}
            onClick={() => fileInput.current?.click()}
          >
            <Upload size={16} />
            导入配置
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={importFile}
          />
        </>
      }
    >
      <AsyncView state={state}>
        {(config) => {
          const current =
            config.overrides.desktopContextPrompt ?? config.defaults.desktopContextPrompt;
          const enabled = Boolean(
            current &&
            typeof current === "object" &&
            (current as { enabled?: unknown }).enabled === true,
          );
          const selected = draft ?? enabled;
          const modified = draft !== null && selected !== enabled;
          const legacy = Object.keys(config.overrides).filter(
            (key) =>
              ![
                "desktopContextPrompt",
                "builtin_provider_config_json",
                "pluginStoreOrder",
              ].includes(key) && !isUnpublishedClientConfigKey(key),
          );
          const save = async () => {
            if (!modified) return;
            const saved = await run(() =>
              api.setConfig("desktopContextPrompt", buildContextSetting(current, selected)),
            );
            if (saved) {
              setDraft(null);
              state.reload();
              toast.success("桌面上下文设置已保存");
            }
          };
          return (
            <>
              <section className="setting-card">
                <div className="setting-card__header">
                  <div className="purpose-card__icon">
                    <Monitor size={22} />
                  </div>
                  <div>
                    <h2>桌面上下文提示词</h2>
                    <p>让会话了解当前应用与窗口，帮助模型处理桌面相关任务。</p>
                  </div>
                  <Pill>{enabled ? "已启用" : "已关闭"}</Pill>
                </div>
                <label className="setting-toggle">
                  <input
                    type="checkbox"
                    checked={selected}
                    disabled={busy}
                    onChange={(event) => setDraft(event.target.checked)}
                  />
                  <span>
                    <strong>允许提供桌面上下文</strong>
                    <small>
                      默认启用。保存后在客户端下一次读取时应用，已有成功结果最多缓存一小时。
                    </small>
                  </span>
                </label>
                <div className="setting-card__actions">
                  {modified ? (
                    <>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() => setDraft(null)}
                      >
                        取消修改
                      </button>
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={busy}
                        onClick={save}
                      >
                        保存设置
                      </button>
                    </>
                  ) : (
                    <span className="field__hint">当前设置已保存</span>
                  )}
                  {Object.hasOwn(config.overrides, "desktopContextPrompt") ? (
                    <button
                      type="button"
                      className="btn btn--ghost"
                      disabled={busy}
                      onClick={reset}
                    >
                      <RotateCcw size={15} />
                      恢复默认
                    </button>
                  ) : null}
                </div>
              </section>
              <SharedClientConfigSections config={config} reload={state.reload} />
              {legacy.length ? (
                <details className="setting-card legacy-details">
                  <summary>历史兼容配置 · {legacy.length} 项</summary>
                  <p className="field__hint">
                    这些兼容字段尚未归入当前表单。导出的配置包含它们，修改支持项不会删除它们；实际用途以当前客户端支持为准。
                  </p>
                  <ul>
                    {legacy.map((key) => (
                      <li key={key}>{key}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          );
        }}
      </AsyncView>
      {dialog}
      <Dialog
        open={imported !== null}
        title="导入配置文件"
        closeDisabled={busy}
        onClose={() => setImported(null)}
      >
        {imported ? (
          <>
            <p>文件：{imported.name}</p>
            <Notice>
              将合并以下 {Object.keys(imported.overrides).length}{" "}
              个配置项，文件之外的现有配置会保留。
            </Notice>
            <ul>
              {Object.keys(imported.overrides).map((key) => (
                <li className="mono" key={key}>
                  {key}
                </li>
              ))}
            </ul>
            <div className="dialog__actions">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setImported(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy || !Object.keys(imported.overrides).length}
                onClick={mergeImported}
              >
                确认导入
              </button>
            </div>
          </>
        ) : null}
      </Dialog>
    </PageFrame>
  );
}
