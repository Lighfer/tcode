import { useMemo } from "react";
import { buildRemoteWorkspaceIdentity, getRemoteWorkspaceHostIdentity } from "@tcode/shared";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { createRemoteTargetFromSnapshot } from "@/lib/remoteWorkspaceHistory.js";
import type { ProjectSource } from "./contract.js";

/** 从现有 attachment 枚举服务，不建立连接，也不以相同路径合并两台 Host。 */
export function useProjectSources(): ProjectSource[] {
  const services = useBaseWorkspaceServices();
  const { settings } = useSettings();
  const sessions = useRemoteWorkspaceSessionStore((state) => state.sessionsById);
  const baseHostIdentity = useRemoteWorkspaceSessionStore((state) => state.baseHostIdentity);
  const bindings = useRemoteWorkspaceSessionStore((state) => state.sessionIdByWorkspaceIdentity);
  return useMemo(() => {
    const sources = new Map<string, ProjectSource>();
    const rootsForHost = (key: string) => {
      return (settings?.lastWorkspaceSession ?? []).flatMap((entry) => {
        if (entry.kind !== "remote") return [];
        const entryIdentity =
          entry.workspaceIdentity?.trim() ||
          buildRemoteWorkspaceIdentity(
            entry.workspacePath,
            createRemoteTargetFromSnapshot(entry.target, {
              password: null,
              privateKeyPassphrase: null,
            }),
          );
        return getRemoteWorkspaceHostIdentity(entryIdentity) === key ? [entry.workspacePath] : [];
      });
    };
    const baseKey = baseHostIdentity ?? "local";
    sources.set(baseKey, {
      key: baseKey,
      label: baseHostIdentity ?? "",
      services,
      retainedRoots: baseHostIdentity ? rootsForHost(baseHostIdentity) : [],
    });
    // 设置加载完成前不进行远端一次性迁移，避免只迁移到一个尚未完整恢复的目录子集。
    if (!settings) return [...sources.values()];
    for (const [identity, sessionId] of Object.entries(bindings)) {
      const key = getRemoteWorkspaceHostIdentity(identity);
      const session = sessions[sessionId];
      if (!key || !session || sources.has(key)) continue;
      const target = session.target;
      const retainedRoots = rootsForHost(key);
      sources.set(key, {
        key,
        services: session.services,
        remoteSessionId: sessionId,
        target,
        retainedRoots,
        label:
          target?.kind === "ssh"
            ? target.host
            : target?.kind === "wsl"
              ? target.distro || "WSL"
              : target?.kind === "docker"
                ? target.container
                : key,
      });
    }
    return [...sources.values()];
  }, [baseHostIdentity, bindings, services, sessions, settings]);
}
