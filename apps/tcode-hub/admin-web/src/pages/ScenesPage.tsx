import { Download, Upload, Pencil, Trash2, LayoutTemplate, CalendarClock } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { api } from "../api/endpoints.js";
import type { SceneEntry } from "../api/types.js";
import { useConfirm } from "../components/ConfirmDialog.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { useToast } from "../components/Toast.js";
import { AsyncView } from "../components/ui.js";
import { useAction } from "../hooks/useAction.js";
import { useAsync } from "../hooks/useAsync.js";
import { downloadJson } from "../lib/download.js";
import { formatDateTime } from "../lib/format.js";
import { countScenes, parseJson } from "../lib/jsonText.js";
import { createSceneDraft } from "../lib/visualDrafts.js";
import { readSceneForm } from "../lib/sceneBusinessForm.js";
import { SceneEditor, type SceneEditorDraft } from "./SceneEditor.js";

const kinds = [
  {
    kind: "draft-suggestion",
    title: "首页提示词",
    description: "在客户端首页提供可点击的提示词卡片，帮助用户开始工作。",
    Icon: LayoutTemplate,
  },
  {
    kind: "scheduled-task",
    title: "定时任务",
    description: "预填创建任务的提示词与时间，实际任务由用户确认后创建。",
    Icon: CalendarClock,
  },
] as const;
export function ScenesPage() {
  const state = useAsync(api.scenes);
  const { run } = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<SceneEditorDraft | null>(null);
  const scenes = state.data?.scenes ?? [];
  const exportScenes = () =>
    downloadJson(
      "场景模板.json",
      scenes.map(({ namespace, scene, options }) => ({ namespace, scene, options })),
    );
  const importScenes = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error("模板文件不能超过 2 MiB。");
      return;
    }
    const parsed = parseJson(await file.text());
    if (!parsed.ok) {
      toast.error("无法读取模板文件，请选择有效的 JSON 文件。");
      return;
    }
    const count = countScenes(parsed.value);
    if (count === null) {
      toast.error("文件不是可导入的场景模板。");
      return;
    }
    confirm({
      title: "导入场景模板",
      message: "将使用文件中的 " + count + " 个模板集替换当前 " + scenes.length + " 个模板集。",
      confirmLabel: "确认导入",
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.replaceScenes(parsed.value))) {
          toast.success("场景模板已导入");
          state.reload();
        }
      },
    });
  };
  const remove = (scene: SceneEntry) =>
    confirm({
      title: "删除场景模板",
      message: "客户端将不再展示此模板集中的提示词，已经创建的会话与任务不受影响。",
      confirmLabel: "删除模板",
      danger: true,
      onConfirm: async () => {
        if (await run(() => api.removeScene(scene))) {
          toast.success("场景模板已删除");
          state.reload();
        }
      },
    });
  return (
    <PageFrame
      title="场景模板"
      subtitle="为客户端提供现成的开始方式。选择用途、填写中文内容，内部标识和调度格式由管理台处理。"
      actions={
        <>
          <RefreshButton loading={state.loading} onClick={state.reload} />
          <button type="button" className="btn" disabled={!scenes.length} onClick={exportScenes}>
            <Download size={16} />
            导出模板
          </button>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            <Upload size={16} />
            导入模板
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={importScenes}
          />
        </>
      }
    >
      <div className="grid grid--2">
        {kinds.map(({ kind, title, description, Icon }) => {
          const current = scenes.find((scene) => scene.scene === kind);
          return (
            <section className="purpose-card" key={kind}>
              <div className="purpose-card__icon">
                <Icon size={22} />
              </div>
              <div className="purpose-card__content">
                <h2>{title}</h2>
                <p>{description}</p>
                <button
                  type="button"
                  className="btn"
                  disabled={state.loading}
                  onClick={() =>
                    setDraft({
                      scene: current ?? createSceneDraft(kind),
                      previous: current ?? null,
                    })
                  }
                >
                  {current ? "管理" + title : "创建" + title}
                </button>
              </div>
            </section>
          );
        })}
      </div>
      <AsyncView state={state}>
        {(data) => (
          <section className="content-section">
            <div className="section-heading">
              <h2>已配置模板</h2>
              <span>{data.scenes.length} 个模板集</span>
            </div>
            {!data.scenes.length ? (
              <div className="empty">还没有模板。选择上面的用途即可开始配置。</div>
            ) : (
              <div className="scene-card-list">
                {data.scenes.map((scene) => {
                  const supported =
                    scene.scene === "draft-suggestion" || scene.scene === "scheduled-task";
                  const items = supported ? readSceneForm(scene).prompts : [];
                  const title =
                    scene.scene === "draft-suggestion"
                      ? "首页提示词"
                      : scene.scene === "scheduled-task"
                        ? "定时任务"
                        : "历史兼容场景";
                  return (
                    <article className="scene-card" key={scene.namespace + "/" + scene.scene}>
                      <div className="scene-card__header">
                        <div>
                          <span className="pill">{title}</span>
                          <h3>{items[0]?.title ?? "兼容数据"}</h3>
                          <p>
                            {supported
                              ? items.length + " 条提示词"
                              : "此场景不属于当前客户端支持的两类用途，请通过导入导出维护。"}
                          </p>
                        </div>
                        <div className="row">
                          {supported ? (
                            <button
                              type="button"
                              className="btn"
                              onClick={() => setDraft({ scene, previous: scene })}
                            >
                              <Pencil size={15} />
                              编辑
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn btn--ghost"
                            aria-label={"删除" + (items[0]?.title ?? title)}
                            onClick={() => remove(scene)}
                          >
                            <Trash2 size={15} />
                            删除
                          </button>
                        </div>
                      </div>
                      {items.length ? (
                        <ul className="prompt-summary">
                          {items.slice(0, 3).map((item) => (
                            <li key={item.id}>
                              <strong>{item.title}</strong>
                              <p>{item.body}</p>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <p className="card-meta">
                        最近更新：
                        {scene.updated_at === undefined
                          ? "尚无记录"
                          : formatDateTime(scene.updated_at, "zh-CN")}
                      </p>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </AsyncView>
      {draft ? (
        <SceneEditor
          key={
            draft.previous
              ? draft.previous.namespace + "/" + draft.previous.scene
              : "new-" + draft.scene.scene
          }
          draft={draft}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            state.reload();
          }}
        />
      ) : null}
      {dialog}
    </PageFrame>
  );
}
