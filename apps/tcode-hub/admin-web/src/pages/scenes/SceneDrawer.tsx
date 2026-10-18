import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlusOutlined,
} from "../../components/icons.js";
import { App, Button, Input, Select } from "antd";
import { useState } from "react";
import { api } from "../../api/endpoints.js";
import type { SceneEntry } from "../../api/types.js";
import { Field } from "../../components/Field.js";
import { FormDrawer } from "../../components/FormDrawer.js";
import { useAction } from "../../hooks/useAction.js";
import { newMessageRequestId } from "../../lib/messageForm.js";
import {
  buildSceneForm,
  readSceneForm,
  type ScenePromptForm,
} from "../../lib/sceneBusinessForm.js";
import { createSceneDraft } from "../../lib/visualDrafts.js";
import { ScheduleFields } from "./ScheduleFields.js";

export interface SceneDraft {
  /** 编辑起点：已有模板集，或用途对应的初始草稿。 */
  scene: SceneEntry;
  /** 已保存的模板集；`null` 表示首次创建。 */
  previous: SceneEntry | null;
}

interface PromptCardProps {
  item: ScenePromptForm;
  index: number;
  count: number;
  scheduled: boolean;
  onUpdate: (partial: Partial<ScenePromptForm>) => void;
  onMove: (delta: number) => void;
  onCopy: () => void;
  onRemove: () => void;
}

function PromptCard({
  item,
  index,
  count,
  scheduled,
  onUpdate,
  onMove,
  onCopy,
  onRemove,
}: PromptCardProps) {
  const number = index + 1;
  return (
    <section className="editor-card" aria-label={`提示词 ${number}`}>
      <div className="editor-card__header">
        <strong>提示词 {number}</strong>
        <div className="editor-card__actions">
          <Button
            type="text"
            size="small"
            icon={<ArrowUpOutlined />}
            aria-label={`上移提示词 ${number}`}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          />
          <Button
            type="text"
            size="small"
            icon={<ArrowDownOutlined />}
            aria-label={`下移提示词 ${number}`}
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          />
          <Button
            type="text"
            size="small"
            icon={<CopyOutlined />}
            aria-label={`复制提示词 ${number}`}
            onClick={onCopy}
          />
          <Button
            type="text"
            size="small"
            danger
            icon={<DeleteOutlined />}
            aria-label={`删除提示词 ${number}`}
            onClick={onRemove}
          />
        </div>
      </div>
      <div className="form-grid">
        <Field label="卡片标题" required extra="用户在客户端看到的名称。">
          {(id) => (
            <Input
              id={id}
              value={item.title}
              onChange={(event) => onUpdate({ title: event.target.value })}
            />
          )}
        </Field>
        <Field label="卡片图标">
          {(id) => (
            <Select
              id={id}
              value={item.icon}
              options={[
                { value: "sparkles", label: "默认工作图标" },
                { value: "", label: "不显示图标" },
                ...(item.icon && item.icon !== "sparkles"
                  ? [{ value: item.icon, label: "保留已有图标" }]
                  : []),
              ]}
              onChange={(icon) => onUpdate({ icon })}
            />
          )}
        </Field>
      </div>
      <Field label="提示词内容" required extra="客户端会展示并预填这段中文内容，不会自动发送。">
        {(id) => (
          <Input.TextArea
            id={id}
            rows={4}
            value={item.body}
            onChange={(event) => onUpdate({ body: event.target.value })}
          />
        )}
      </Field>
      {scheduled ? (
        <ScheduleFields value={item.schedule} onChange={(schedule) => onUpdate({ schedule })} />
      ) : null}
    </section>
  );
}

interface SceneFormProps {
  draft: SceneDraft;
  onClose: () => void;
  onSaved: () => void;
}

function SceneForm({ draft, onClose, onSaved }: SceneFormProps) {
  const { message } = App.useApp();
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

  const submit = async () => {
    let scene: SceneEntry;
    try {
      scene = buildSceneForm(form);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "请检查模板内容");
      return;
    }
    const saved = await run(
      () =>
        api.saveScene({
          scene,
          previous: draft.previous
            ? { namespace: draft.previous.namespace, scene: draft.previous.scene }
            : null,
          expectedUpdatedAt: draft.previous?.updated_at ?? null,
        }),
      setProblem,
    );
    if (saved) {
      message.success("场景模板已保存");
      onSaved();
    }
  };

  return (
    <FormDrawer
      open
      size={640}
      title={scheduled ? "定时任务模板" : "首页提示词模板"}
      submitText="保存模板"
      saving={busy}
      error={problem}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <div className="editor-stack">
        {form.prompts.map((item, index) => (
          <PromptCard
            key={item.id}
            item={item}
            index={index}
            count={form.prompts.length}
            scheduled={scheduled}
            onUpdate={(partial) => update(item.id, partial)}
            onMove={(delta) => move(index, delta)}
            onCopy={() => add(item)}
            onRemove={() =>
              setForm((current) => ({
                ...current,
                prompts: current.prompts.filter((prompt) => prompt.id !== item.id),
              }))
            }
          />
        ))}
      </div>
      <Button type="dashed" block icon={<PlusOutlined />} disabled={busy} onClick={() => add()}>
        添加提示词
      </Button>
    </FormDrawer>
  );
}

/** 场景模板集的编辑抽屉；每次打开以新的草稿开始，同一模板集重新打开时重建表单。 */
export function SceneDrawer({
  draft,
  onClose,
  onSaved,
}: {
  draft: SceneDraft | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return draft ? (
    <SceneForm
      key={
        draft.previous
          ? `${draft.previous.namespace}/${draft.previous.scene}`
          : `new-${draft.scene.scene}`
      }
      draft={draft}
      onClose={onClose}
      onSaved={onSaved}
    />
  ) : null;
}
