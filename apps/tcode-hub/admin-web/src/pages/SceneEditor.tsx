import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import { api } from "../api/endpoints.js";
import type { SceneEntry } from "../api/types.js";
import { Dialog } from "../components/Dialog.js";
import { ScheduleFields } from "../components/ScheduleFields.js";
import { Field, Notice } from "../components/ui.js";
import { useToast } from "../components/Toast.js";
import { useAction } from "../hooks/useAction.js";
import { newMessageRequestId } from "../lib/messageForm.js";
import { readSceneForm, buildSceneForm, type ScenePromptForm } from "../lib/sceneBusinessForm.js";
import { createSceneDraft } from "../lib/visualDrafts.js";

export interface SceneEditorDraft {
  scene: SceneEntry;
  previous: SceneEntry | null;
}

export function SceneEditor({
  draft,
  onClose,
  onSaved,
}: {
  draft: SceneEditorDraft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [form, setForm] = useState(() => readSceneForm(draft.scene));
  const [problem, setProblem] = useState<string | null>(null);
  const scheduled = draft.scene.scene === "scheduled-task";
  const update = (id: string, partial: Partial<ScenePromptForm>) => {
    setProblem(null);
    setForm((current) => ({
      ...current,
      prompts: current.prompts.map((item) => (item.id === id ? { ...item, ...partial } : item)),
    }));
  };
  const add = (source?: ScenePromptForm) => {
    const sample =
      source ??
      readSceneForm(createSceneDraft(scheduled ? "scheduled-task" : "draft-suggestion"))
        .prompts[0]!;
    const id = "prompt-" + newMessageRequestId();
    setForm((current) => ({
      ...current,
      prompts: [
        ...current.prompts,
        {
          ...structuredClone(sample),
          id,
          scheduleId: "schedule-" + id,
          title: source ? source.title + "（副本）" : sample.title,
          original: structuredClone(sample.original),
        },
      ],
    }));
  };
  const move = (index: number, delta: number) =>
    setForm((current) => {
      const next = index + delta;
      if (next < 0 || next >= current.prompts.length) return current;
      const prompts = [...current.prompts];
      [prompts[index], prompts[next]] = [prompts[next]!, prompts[index]!];
      return { ...current, prompts };
    });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    let scene: SceneEntry;
    try {
      scene = buildSceneForm(form);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "请检查模板内容");
      return;
    }
    const saved = await run(() =>
      api.saveScene({
        scene,
        previous: draft.previous
          ? { namespace: draft.previous.namespace, scene: draft.previous.scene }
          : null,
        expectedUpdatedAt: draft.previous?.updated_at ?? null,
      }),
    );
    if (saved) {
      toast.success("场景模板已保存");
      onSaved();
    }
  };
  return (
    <Dialog
      open
      title={scheduled ? "定时任务模板" : "首页提示词模板"}
      onClose={onClose}
      closeDisabled={busy}
    >
      <form className="business-form" onSubmit={submit}>
        <p className="form-intro">
          {scheduled
            ? "用户选择模板后，客户端会预填提示词和执行时间。"
            : "用户点击首页卡片后，客户端会预填此提示词。"}
          内容由用户确认后发送。
        </p>
        {problem ? (
          <Notice tone="danger">
            <span role="alert">{problem}</span>
          </Notice>
        ) : null}
        <div className="editor-stack">
          {form.prompts.map((item, index) => (
            <section className="editor-card" key={item.id} aria-label={"提示词 " + (index + 1)}>
              <div className="editor-card__header">
                <strong>提示词 {index + 1}</strong>
                <div className="icon-actions">
                  <button
                    type="button"
                    className="btn btn--icon"
                    aria-label={"上移提示词 " + (index + 1)}
                    disabled={busy || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn btn--icon"
                    aria-label={"下移提示词 " + (index + 1)}
                    disabled={busy || index === form.prompts.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn btn--icon"
                    aria-label={"复制提示词 " + (index + 1)}
                    disabled={busy}
                    onClick={() => add(item)}
                  >
                    <Copy size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn btn--icon"
                    aria-label={"删除提示词 " + (index + 1)}
                    disabled={busy}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        prompts: current.prompts.filter((prompt) => prompt.id !== item.id),
                      }))
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              <div className="form-grid">
                <Field label="卡片标题" hint="用户在客户端看到的名称。">
                  {(id) => (
                    <input
                      id={id}
                      className="input"
                      value={item.title}
                      disabled={busy}
                      required
                      onChange={(event) => update(item.id, { title: event.target.value })}
                    />
                  )}
                </Field>
                <Field label="卡片图标">
                  {(id) => (
                    <select
                      id={id}
                      className="input"
                      value={item.icon}
                      disabled={busy}
                      onChange={(event) => update(item.id, { icon: event.target.value })}
                    >
                      <option value="sparkles">默认工作图标</option>
                      <option value="">不显示图标</option>
                      {item.icon && item.icon !== "sparkles" ? (
                        <option value={item.icon}>保留已有图标</option>
                      ) : null}
                    </select>
                  )}
                </Field>
              </div>
              <Field label="提示词内容" hint="客户端会展示并预填这段中文内容，不会自动发送。">
                {(id) => (
                  <textarea
                    id={id}
                    className="input"
                    rows={4}
                    value={item.body}
                    disabled={busy}
                    required
                    onChange={(event) => update(item.id, { body: event.target.value })}
                  />
                )}
              </Field>
              {scheduled ? (
                <ScheduleFields
                  value={item.schedule}
                  onChange={(schedule) => update(item.id, { schedule })}
                  disabled={busy}
                />
              ) : null}
            </section>
          ))}
        </div>
        <button type="button" className="btn btn--dashed" disabled={busy} onClick={() => add()}>
          <Plus size={16} />
          添加提示词
        </button>
        <div className="dialog__actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            保存模板
          </button>
        </div>
      </form>
    </Dialog>
  );
}
