import {
  ArrowRight,
  Blocks,
  CheckCircle2,
  FileText,
  MessagesSquare,
  Monitor,
  Server,
  Settings2,
} from "lucide-react";
import { api } from "../api/endpoints.js";
import type { HubOverview } from "../api/types.js";
import { PageFrame } from "../components/PageFrame.js";
import { RefreshButton } from "../components/RefreshButton.js";
import { AsyncView, Pill } from "../components/ui.js";
import { useAsync } from "../hooks/useAsync.js";
import { formatBytes, formatDuration } from "../lib/format.js";
import type { RouteId } from "../routes.js";

const QUICK_ACTIONS = [
  {
    route: "presets",
    title: "配置模型服务",
    description: "登记接口、选择模型，统一下发到所有客户端。",
    icon: Settings2,
  },
  {
    route: "scenes",
    title: "准备场景模板",
    description: "设置首页提示词和定时任务，减少重复输入。",
    icon: FileText,
  },
  {
    route: "plugins",
    title: "发布插件",
    description: "上传离线包，或开启官方镜像让 Hub 代为下载。",
    icon: Blocks,
  },
  {
    route: "messages",
    title: "发送终端消息",
    description: "通知指定终端或所有已登记终端，并查看接收进度。",
    icon: MessagesSquare,
  },
] as const;

function OverviewBody({
  overview,
  onNavigate,
}: {
  overview: HubOverview;
  onNavigate: (route: RouteId) => void;
}) {
  const stats = [
    {
      route: "presets",
      label: "模型配置",
      value: overview.counts.providerPresets,
      note: "统一维护连接与可用模型",
    },
    {
      route: "scenes",
      label: "场景模板",
      value: overview.counts.scenes,
      note: "首页提示词与定时任务",
    },
    {
      route: "plugins",
      label: "已发布插件",
      value: overview.counts.plugins,
      note: "客户端从 Hub 下载",
    },
    { route: "shares", label: "会话分享", value: overview.counts.shares, note: "管理访问与有效期" },
  ] as const;
  return (
    <>
      <section className="service-banner">
        <div className="service-banner__icon">
          <Server size={24} />
        </div>
        <div className="service-banner__body">
          <h2>Hub 正常运行</h2>
          <p>
            已运行 {formatDuration(overview.runtime.uptimeSeconds)} · 单次上传上限{" "}
            {formatBytes(overview.maxUploadBytes)}
          </p>
        </div>
        <Pill tone="success">
          <CheckCircle2 size={13} /> 服务可用
        </Pill>
      </section>
      <div className="metric-grid">
        {stats.map((stat) => (
          <button
            type="button"
            key={stat.route}
            className="metric-card"
            onClick={() => onNavigate(stat.route)}
          >
            <span>{stat.label}</span>
            <strong>{stat.value}</strong>
            <small>{stat.note}</small>
            <ArrowRight size={16} />
          </button>
        ))}
      </div>
      <section className="content-section">
        <div className="section-heading">
          <h2>开始管理</h2>
          <span>先配置模型，再准备内容与终端通知</span>
        </div>
        <div className="grid grid--2">
          {QUICK_ACTIONS.map(({ route, title, description, icon: Icon }) => (
            <button
              type="button"
              key={route}
              className="quick-action"
              onClick={() => onNavigate(route)}
            >
              <span className="purpose-card__icon">
                <Icon size={22} />
              </span>
              <span>
                <strong>{title}</strong>
                <small>{description}</small>
              </span>
              <ArrowRight size={16} />
            </button>
          ))}
        </div>
      </section>
      <div className="grid grid--2">
        <section className="setting-card">
          <div className="section-heading">
            <h2>内容分发状态</h2>
          </div>
          <ul className="status-list">
            <li>
              <span>自动更新索引</span>
              <Pill tone={overview.updateMetadataFiles.length ? "success" : undefined}>
                {overview.updateMetadataFiles.length ? "已准备" : "尚未上传"}
              </Pill>
            </li>
            <li>
              <span>分享查看页</span>
              <Pill tone={overview.landingPageDeployed ? "success" : undefined}>
                {overview.landingPageDeployed ? "已部署" : "尚未部署"}
              </Pill>
            </li>
          </ul>
          <div className="row row--wrap">
            <button type="button" className="btn" onClick={() => onNavigate("updates")}>
              管理更新文件
            </button>
          </div>
        </section>
        <section className="setting-card">
          <div className="setting-card__header">
            <span className="purpose-card__icon">
              <Monitor size={22} />
            </span>
            <div>
              <h2>终端与同步</h2>
              <p>
                模型配置固定下发到已连接的客户端，在线客户端在 30
                秒内同步；终端页可查看实际同步状态。
              </p>
            </div>
          </div>
          <p className="field__hint">Hub 暂时不可达时，客户端使用已保存的配置继续工作。</p>
          <div className="setting-card__actions">
            <button type="button" className="btn" onClick={() => onNavigate("terminals")}>
              查看终端
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("config")}>
              客户端配置
            </button>
          </div>
        </section>
      </div>
      <details className="setting-card legacy-details">
        <summary>运行详情</summary>
        <dl className="kv">
          <dt>数据目录</dt>
          <dd className="mono">{overview.dataDir}</dd>
          <dt>静态文件目录</dt>
          <dd className="mono">{overview.staticDir}</dd>
          <dt>数据库</dt>
          <dd className="mono">{overview.database.path}</dd>
          <dt>数据库结构版本</dt>
          <dd>{overview.database.schemaVersion}</dd>
          <dt>Node 版本</dt>
          <dd>{overview.runtime.nodeVersion}</dd>
          <dt>公开访问地址</dt>
          <dd className="mono">{overview.publicUrl ?? "未设置"}</dd>
          <dt>更新索引文件</dt>
          <dd className="mono">{overview.updateMetadataFiles.join("、") || "尚未上传"}</dd>
        </dl>
      </details>
    </>
  );
}
export function OverviewPage({ onNavigate }: { onNavigate: (route: RouteId) => void }) {
  const state = useAsync(api.overview);
  return (
    <PageFrame
      title="概览"
      subtitle="查看服务和内容分发状态，快速进入常用管理流程。"
      actions={<RefreshButton loading={state.loading} onClick={state.reload} />}
    >
      <AsyncView state={state}>
        {(overview) => <OverviewBody overview={overview} onNavigate={onNavigate} />}
      </AsyncView>
    </PageFrame>
  );
}
