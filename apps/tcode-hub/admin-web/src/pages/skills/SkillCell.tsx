import { Tag } from "antd";

/** 技能名称、版本与说明合并成一格，列表里一眼能认出是哪个技能。 */
export function SkillCell({
  name,
  version,
  description,
}: {
  name: string;
  version: string;
  description: string;
}) {
  return (
    <div className="skill-cell">
      <div className="skill-cell__title">
        <strong className="wrap-anywhere">{name}</strong>
        <Tag variant="filled">{version}</Tag>
      </div>
      <div className="muted clamp-2" title={description}>
        {description}
      </div>
    </div>
  );
}
