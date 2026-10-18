import { Button, Spin, Table } from "antd";
import type { TableColumnsType } from "antd";
import { api } from "../../api/endpoints.js";
import { Panel } from "../../components/Panel.js";
import { StatusTag, type StatusTone } from "../../components/StatusTag.js";
import { useAction } from "../../hooks/useAction.js";
import type { SkillsView } from "../../api/types.js";

type Source = SkillsView["sources"][number];
type Job = SkillsView["jobs"][number];

const JOB_TAGS: Readonly<Record<string, { tone: StatusTone; text: string }>> = {
  preparing: { tone: "info", text: "准备中" },
  ready: { tone: "success", text: "已准备" },
  failed: { tone: "error", text: "准备失败" },
};

function JobStatus({ job }: { job: Job | undefined }) {
  if (!job) return <span className="muted">尚未准备</span>;
  const tag = JOB_TAGS[job.status];
  return (
    <div className="job-status" role="status" aria-live="polite">
      {tag ? <StatusTag tone={tag.tone}>{tag.text}</StatusTag> : null}
      {job.status === "preparing" ? <Spin size="small" /> : null}
      <div className="muted wrap-anywhere">{job.error ?? job.stage}</div>
    </div>
  );
}

interface SourcesPanelProps {
  sources: readonly Source[];
  jobs: readonly Job[];
  onChanged: () => void;
}

/** 官方技能来源：由 Hub 下载原始文件与运行环境并生成离线包，准备期间页面轮询进度。 */
export function SourcesPanel({ sources, jobs, onChanged }: SourcesPanelProps) {
  const { busy, run } = useAction();

  const prepare = async (source: Source) => {
    if (await run(() => api.prepareSkill(source.id))) onChanged();
  };

  const columns: TableColumnsType<Source> = [
    {
      title: "技能来源",
      key: "name",
      width: 260,
      render: (_, source) => (
        <div className="skill-cell">
          <strong>{source.name}</strong>
          <div className="muted">{source.description}</div>
        </div>
      ),
    },
    {
      title: "运行环境",
      dataIndex: "runtime",
      width: 160,
      render: (runtime: string) => `${runtime} · Windows x64`,
    },
    {
      title: "来源仓库",
      dataIndex: "repository",
      render: (repository: string) => <span className="mono wrap-anywhere">{repository}</span>,
    },
    {
      title: "准备状态",
      key: "status",
      width: 200,
      render: (_, source) => <JobStatus job={jobs.find((job) => job.id === source.id)} />,
    },
    {
      title: "操作",
      key: "actions",
      width: 150,
      render: (_, source) => {
        const preparing = jobs.find((job) => job.id === source.id)?.status === "preparing";
        return (
          <Button
            type="primary"
            size="small"
            loading={preparing}
            disabled={busy}
            aria-label={`${preparing ? "正在准备" : "准备上游最新版本"} ${source.name}`}
            onClick={() => void prepare(source)}
          >
            {preparing ? "正在准备" : "准备上游最新版本"}
          </Button>
        );
      },
    },
  ];

  return (
    <Panel
      flush
      title="官方技能来源"
      footer={
        <span className="muted">
          准备操作由 Hub 下载原始文件和运行环境，不修改技能源码；准备期间已发布版本继续可用。
        </span>
      }
    >
      <Table<Source>
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={[...sources]}
        pagination={false}
        tableLayout="fixed"
        scroll={{ x: 960 }}
      />
    </Panel>
  );
}
