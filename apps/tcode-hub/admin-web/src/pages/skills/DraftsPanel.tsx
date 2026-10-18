import { App, Button, Table } from "antd";
import type { TableColumnsType } from "antd";
import type { HubSkillListing } from "@tcode/shared/hub-skills";
import { api } from "../../api/endpoints.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { EmptyState } from "../../components/DataState.js";
import { Panel } from "../../components/Panel.js";
import { RowActions } from "../../components/Toolbar.js";
import { formatBytes } from "../../lib/format.js";
import { SkillCell } from "./SkillCell.js";

interface DraftsPanelProps {
  drafts: readonly HubSkillListing[];
  onChanged: () => void;
}

const dependencyText = (draft: HubSkillListing) =>
  draft.dependencies.map((dependency) => `${dependency.name} ${dependency.version}`).join("、") ||
  "无需额外依赖";

/** 待发布版本：先下载到隔离终端验证，再在确认框里声明已验证并发布。 */
export function DraftsPanel({ drafts, onChanged }: DraftsPanelProps) {
  const { message } = App.useApp();
  const confirm = useConfirm();

  const publish = (draft: HubSkillListing) =>
    confirm({
      title: "发布到终端",
      content: `“${draft.name}” ${draft.version} 发布后，Windows x64 终端可通过 Hub 离线安装；终端不会执行联网安装。`,
      okText: "发布到终端",
      acknowledgement: "已完成 Windows x64 离线运行验证",
      onConfirm: async () => {
        await api.publishSkill(draft.id, draft.sha256);
        message.success("技能已发布");
        onChanged();
      },
    });

  const columns: TableColumnsType<HubSkillListing> = [
    {
      title: "技能",
      key: "skill",
      render: (_, draft) => (
        <SkillCell name={draft.name} version={draft.version} description={draft.description} />
      ),
    },
    {
      title: "包含依赖",
      key: "dependencies",
      width: 200,
      render: (_, draft) => (
        <span className="clamp-2 wrap-anywhere" title={dependencyText(draft)}>
          {dependencyText(draft)}
        </span>
      ),
    },
    {
      title: "大小",
      dataIndex: "size",
      width: 80,
      render: (size: number) => <span className="numeric">{formatBytes(size)}</span>,
    },
    {
      title: "来源提交",
      key: "commit",
      width: 120,
      render: (_, draft) => <span className="mono">{draft.source.commit.slice(0, 12)}</span>,
    },
    {
      title: "操作",
      key: "actions",
      width: 190,
      render: (_, draft) => (
        <RowActions>
          <Button
            type="link"
            size="small"
            href={`/admin/api/skills/${draft.id}/draft/${draft.sha256}`}
            download={`${draft.id}-${draft.version}.tcode-skill`}
            aria-label={`下载验证包 ${draft.name}`}
          >
            下载验证包
          </Button>
          <Button
            type="primary"
            size="small"
            aria-label={`发布到终端 ${draft.name}`}
            onClick={() => publish(draft)}
          >
            发布到终端
          </Button>
        </RowActions>
      ),
    },
  ];

  return (
    <Panel
      flush
      title={`待发布版本 · ${drafts.length} 个`}
      footer={
        <span className="muted">在隔离终端完成离线运行验证后发布。终端不会执行联网安装。</span>
      }
    >
      <Table<HubSkillListing>
        rowKey="sha256"
        size="small"
        columns={columns}
        dataSource={[...drafts]}
        pagination={false}
        tableLayout="fixed"
        scroll={{ x: 800 }}
        locale={{
          emptyText: <EmptyState title="暂时没有待发布版本，请准备官方技能或上传自定义离线包。" />,
        }}
      />
    </Panel>
  );
}
