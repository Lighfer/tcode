import { Button, Table } from "antd";
import type { TableColumnsType } from "antd";
import type { SceneEntry } from "../../api/types.js";
import { EmptyState } from "../../components/DataState.js";
import { InfoTip } from "../../components/InfoTip.js";
import { Panel } from "../../components/Panel.js";
import { formatDateTime } from "../../lib/format.js";
import {
  describeSchedule,
  readSceneForm,
  type ScenePromptForm,
} from "../../lib/sceneBusinessForm.js";

export type SceneKind = "draft-suggestion" | "scheduled-task";

interface ScenePanelProps {
  kind: SceneKind;
  title: string;
  description: string;
  /** 已保存的模板集；尚未创建时为 `undefined`。 */
  scene: SceneEntry | undefined;
  onEdit: () => void;
  onRemove: () => void;
}

function promptColumns(kind: SceneKind): TableColumnsType<ScenePromptForm> {
  return [
    {
      title: "标题",
      dataIndex: "title",
      width: 200,
      render: (title: string) => <span className="wrap-anywhere">{title}</span>,
    },
    {
      title: "提示词内容",
      dataIndex: "body",
      render: (body: string) => (
        <span className="clamp-2" title={body}>
          {body}
        </span>
      ),
    },
    ...(kind === "scheduled-task"
      ? [
          {
            title: "执行时间",
            key: "schedule",
            width: 180,
            render: (_: unknown, prompt: ScenePromptForm) => describeSchedule(prompt.schedule),
          },
        ]
      : []),
  ];
}

/** 一种用途的模板集：提示词一览，编辑与删除作用于整个模板集。 */
export function ScenePanel({ kind, title, description, scene, onEdit, onRemove }: ScenePanelProps) {
  const prompts = scene ? readSceneForm(scene).prompts : [];
  return (
    <Panel
      flush
      title={
        <>
          {title}
          <InfoTip title={description} label={`${title}说明`} />
        </>
      }
      extra={
        scene ? (
          <>
            <span className="muted numeric">{prompts.length} 条提示词</span>
            <Button size="small" onClick={onEdit}>
              编辑
            </Button>
            <Button size="small" danger onClick={onRemove}>
              删除
            </Button>
          </>
        ) : undefined
      }
      footer={
        scene ? (
          <span className="muted">
            最近更新：
            {scene.updated_at === undefined ? "尚无记录" : formatDateTime(scene.updated_at)}
          </span>
        ) : undefined
      }
    >
      {scene ? (
        <Table<ScenePromptForm>
          rowKey="id"
          size="small"
          columns={promptColumns(kind)}
          dataSource={prompts}
          pagination={false}
          tableLayout="fixed"
          scroll={{ x: 720 }}
        />
      ) : (
        <EmptyState
          title={`还没有${title}。${description}`}
          action={
            <Button type="primary" onClick={onEdit}>
              创建{title}
            </Button>
          }
        />
      )}
    </Panel>
  );
}
