import { createHash } from "node:crypto";
import {
  EXTENSION_FULL_ACCESS_MODE,
  ExtensionError,
  type SessionResolveInteractionInput,
  type SessionResolveInteractionResult,
  type SessionSetPermissionModeInput,
  type SessionSetPermissionModeResult,
} from "@tcode/shared/extension-host";
import {
  PERMISSION_FULL_ACCESS_OPTION_ID,
  type CommandAck,
  type PendingInteraction,
} from "@tcode/shared/tcode-protocol-v4";
import type { AppSessionRef } from "@tcode/session-control/contracts";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { ITCodeAgentService } from "#src/tcode-agent/tcodeAgent.js";
import { withTrustedTCodeAgentV4Connection } from "#src/tcode-agent/tcodeAgentConnectionScope.js";
import {
  assertV4CommandAckOk,
  createHostCommandEnvelope,
  sendHostCasCommandV4,
} from "#src/tcode-agent/tcodeV4HostCommand.js";
import type { CapabilityCallContext } from "#src/extensions/capabilityTypes.js";
import type { PluginProjects } from "#src/extensions/pluginProjects.js";
import type { SessionInteractionsRead, SessionReads } from "#src/extensions/sessionReads.js";
import type { SessionAuditDetails, SessionsBackend } from "#src/extensions/sessionsBackend.js";

export type FullAccessState = "granted" | "not-declared" | "not-granted";

export interface SessionControlsDeps {
  agent: ITCodeAgentService | undefined;
  reads: SessionReads;
  sessions: SessionsBackend;
  pluginProjects: Pick<PluginProjects, "projectIds">;
  fullAccess(pluginId: string): FullAccessState;
  logger: Pick<ServiceLogger, "info" | "warn">;
}

export interface SessionControls {
  assertScope(pluginId: string, session: AppSessionRef): Promise<void>;
  assertFullAccess(pluginId: string): void;
  resolveInteraction(
    call: CapabilityCallContext,
    input: SessionResolveInteractionInput,
  ): Promise<SessionResolveInteractionResult>;
  setPermissionMode(
    call: CapabilityCallContext,
    input: SessionSetPermissionModeInput,
  ): Promise<SessionSetPermissionModeResult>;
}

const RESOLVE = "sessions.resolveInteraction";
const SET_MODE = "sessions.setPermissionMode";

function choiceOf(
  interaction: PendingInteraction,
  answer: SessionResolveInteractionInput["answer"],
): string | undefined {
  if (interaction.payload.kind === "permission") {
    if (answer.optionId === PERMISSION_FULL_ACCESS_OPTION_ID) return "fullAccess";
    return interaction.payload.options.find((option) => option.optionId === answer.optionId)?.kind;
  }
  if (interaction.payload.kind === "userInput") {
    if (answer.action === "decline") return "decline";
    if (answer.action === "cancel") return "cancel";
    return "answer";
  }
  return undefined;
}

