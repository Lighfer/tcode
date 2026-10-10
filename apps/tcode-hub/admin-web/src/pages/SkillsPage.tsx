import { PageFrame } from "../components/PageFrame.js";
import { useEffect, useState } from "react";
import { api } from "../api/endpoints.js";
import { useAsync } from "../hooks/useAsync.js";
import { FilePicker, Notice, Pill } from "../components/ui.js";

export function SkillsPage() {
  const state = useAsync(api.skills);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const preparing = state.data?.jobs.some((job) => job.status === "preparing") ?? false;
  useEffect(() => {
    if (!preparing) return;
    const timer = setInterval(state.reload, 2000);
    return () => clearInterval(timer);
  }, [preparing, state.reload]);
  const act = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      state.reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败");
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageFrame
      title="技能市场"
      subtitle="集中准备技能与依赖，Windows x64 终端通过 Hub 离线安装。"
      actions={
        <button className="btn" onClick={state.reload} disabled={busy}>
          刷新
        </button>
      }
    >
      {error || state.error ? (
        <Notice tone="danger">
          <span role="alert">
            {error || String(state.error instanceof Error ? state.error.message : state.error)}
          </span>
        </Notice>
      ) : null}
      {state.loading && !state.data ? <p role="status">正在加载技能市场…</p> : null}
      <section className="setting-card">
        <h2>官方技能来源</h2>
        <p className="muted">
          准备操作由 Hub 下载原始文件和运行环境，不修改技能源码；准备期间已发布版本继续可用。
        </p>
        <div
          className="grid"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}
        >
          {state.data?.sources.map((source) => {
            const job = state.data?.jobs.find((item) => item.id === source.id);
            return (
              <article className="setting-card" key={source.id}>
                <h3>{source.name}</h3>
                <p>{source.description}</p>
                <p className="muted">{source.runtime} · Windows x64</p>
                <p className="muted">来源：{source.repository}</p>
                <button
                  className="btn btn--primary"
                  disabled={busy || job?.status === "preparing"}
                  onClick={() => void act(() => api.prepareSkill(source.id))}
                >
                  {job?.status === "preparing" ? "正在准备…" : "准备上游最新版本"}
                </button>
                {job ? <p role="status">{job.error ?? job.stage}</p> : null}
              </article>
            );
          })}
        </div>
      </section>
      <section className="setting-card">
        <h2>待发布版本</h2>
        <p className="muted">在隔离终端完成离线运行验证后发布。终端不会执行联网安装。</p>
        {!state.data?.drafts.length ? (
          <p>暂时没有待发布版本，请准备官方技能或上传自定义离线包。</p>
        ) : null}
        {state.data?.drafts.map((draft) => (
          <article className="setting-card" key={draft.sha256}>
            <div className="row row--wrap">
              <h3>{draft.name}</h3>
              <Pill>{draft.version}</Pill>
            </div>
            <p>{draft.description}</p>
            <p className="muted">
              包含：
              {draft.dependencies.map((dep) => `${dep.name} ${dep.version}`).join("、") ||
                "无需额外依赖"}{" "}
              · {(draft.size / 1048576).toFixed(1)} MB
            </p>
            <p className="muted">来源提交：{draft.source.commit.slice(0, 12)}</p>
            <div className="row row--wrap">
              <a
                className="btn"
                href={`/admin/api/skills/${draft.id}/draft/${draft.sha256}`}
                download={`${draft.id}-${draft.version}.tcode-skill`}
              >
                下载验证包
              </a>
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(verified[draft.sha256])}
                  onChange={(event) =>
                    setVerified({ ...verified, [draft.sha256]: event.target.checked })
                  }
                />{" "}
                已完成 Windows x64 离线运行验证
              </label>
              <button
                className="btn btn--primary"
                disabled={busy || !verified[draft.sha256]}
                onClick={() => void act(() => api.publishSkill(draft.id, draft.sha256))}
              >
                发布到终端
              </button>
            </div>
          </article>
        ))}
      </section>
      <section className="setting-card">
        <h2>已发布技能</h2>
        {!state.data?.skills.length ? <p>尚未发布技能。</p> : null}
        {state.data?.skills.map((skill) => (
          <article className="setting-card" key={skill.id}>
            <div className="row row--wrap">
              <h3>{skill.name}</h3>
              <Pill tone="success">已发布 · {skill.version}</Pill>
            </div>
            <p>{skill.description}</p>
            <button
              className="btn"
              disabled={busy}
              onClick={() => void act(() => api.removeSkill(skill.id))}
            >
              下架（保留已安装内容）
            </button>
          </article>
        ))}
      </section>
      <section className="setting-card">
        <h2>上传其他技能</h2>
        <p className="muted">
          上传准备好的 .tcode-skill 包，包含原始技能、固定版本和完整依赖。npm / Python
          依赖应在准备时通过内网仓库获取。
        </p>
        <FilePicker file={file} accept=".tcode-skill" disabled={busy} onChange={setFile} />
        <button
          className="btn"
          disabled={busy || !file}
          onClick={() =>
            void act(async () => {
              if (file) {
                await api.uploadSkill(file, setProgress);
                setFile(null);
              }
            })
          }
        >
          上传离线包
        </button>
        {busy && progress > 0 ? <p role="status">上传 {Math.round(progress * 100)}%</p> : null}
      </section>
    </PageFrame>
  );
}
