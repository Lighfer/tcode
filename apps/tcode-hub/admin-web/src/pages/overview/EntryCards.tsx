import type { HubOverview, SkillsView } from "../../api/types.js";
import { navIcon, pageTitle } from "../../components/shell/navigation.js";
import type { AsyncState } from "../../hooks/useAsync.js";
import type { RouteId } from "../../routes.js";

interface EntryStatus {
  readonly text: string;
  /** 尚未配置或未发布，用警告色提醒。 */
  readonly warn?: boolean;
}

/** 数据块没读到时的状态文字。 */
function pending(state: AsyncState<unknown>): EntryStatus {
  return {
    text: state.error !== undefined ? "读取失败" : "加载中…",
    warn: state.error !== undefined,
  };
}

function countStatus(count: number, filled: string, empty: string): EntryStatus {
  return count > 0 ? { text: filled } : { text: empty, warn: true };
}

function skillsStatus(skills: SkillsView): EntryStatus {
  const published = skills.skills.length;
  const drafts = skills.drafts.length;
  if (published === 0 && drafts === 0) return { text: "暂无技能" };
  return { text: drafts > 0 ? `已发布 ${published} · 待发布 ${drafts}` : `已发布 ${published}` };
}

function entryStatuses(
  overview: AsyncState<HubOverview>,
  skills: AsyncState<SkillsView>,
): readonly (readonly [RouteId, EntryStatus])[] {
  const fromOverview = (build: (data: HubOverview) => EntryStatus): EntryStatus =>
    overview.data ? build(overview.data) : pending(overview);
  return [
    [
      "presets",
      fromOverview(({ counts }) =>
        countStatus(counts.providerPresets, `${counts.providerPresets} 个配置`, "尚未配置"),
      ),
    ],
    ["scenes", fromOverview(({ counts }) => ({ text: `${counts.scenes} 个场景` }))],
    ["plugins", fromOverview(({ counts }) => ({ text: `${counts.plugins} 个已发布插件` }))],
    ["skills", skills.data ? skillsStatus(skills.data) : pending(skills)],
    ["shares", fromOverview(({ counts }) => ({ text: `${counts.shares} 条会话分享` }))],
    [
      "updates",
      fromOverview(({ updateMetadataFiles: files }) =>
        countStatus(files.length, `已发布 ${files.length} 个索引`, "未发布"),
      ),
    ],
  ];
}

interface EntryCardsProps {
  overview: AsyncState<HubOverview>;
  skills: AsyncState<SkillsView>;
  onNavigate: (route: RouteId) => void;
}

/** 内容与分发入口：每张卡写明数量或状态，整张可聚焦并跳转对应页面。 */
export function EntryCards({ overview, skills, onNavigate }: EntryCardsProps) {
  return (
    <nav className="entry-grid" aria-label="内容与分发入口">
      {entryStatuses(overview, skills).map(([route, status]) => (
        <button key={route} type="button" className="entry-card" onClick={() => onNavigate(route)}>
          <span className="entry-card__icon">{navIcon(route)}</span>
          <span className="entry-card__text">
            <span className="entry-card__title">{pageTitle(route)}</span>
            <span
              className={
                status.warn ? "entry-card__status entry-card__status--warn" : "entry-card__status"
              }
            >
              {status.text}
            </span>
          </span>
        </button>
      ))}
    </nav>
  );
}