export function createSessionControls(deps: SessionControlsDeps): SessionControls {
  const assertScope = async (pluginId: string, session: AppSessionRef) => {
    const projectId = session.project?.projectId;
    const allowed = await deps.pluginProjects.projectIds(pluginId);
    if (!projectId || !allowed.has(projectId))
      throw new ExtensionError(
        "forbidden",
        "approvals and permission modes are only available for sessions in the plugin's project",
      );
  };

  const assertFullAccess = (pluginId: string) => {
    const state = deps.fullAccess(pluginId);
    if (state === "not-declared")
      throw new ExtensionError(
        "not-declared",
        "full access needs sessions.fullAccess; declare it in extension.grants",
      );
    if (state === "not-granted")
      throw new ExtensionError("not-granted", "sessions.fullAccess is not granted");
  };

  const agentOf = () => {
    if (!deps.agent) throw new ExtensionError("unavailable", "session control is unavailable");
    return deps.agent;
  };

  const rejected = (capability: string, ack: CommandAck) => {
    deps.logger.warn(
      undefined,
      `${capability} rejected status=${ack.status} reason=${ack.reasonCode ?? "none"}`,
    );
    return new ExtensionError("unavailable", `${capability} was not accepted by the session`);
  };

  const readCurrent = (call: CapabilityCallContext, sessionId: string) =>
    deps.reads.readInteractions(call, sessionId);

  return {
    assertScope,
    assertFullAccess,
    async resolveInteraction(call, input) {
      const details: SessionAuditDetails = {};
      return deps.sessions.run(
        call,
        RESOLVE,
        async () => {
          const { target, event }: SessionInteractionsRead = await readCurrent(
            call,
            input.sessionId,
          );
          const interaction = event.interactions.find(
            (entry) => entry.interactionId === input.interactionId,
          );
          if (!interaction) {
            deps.logger.info(
              undefined,
              `${RESOLVE} stale plugin=${call.pluginId} session=${input.sessionId}`,
            );
            return { status: "stale" as const };
          }
          details.interactionKind = interaction.kind as "permission" | "userInput";
          if (interaction.payload.kind === "permission") {
            const optionId = input.answer.optionId;
            const known =
              optionId !== undefined &&
              (interaction.payload.options.some((option) => option.optionId === optionId) ||
                interaction.payload.fullAccessOption?.optionId === optionId);
            if (!known)
              throw new ExtensionError(
                "invalid-input",
                "answer.optionId must be one of the interaction's options",
              );
            if (optionId === PERMISSION_FULL_ACCESS_OPTION_ID) assertFullAccess(call.pluginId);
          }
          details.choice = choiceOf(interaction, input.answer);
          const ack = await agentOf().sendConversationCommandV4(
            withTrustedTCodeAgentV4Connection(
              {
                workspacePath: target.workspacePath,
                ...(target.workspaceIdentity
                  ? { workspaceIdentity: target.workspaceIdentity }
                  : {}),
                envelope: createHostCommandEnvelope({
                  type: "resolveInteraction",
                  payload: { interactionId: input.interactionId, answer: input.answer },
                  sessionId: target.sessionId,
                  commandId: `extension-${createHash("sha256")
                    .update(JSON.stringify([call.pluginId, input.requestId]))
                    .digest("hex")}`,
                  clientId: `extension:${call.pluginId}`,
                }),
              },
              {
                connectionId: `extension-host:${call.gen}:${call.pluginId}`,
                clientMode: "web-remote-replayable",
              },
            ),
          );
          try {
            assertV4CommandAckOk("resolveInteraction", ack, RESOLVE);
          } catch {
            throw rejected(RESOLVE, ack);
          }
          deps.logger.info(
            undefined,
            `${RESOLVE} accepted plugin=${call.pluginId} session=${input.sessionId} kind=${interaction.kind} choice=${details.choice ?? "none"}`,
          );
          return { status: "accepted" as const };
        },
        input,
        details,
      );
    },
    async setPermissionMode(call, input) {
      const details: SessionAuditDetails = { mode: input.mode };
      return deps.sessions.run(
        call,
        SET_MODE,
        async () => {
          if (input.mode === EXTENSION_FULL_ACCESS_MODE) assertFullAccess(call.pluginId);
          const { target, event } = await readCurrent(call, input.sessionId);
          if (event.mode === input.mode) return { status: "unchanged" as const };
          const agent = agentOf();
          try {
            await sendHostCasCommandV4({
              send: (envelope) =>
                agent.sendConversationCommandV4(
                  withTrustedTCodeAgentV4Connection(
                    {
                      workspacePath: target.workspacePath,
                      ...(target.workspaceIdentity
                        ? { workspaceIdentity: target.workspaceIdentity }
                        : {}),
                      envelope,
                    },
                    {
                      connectionId: `extension-host:${call.gen}:${call.pluginId}`,
                      clientMode: "web-remote-replayable",
                    },
                  ),
                ),
              type: "switchCollaborationMode",
              payload: { mode: input.mode },
              sessionId: target.sessionId,
              contextMessage: SET_MODE,
              clientId: `extension:${call.pluginId}`,
            });
          } catch (error) {
            const ack = (error as { ack?: CommandAck } | null)?.ack;
            if (ack) throw rejected(SET_MODE, ack);
            throw error;
          }
          deps.logger.info(
            undefined,
            `${SET_MODE} accepted plugin=${call.pluginId} session=${input.sessionId} mode=${input.mode}`,
          );
          return { status: "accepted" as const };
        },
        input,
        details,
      );
    },
  };
}
