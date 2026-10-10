import { Pencil, Plus, Search, Settings2, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../api/endpoints.js";
import type { ProviderPresetEntry } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView, Pill } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { formatDateTime } from "../lib/format.js";
import { PRESET_API_TYPE_LABELS } from "../lib/presetForm.js";
import { PresetEditor, type PresetDraft } from "./PresetEditor.js";

export function PresetsPage() {
  const toast = useToast();
  const state = useAsync(api.providerPresets);
  const { busy, run } = useAction();
  const { confirm, dialog } = useConfirm();
  const [draft, setDraft] = useState<PresetDraft | null>(null);
  const [search, setSearch] = useState("");
  const remove = ({ id, name }: ProviderPresetEntry) =>
    confirm({
      title: "删除模型配置",
      message:
        "删除“" + name + "”后，在线客户端将在 30 秒内移除对应的 Hub 模型；客户端个人配置不受影响。",
      confirmLabel: "删除配置",
      danger: true,
      onConfirm: async (reportError) => {
        if (await run(() => api.deleteProviderPreset(id), reportError)) {
          toast.success("模型配置已删除");
          state.reload();
          return true;
        }
        return false;
      },
    });
  return (
    <PageFrame
      title="模型配置"
      subtitle="集中维护模型接口、访问密钥和可用模型，统一下发到所有客户端。"
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setDraft({ preset: null })}
          >
            <Plus size={16} />
            添加模型配置
          </button>
        </>
      }
    >
      <section className="service-banner">
        <span className="purpose-card__icon">
          <Settings2 size={22} />
        </span>
        <div className="service-banner__body">
          <h2>统一配置，持续同步</h2>
          <p>在线客户端 30 秒内收到变更。Hub 配置在客户端只读，客户端可以同时保留个人模型。</p>
        </div>
        <Pill>所有客户端</Pill>
      </section>
      <AsyncView state={state}>
        {({ presets }) => {
          const keyword = search.trim().toLowerCase();
          const visible = presets.filter(
            (preset) =>
              !keyword ||
              [preset.name, preset.baseUrl, ...preset.modelIds].some((value) =>
                value.toLowerCase().includes(keyword),
              ),
          );
          return (
            <section className="content-section">
              <div className="list-toolbar">
                <h2>
                  已登记配置 <span className="muted">({presets.length})</span>
                </h2>
                <label className="search-box">
                  <Search size={16} />
                  <input
                    className="input"
                    type="search"
                    aria-label="搜索模型配置"
                    placeholder="名称、地址或模型"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
              </div>
              {visible.length ? (
                <div className="resource-list">
                  {visible.map((preset) => (
                    <article className="resource-card" key={preset.id}>
                      <div className="resource-card__header">
                        <div>
                          <h3>{preset.name}</h3>
                          <div className="resource-card__meta">
                            <Pill>{PRESET_API_TYPE_LABELS[preset.apiType]}</Pill>
                            {presets[0]?.id === preset.id ? (
                              <Pill tone="success">首次引导优先</Pill>
                            ) : null}
                            <span>{preset.modelIds.length} 个模型</span>
                          </div>
                        </div>
                        <div className="row row--wrap">
                          <button
                            type="button"
                            className="btn btn--sm"
                            onClick={() => setDraft({ preset })}
                            disabled={busy}
                          >
                            <Pencil size={14} />
                            编辑
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            aria-label={"删除 " + preset.name}
                            disabled={busy}
                            onClick={() => remove(preset)}
                          >
                            <Trash2 size={14} />
                            删除
                          </button>
                        </div>
                      </div>
                      <dl className="resource-details">
                        <div>
                          <dt>接口地址</dt>
                          <dd className="mono">{preset.baseUrl}</dd>
                        </div>
                        <div>
                          <dt>默认模型</dt>
                          <dd className="mono">{preset.defaultModelId}</dd>
                        </div>
                        <div>
                          <dt>访问密钥</dt>
                          <dd>
                            {preset.hasApiKey ? "已设置" : "未设置"}{" "}
                            {preset.apiKeyHint ? (
                              <span className="mono muted">{preset.apiKeyHint}</span>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt>更新于</dt>
                          <dd>{formatDateTime(preset.updatedAt, "zh-CN")}</dd>
                        </div>
                      </dl>
                      <div className="model-tags">
                        {preset.modelIds.map((model) => (
                          <span className="model-tag mono" key={model}>
                            {model}
                            {model === preset.defaultModelId ? <small>默认</small> : null}
                          </span>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="panel empty">
                  <h3>{presets.length ? "没有匹配的模型配置" : "还没有模型配置"}</h3>
                  <p className="muted">
                    {presets.length
                      ? "换个关键词，或清空搜索。"
                      : "添加模型服务后，所有客户端都可以使用其中的模型。"}
                  </p>
                  {!presets.length ? (
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => setDraft({ preset: null })}
                    >
                      添加模型配置
                    </button>
                  ) : null}
                </div>
              )}
            </section>
          );
        }}
      </AsyncView>
      <PresetEditor
        draft={draft}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null);
          state.reload();
        }}
      />
      {dialog}
    </PageFrame>
  );
}
