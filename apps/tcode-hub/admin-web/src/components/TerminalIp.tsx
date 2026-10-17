import { createContext, useContext, useEffect, type ReactNode } from "react";
import { api } from "../api/endpoints.js";
import { useAsync } from "../hooks/useAsync.js";
import { Notice, Pill } from "./ui.js";

const IpUsersContext = createContext({
  users: {} as Record<string, string[]>,
  available: true,
  reload: () => {},
});
export function IpUsersProvider({ route, children }: { route: string; children: ReactNode }) {
  const state = useAsync(api.ipUsers);
  useEffect(() => {
    state.reload();
    const timer = setInterval(state.reload, 10_000);
    return () => clearInterval(timer);
  }, [route, state.reload]);
  const available = !state.error && (state.data?.available ?? true);
  const users = available ? (state.data?.users ?? {}) : {};
  return (
    <IpUsersContext.Provider value={{ users, available, reload: state.reload }}>
      {children}
    </IpUsersContext.Provider>
  );
}
export const useIpUsers = () => useContext(IpUsersContext);
export function IpUserStatus() {
  return useIpUsers().available ? null : (
    <Notice>当前人员标签暂不可用，IP 与其他功能仍可正常查看；刷新后会重新查询。</Notice>
  );
}
export function TerminalIp({ ip }: { ip: string | null }) {
  const { users } = useIpUsers();
  return (
    <span className="terminal-ip">
      <span className="mono">{ip ?? "未知 IP"}</span>
      {(ip ? (users[ip] ?? []) : []).map((name) => (
        <Pill key={name}>{name}</Pill>
      ))}
    </span>
  );
}
