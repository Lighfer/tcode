import { lazy, Suspense, useState } from "react";
import { ListOrdered, RotateCcw } from "lucide-react";
import { api } from "../api/endpoints.js";
import type { ConfigState } from "../api/types.js";
import { Dialog } from "../components/Dialog.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { useToast } from "../components/Toast.js";
import { useAction } from "../hooks/useAction.js";
const SharedMarketOrderEditor = lazy(() =>
  import("./SharedMarketOrderEditor.js").then((module) => ({
    default: module.SharedMarketOrderEditor,
  })),
);
const fields = [
  {
    key: "pluginStoreOrder",
    title: "公共市场目录顺序",
    action: "配置公共市场顺序",
    icon: ListOrdered,
    description: "调整公开目录的分类与插件展示顺序，不改变个人来源、安装或启停。",
    timing: "客户端打开市场或手动刷新时读取；成功结果缓存三十秒。",
  },
] as const;
export function SharedClientConfigSections({
  config,
  reload,
}: {
  config: ConfigState;
  reload(): void;
}) {
  const [editing, setEditing] = useState<(typeof fields)[number] | null>(null);
  const { busy, run } = useAction();
  const { confirm, dialog } = useConfirm();
  const toast = useToast();
  const close = () => {
    if (!busy) setEditing(null);
  };
  const save = async (value: unknown, report: (message: string) => void) => {
    if (!editing) return;
    if (await run(() => api.setConfig(editing.key, value), report)) {
      setEditing(null);
      reload();
      toast.success("共享配置已保存");
    }
  };
  return (
    <>
      {fields.map((field) => (
        <section className="setting-card" key={field.key}>
          <div className="setting-card__header">
            <div className="purpose-card__icon">
              <field.icon size={22} />
            </div>
            <div>
              <h2>{field.title}</h2>
              <p>{field.description}</p>
            </div>
          </div>
          <p className="field__hint">{field.timing}</p>
          <div className="setting-card__actions">
            <span className="field__hint">
              {Object.hasOwn(config.overrides, field.key) ? "已有共享配置" : "沿用客户端默认"}
            </span>
            {Object.hasOwn(config.overrides, field.key) ? (
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() =>
                  confirm({
                    title: `恢复${field.title}默认`,
                    message: "移除此共享项；个人设置与资源保持原值。客户端下一次读取时生效。",
                    confirmLabel: "恢复默认",
                    onConfirm: async (report) => {
                      const result = await run(() => api.unsetConfig(field.key), report);
                      if (!result) return false;
                      reload();
                      toast.success("已恢复共享配置默认");
                    },
                  })
                }
              >
                <RotateCcw size={15} />
                恢复默认
              </button>
            ) : null}
            <button type="button" className="btn" disabled={busy} onClick={() => setEditing(field)}>
              {field.action}
            </button>
          </div>
        </section>
      ))}
      <Dialog
        open={Boolean(editing)}
        title={editing?.title ?? "共享配置"}
        onClose={close}
        closeDisabled={busy}
      >
        <Suspense fallback={<p className="field__hint">正在准备表单…</p>}>
          {editing?.key === "pluginStoreOrder" ? (
            <SharedMarketOrderEditor
              value={config.overrides.pluginStoreOrder}
              busy={busy}
              onCancel={close}
              onSave={save}
            />
          ) : null}
        </Suspense>
      </Dialog>
      {dialog}
    </>
  );
}
