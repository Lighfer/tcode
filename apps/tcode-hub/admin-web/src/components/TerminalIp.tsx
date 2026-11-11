import { WarningFilled } from "./icons.js";
import { Tag, Tooltip } from "antd";
import { useIpUsers } from "../hooks/useIpUsers.js";
import { StatusTag } from "./StatusTag.js";

const SHARED_IP_HINT =
  "同一连接 IP 下登记了多台终端：可能是同一台机器的多个安装标识，也可能是 NAT 或虚拟桌面下的不同机器。";

/** 某个 IP 当前对应的人名标签：有人名每人一个标签，IP 为空、没有匹配或人员接口不可用时什么都不渲染。 */
export function IpUserTags({ ip }: { ip: string | null }) {
  const { users } = useIpUsers();
  const names = ip ? (users[ip] ?? []) : [];
  return (
    <>
      {names.map((name) => (
        <Tag key={name} variant="filled">
          {name}
        </Tag>
      ))}
    </>
  );
}

/** IP 与使用人：有人名显示标签，没有匹配则不渲染空标签；同一 IP 下有多台终端时给出提示标签。 */
export function TerminalIp({ ip, sharedCount }: { ip: string | null; sharedCount?: number }) {
  return (
    <span className="terminal-ip">
      <span className="mono">{ip ?? "未知 IP"}</span>
      <IpUserTags ip={ip} />
      {sharedCount ? (
        <span className="shared-ip-tag" title={SHARED_IP_HINT}>
          <StatusTag tone="warning">同 IP × {sharedCount}</StatusTag>
        </span>
      ) : null}
    </span>
  );
}

/** 列头：人员标签暂不可用时在标题旁给出警告，不打断页面其余内容。 */
export function IpUserHeader({ title = "IP 与使用人" }: { title?: string }) {
  const { available } = useIpUsers();
  if (available) return <>{title}</>;
  return (
    <span>
      {title}
      <Tooltip
        title="当前人员标签暂不可用，IP 与其他功能仍可正常查看；刷新后会重新查询。"
        trigger={["hover", "focus"]}
      >
        <span
          tabIndex={0}
          role="img"
          aria-label="人员标签暂不可用"
          className="terminal-ip-header__warn"
        >
          <WarningFilled />
        </span>
      </Tooltip>
    </span>
  );
}
