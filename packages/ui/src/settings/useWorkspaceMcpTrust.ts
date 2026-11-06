import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IMcpSyncService } from "@tcode/services";
import type { TCodeMcpServer } from "@tcode/shared";
import { toast } from "@/components/ui/toast.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";

/** 只拥有当前审核交互；声明、信任和连接状态均由目标 Agent 返回。 */
export function useWorkspaceMcpTrust(input: {
  workspacePath?: string | null;
  workspaceIdentity?: string;
  service: Pick<IMcpSyncService, "setWorkspaceMcpTrust">;
  refresh: () => Promise<unknown> | unknown;
}) {
  const { intl } = useTCodeIntl();
  const confirm = useConfirmDialog();
  const workspaceKey = input.workspaceIdentity?.trim() || input.workspacePath || "";
  const target = useMemo(
    () => ({ workspaceKey, service: input.service }),
    [workspaceKey, input.service],
  );
  const currentTarget = useRef(target);
  currentTarget.current = target;
  const operation = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<{ target: typeof target; serverId: string } | null>(null);

  useEffect(
    () => () => {
      // 同路径也可能换 Host 代理；旧确认和迟到响应不能流入新的目标服务。
      operation.current?.abort();
      operation.current = null;
    },
    [target],
  );

  const setTrust = useCallback(
    async (server: TCodeMcpServer) => {
      const review = server.workspaceTrust;
      const decide = input.service.setWorkspaceMcpTrust;
      if (
        !input.workspacePath ||
        server.scope !== "workspace" ||
        !review ||
        !decide ||
        operation.current
      )
        return;
      const controller = new AbortController();
      operation.current = controller;
      setPending({ target, serverId: server.id });
      const isCurrent = () => !controller.signal.aborted && currentTarget.current === target;
      const trusted = !review.trusted;
      try {
        const confirmed = await confirm(
          {
            title: intl.formatMessage({
              id: trusted ? "settings.mcp.trust.confirmTitle" : "settings.mcp.trust.revokeTitle",
            }),
            description: `${intl.formatMessage({ id: "settings.mcp.trust.reviewDescription" })}\n${review.sourcePaths.join("\n")}`,
            codeBlock: { code: review.display, language: "json" },
            scrollableDescription: true,
            intent: "workspace-mcp-trust",
            confirmLabel: intl.formatMessage({
              id: trusted ? "settings.mcp.trust.approve" : "settings.mcp.trust.revoke",
            }),
            ...(trusted ? {} : { confirmVariant: "destructive" as const }),
          },
          controller.signal,
        );
        if (!confirmed || !isCurrent()) return;
        const result = await decide({
          workspacePath: input.workspacePath,
          ...(input.workspaceIdentity ? { workspaceIdentity: input.workspaceIdentity } : {}),
          serverName: server.name,
          declarationDigest: review.declarationDigest,
          trusted,
        });
        if (!isCurrent()) return;
        if (!result.accepted) {
          toast(
            intl.formatMessage({
              id:
                result.reasonCode === "workspace_mcp_declaration_changed"
                  ? "settings.mcp.trust.declarationChanged"
                  : "settings.mcp.trust.unavailable",
            }),
          );
          return;
        }
        // 授权不会乐观改列表或主动连接；刷新只读取 Agent 当前事实。
        await input.refresh();
      } catch (cause) {
        if (isCurrent()) {
          logger.error("[workspace-mcp-trust] 工作区 MCP 信任审核失败", { cause });
          toast(intl.formatMessage({ id: "settings.mcp.trust.failed" }));
        }
      } finally {
        if (operation.current === controller) {
          operation.current = null;
          setPending(null);
        }
      }
    },
    [
      confirm,
      input.refresh,
      input.service,
      input.workspaceIdentity,
      input.workspacePath,
      intl,
      target,
    ],
  );

  return {
    setTrust,
    changingTrustServerId: pending?.target === target ? pending.serverId : null,
    available: Boolean(input.service.setWorkspaceMcpTrust),
  };
}
