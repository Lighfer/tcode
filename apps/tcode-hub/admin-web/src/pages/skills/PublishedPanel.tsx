import { App, Button, Table } from "antd";
import type { TableColumnsType } from "antd";
import type { HubSkillListing } from "@tcode/shared/hub-skills";
import { api } from "../../api/endpoints.js";
import { useConfirm } from "../../components/ConfirmProvider.js";
import { EmptyState } from "../../components/DataState.js";
import { Panel } from "../../components/Panel.js";
import { formatBytes, formatDateTime } from "../../lib/format.js";
import { SkillCell } from "./SkillCell.js";

interface PublishedPanelProps {
  skills: readonly HubSkillListing[];
  onChanged: () => void;
}

/** 已发布技能：终端可从 Hub 安装；下架只影响市场展示，已安装内容保留。 */
export function PublishedPanel({ skills, onChanged }: PublishedPanelProps) {
  const { message } = App.useApp();
  const confirm = useConfirm();

  const remove = (skill: HubSkillListing) =>
    confirm({
      title: "下架技能",
      content: `“${skill.name}”将不再出现在客户端技能市场；终端已经安装的内容会保留。`,
      okText: "下架技能",
      danger: true,
      onConfirm: async () => {
        await api.removeSkill(skill.id);
        message.success("技能已下架");
        onChanged();
      },
    });

  const columns: TableColumnsType<HubSkillListing> = [
    {
      title: "技能",
      key: "skill",
      render: (_, skill) => (
        <SkillCell name={skill.name} version={skill.version} description={skill.description} />
      ),
    },
    {
      title: "大小",
      dataIndex: "size",
      width: 80,
      render: (size: number) => <span className="numeric">{formatBytes(size)}</span>,
    },
    {
      title: "发布时间",
      dataIndex: "publishedAt",
      width: 164,
      render: (publishedAt: number) => (
        <span className="numeric">{formatDateTime(publishedAt)}</span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 90,
      render: (_, skill) => (
        <Button
          type="link"
          size="small"
          danger
          aria-label={`下架 ${skill.name}`}
          onClick={() => remove(skill)}
        >
          下架
        </Button>
      ),
    },
  ];

  return (
    <Panel flush title={`已发布技能 · ${skills.length} 个`}>
      <Table<HubSkillListing>
        rowKey="sha256"
        size="small"
        columns={columns}
        dataSource={[...skills]}
        pagination={false}
        tableLayout="fixed"
        scroll={{ x: 600 }}
        locale={{ emptyText: <EmptyState title="尚未发布技能。" /> }}
      />
    </Panel>
  );
}
