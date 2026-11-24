import {
  SessionControlError,
  type AccessGrant,
  type AppScope,
  type AppSessionRef,
  type AppTrustedContext,
} from "@tcode/session-control/contracts";
import type {
  CommandAck,
  CommandEnvelope,
  CommandPayloadMap,
  ConversationSnapshot,
} from "@tcode/shared/tcode-protocol-v4";
import type { ProjectTask } from "#src/project/contract.js";
import type { AppControlServiceDependencies } from "#src/app-control/contract.js";
import { getAppControlBinding } from "#src/app-control/context.js";
import { observeAppConversation } from "#src/app-control/observation.js";
import { withTrustedTCodeAgentV4Connection } from "#src/tcode-agent/tcodeAgentConnectionScope.js";
import {
  appControlCommandId,
  appControlDelivery,
  appControlMutationResult,
  resolveAppCreationDirectories,
  resolveAppForkBoundary,
  resolveAppModelSelection,
} from "#src/app-control/executionHelpers.js";

export function createAppExecutionPorts(
  deps: AppControlServiceDependencies,
  requireTarget: (
    context: AppTrustedContext,
    session: AppSessionRef,
    grant?: AccessGrant<AppScope>,
  ) => Promise<ProjectTask>,
  ref: (task: ProjectTask) => AppSessionRef,
) {
  async function command(
    context: AppTrustedContext,
    target: { workspacePath: string; workspaceIdentity?: string },
    envelope: CommandEnvelope,
    projectId?: string | null,
  ) {
    const binding = getAppControlBinding(context);
    return deps.agent.sendConversationCommandV4(
      withTrustedTCodeAgentV4Connection(
        { ...target, ...(projectId !== undefined ? { projectId } : {}), envelope },
        { connectionId: binding.connectionId, clientMode: "desktop-continuous" },
      ),
    );
  }
  function envelope(
    context: AppTrustedContext,
    requestId: string,
    sessionId: string | null,
    type: CommandEnvelope["type"],
    payload: unknown,
  ): CommandEnvelope {
    return {
      commandId: appControlCommandId(context, requestId),
      clientId: context.callerId,
      sessionId,
      type,
      payload,
      issuedAt: Date.now(),
    };
  }
  async function readFacts(
    context: AppTrustedContext,
    session: AppSessionRef,
  ): Promise<ConversationSnapshot> {
    const binding = getAppControlBinding(context);
    const controller = new AbortController();
    const abort = () => controller.abort();
    context.signal?.addEventListener("abort", abort, { once: true });
    if (context.signal?.aborted) controller.abort();
    try {
      const feed = await observeAppConversation(
        deps.agent,
        { session, sessionId: session.sessionId, commandId: "inspect" },
        controller.signal,
        binding.connectionId,
      );
      try {
        return feed.initial;
      } finally {
        await feed.close();
      }
    } finally {
      controller.abort();
      context.signal?.removeEventListener("abort", abort);
    }
  }
  async function clientInputSource(
    context: AppTrustedContext,
    target: { workspacePath: string; workspaceIdentity?: string },
  ) {
    const binding = getAppControlBinding(context);
    const source = "inputSource" in binding ? binding.inputSource : undefined;
    if (!source) throw new SessionControlError("unavailable", "Client input source is missing");
    if (source.kind === "extension") {
      const supported = await deps.agent.supportsExtensionInputSource?.({
        workspacePath: target.workspacePath,
        ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
      });
      if (!supported)
        throw new SessionControlError(
          "unavailable",
          "The session runtime does not support extension input sources",
        );
    }
    getAppControlBinding(context);
    return source;
  }
  async function assertDispatchable(context: AppTrustedContext, grant: AccessGrant<AppScope>) {
    if (context.caller === "client") {
      const binding = getAppControlBinding(context);
      if (grant.fence !== binding.connectionId)
        throw new SessionControlError("forbidden", "Session grant expired");
      return;
    }
    await requireTarget(context, context.rootSession, grant);
  }
  return {
    async createSession(
      context: AppTrustedContext,
      input: {
        requestId: string;
        project: { kind: "app"; projectId: string; sourceServerId?: string };
        prompt: string;
        model?: string;
        mode?: "build" | "guarded" | "yolo";
      },
      grant: AccessGrant<AppScope>,
    ) {
      getAppControlBinding(context);
      if (grant.fence !== getAppControlBinding(context).connectionId)
        throw new SessionControlError("forbidden", "Creation grant expired");
      if (!deps.prepareCreation)
        throw new SessionControlError("unavailable", "Stable product creation is unavailable");
      const creationCommand = {
        clientId: context.callerId,
        commandId: appControlCommandId(context, input.requestId),
      };
      const receipts = async () => (await deps.findCreationReceipts?.(creationCommand)) ?? [];
      const [receipt, ...otherReceipts] = await receipts();
      if (otherReceipts.length)
        throw new SessionControlError(
          "conflict",
          "Creation request has receipts in several workspaces",
        );
      const directories =
        receipt?.directories ??
        (await resolveAppCreationDirectories(
          deps.sourceServerId,
          await deps.prepareCreation({ projectId: input.project.projectId }),
          deps.resolveWorkspaceIdentity,
        ));
      if (directories.projectId !== input.project.projectId)
        throw new SessionControlError(
          "conflict",
          "Creation request now belongs to a different project",
        );
      if (deps.sourceServerId !== "local" && !directories.workspaceIdentity)
        throw new SessionControlError(
          "unavailable",
          "Remote creation requires a trusted workspace identity",
        );
      if (input.mode && context.caller !== "client")
        throw new SessionControlError("invalid_input", "Only client callers can choose a mode");
      const submission = {
        modelSelection: await resolveAppModelSelection(deps.models, input.model),
        mode: input.mode ?? ("build" as const),
        planEnabled: false,
      };
      const source =
        context.caller === "client" ? await clientInputSource(context, directories) : undefined;
      const request = envelope(context, input.requestId, null, "createSession", {
        workspaceId: directories.workspaceIdentity?.trim() || directories.workspacePath,
        config: submission,
        firstInput: { text: input.prompt, ...submission, ...(source ? { source } : {}) },
      } satisfies CommandPayloadMap["createSession"]);
      const sessionRef = (sessionId: string): AppSessionRef => ({
        kind: "app",
        sourceServerId: deps.sourceServerId,
        workspacePath: directories.workspacePath,
        ...(directories.workspaceIdentity
          ? { workspaceIdentity: directories.workspaceIdentity }
          : {}),
        sessionId,
        project: input.project,
      });
      const createdSession = async () => {
        const [created, ...others] = await receipts();
        return created && !others.length ? sessionRef(created.sessionId) : undefined;
      };
      await assertDispatchable(context, grant);
      let ack: CommandAck;
      try {
        ack = await command(context, directories, request, input.project.projectId);
      } catch (error) {
        if (error instanceof SessionControlError) throw error;
        const session = await createdSession().catch(() => undefined);
        return {
          requestId: input.requestId,
          creation: "unknown" as const,
          firstInput: "unknown" as const,
          delivery: "unknown" as const,
          ...(session
            ? {
                session,
                operation: { session, sessionId: session.sessionId, commandId: request.commandId },
              }
            : {}),
          reason: "Creation result unavailable",
        };
      }
      const result = ack.result?.type === "createSession" ? ack.result : undefined;
      if (!result) {
        const rejected = ack.status === "rejected" || ack.status === "stale";
        const session = rejected ? undefined : await createdSession().catch(() => undefined);
        return {
          requestId: input.requestId,
          creation: rejected ? ("rejected" as const) : ("unknown" as const),
          firstInput: rejected ? ("rejected" as const) : ("unknown" as const),
          delivery: rejected ? ("none" as const) : ("unknown" as const),
          ...(session ? { session } : {}),
          reason: ack.reasonCode,
        };
      }
      const session = sessionRef(result.sessionId);
      return {
        requestId: input.requestId,
        creation: "created" as const,
        firstInput: result.input ? ("accepted" as const) : ("unknown" as const),
        delivery: appControlDelivery(result.input?.delivery),
        session,
        operation: { session, sessionId: session.sessionId, commandId: request.commandId },
        ...(ack.reasonCode ? { reason: ack.reasonCode } : {}),
      };
    },
    async sendToSession(
      context: AppTrustedContext,
      input: { requestId: string; session: AppSessionRef; prompt: string; model?: string },
      grant: AccessGrant<AppScope>,
    ) {
      if (input.model && context.caller !== "client")
        throw new SessionControlError("invalid_input", "Only client callers can choose a model");
      const caller =
        context.caller === "client"
          ? undefined
          : await requireTarget(context, context.rootSession, grant);
      const task = await requireTarget(context, input.session, grant);
      const source = caller
        ? { kind: "session" as const, sessionId: caller.taskId }
        : await clientInputSource(context, task);
      const modelSelection = input.model
        ? await resolveAppModelSelection(deps.models, input.model)
        : undefined;
      const request = envelope(context, input.requestId, task.taskId, "sendText", {
        text: input.prompt,
        requestedDelivery: "queue",
        source,
        ...(modelSelection ? { modelSelection } : {}),
      } satisfies CommandPayloadMap["sendText"]);
      const session = ref(task);
      try {
        const ack = await command(context, task, request);
        const accepted = ack.result?.type === "inputAccepted" ? ack.result : undefined;
        const rejected =
          ack.status === "failed" || ack.status === "rejected" || ack.status === "stale";
        return {
          requestId: input.requestId,
          session,
          operation: { session, sessionId: session.sessionId, commandId: request.commandId },
          admission: accepted
            ? ("accepted" as const)
            : rejected
              ? ("rejected" as const)
              : ("unknown" as const),
          delivery: accepted
            ? appControlDelivery(accepted.delivery)
            : rejected
              ? ("none" as const)
              : ("unknown" as const),
          ...(ack.reasonCode ? { reason: ack.reasonCode } : {}),
        };
      } catch (error) {
        if (error instanceof SessionControlError) throw error;
        return {
          requestId: input.requestId,
          session,
          operation: { session, sessionId: session.sessionId, commandId: request.commandId },
          admission: "unknown" as const,
          delivery: "unknown" as const,
          reason: "Admission result unavailable",
        };
      }
    },
    async interruptSession(
      context: AppTrustedContext,
      input: { requestId: string; session: AppSessionRef; expectedExecutionId?: string },
      grant: AccessGrant<AppScope>,
    ) {
      const task = await requireTarget(context, input.session, grant);
      const ack = await command(
        context,
        task,
        envelope(context, input.requestId, task.taskId, "stop", {
          expectedForegroundExecutionId: input.expectedExecutionId,
        } satisfies CommandPayloadMap["stop"]),
      );
      return ack.reasonCode === "guard.stopTargetChanged"
        ? { requestId: input.requestId, status: "rejected" as const, reason: ack.reasonCode }
        : appControlMutationResult(ack, input.requestId);
    },
    async renameSession(
      context: AppTrustedContext,
      input: { requestId: string; session: AppSessionRef; title: string },
      grant: AccessGrant<AppScope>,
    ) {
      const task = await requireTarget(context, input.session, grant);
      await deps.tasks.renameTask({
        workspacePath: task.workspacePath,
        workspaceIdentity: task.workspaceIdentity,
        taskId: task.taskId,
        title: input.title,
      });
      return { requestId: input.requestId, status: "applied" as const };
    },
    async forkSession(
      context: AppTrustedContext,
      input: { requestId: string; session: AppSessionRef; atMessage: string },
      grant: AccessGrant<AppScope>,
    ) {
      const task = await requireTarget(context, input.session, grant);
      if (!deps.reserveFork)
        throw new SessionControlError("unavailable", "Fork product ownership is unavailable");
      const facts = await readFacts(context, ref(task));
      const boundary = await resolveAppForkBoundary(
        deps.agent,
        ref(task),
        input.atMessage,
        facts,
        context.signal,
      );
      const request = {
        ...envelope(context, input.requestId, task.taskId, "forkAssistant", {
          target: boundary.target,
        } satisfies CommandPayloadMap["forkAssistant"]),
        baseRevision: boundary.baseRevision,
        baseLogEpoch: boundary.baseLogEpoch,
      };
      await requireTarget(context, input.session, grant);
      const ack = await command(context, task, request);
      if (ack.result?.type !== "forkAssistant")
        return {
          requestId: input.requestId,
          status:
            ack.status === "rejected" || ack.status === "failed" || ack.status === "stale"
              ? ("rejected" as const)
              : ("unknown" as const),
          reason: ack.reasonCode,
        };
      const session = { ...ref(task), sessionId: ack.result.sessionId };
      try {
        if (!deps.reserveFork)
          throw new SessionControlError("unavailable", "Fork product ownership is unavailable");
        await deps.reserveFork({
          workspacePath: task.workspacePath,
          workspaceIdentity: task.workspaceIdentity,
          taskId: session.sessionId,
          projectId: task.projectId,
          forkedFromTaskId: task.taskId,
        });
        return { requestId: input.requestId, status: "created" as const, session };
      } catch (error) {
        return {
          requestId: input.requestId,
          status: "unknown" as const,
          session,
          reason: error instanceof Error ? error.message : "Fork ownership result unavailable",
        };
      }
    },
  };
}
