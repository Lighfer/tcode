import { InfoTip } from "../../components/InfoTip.js";
import { IpUserHeader, IpUserTags } from "../../components/TerminalIp.js";

const PUBLISHER_TIP =
  "标识前缀（前 8 位）用于区分来源。人名按发布时的连接 IP 对照当前使用人，不代表发布当时的人；历史分享、IP 无匹配或人员接口不可用时不显示。";

/**
 * 分享列表的发布者：标识前缀用于区分来源，其后是发布者 IP 当前对应的人名标签。
 * 历史分享没有 IP、IP 没有匹配或人员接口不可用时只显示标识前缀，不渲染空标签。
 */
export function PublisherCell({
  ownerPrefix,
  publisherIp,
}: {
  ownerPrefix: string;
  publisherIp: string | null;
}) {
  return (
    <span className="terminal-ip">
      <span className="mono">{ownerPrefix}</span>
      <IpUserTags ip={publisherIp} />
    </span>
  );
}

/**
 * 发布者列头：口径说明放在问号提示里；人员标签暂不可用时沿用其他页面的警告图标，
 * 让管理员知道「没有人名」是接口不可用，而不是该分享没有发布者。
 */
export function PublisherHeader() {
  return (
    <span className="column-title-tip">
      <IpUserHeader title="发布者" />
      <InfoTip title={PUBLISHER_TIP} label="发布者说明" />
    </span>
  );
}
