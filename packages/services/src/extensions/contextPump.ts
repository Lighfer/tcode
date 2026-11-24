import { Emitter, type Event } from "@tcode/rpc";
import type { ContextComposition } from "@tcode/shared/tcode-protocol-v4";
import type { ITCodeAgentService } from "#src/tcode-agent/tcodeAgent.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import {
  createWorkspaceSubscriptions,
  type WorkbenchState,
} from "#src/extensions/workbenchState.js";

export interface ContextChange {
  sessionId: string;
  revision: number;
}

export interface ContextPump {
  get(sessionId: string): Promise<ContextComposition | null>;
  readonly onDidChange: Event<ContextChange>;
  dispose(): void;
}

export function createContextPump(deps: {
  agent: Pick<ITCodeAgentService, "getContextComposition" | "onDynamicContextCompositionChanged">;
  workbench: WorkbenchState;
  logger: Pick<ServiceLogger, "debug" | "info">;
}): ContextPump {
  const revisions = new Map<string, number>();
  const noteRevision = (sessionId: string, revision: number) => {
    if (revision > (revisions.get(sessionId) ?? -1)) revisions.set(sessionId, revision);
  };
  let active = false;
  const subscriptions = createWorkspaceSubscriptions(
    (workspace) => deps.agent.onDynamicContextCompositionChanged?.(workspace),
    (_workspace, event) => {
      noteRevision(event.sessionId, event.revision);
      changes.fire({ sessionId: event.sessionId, revision: event.revision });
    },
    (workspaceKey) => deps.logger.info(undefined, `context pump subscribed ${workspaceKey}`),
  );
  const changes = new Emitter<ContextChange>({
    onWillAddFirstListener: () => {
      active = true;
      subscriptions.sync(deps.workbench.workspaces());
      deps.logger.info(undefined, `context pump started workspaces=${subscriptions.size()}`);
    },
    onDidRemoveLastListener: () => {
      active = false;
      subscriptions.disposeAll();
      deps.logger.info(undefined, "context pump stopped");
    },
  });
  let draftModels = new Map<string, string>();
  const reportSubscription = deps.workbench.onDidChangeReport((report) => {
    if (active) subscriptions.sync(deps.workbench.workspaces());
    const next = new Map<string, string>();
    for (const session of report.sessions) {
      if (session.isDraft && session.draftModel) {
        next.set(session.sessionId, JSON.stringify(session.draftModel));
      }
    }
    const previous = draftModels;
    draftModels = next;
    if (!active) return;
    for (const [sessionId, model] of next) {
      const before = previous.get(sessionId);
      if (before === undefined || before === model) continue;
      deps.logger.info(undefined, `context changed by draft model sessionId=${sessionId}`);
      changes.fire({ sessionId, revision: revisions.get(sessionId) ?? 0 });
    }
  });

  return {
    async get(sessionId) {
      const session = deps.workbench.find(sessionId);
      if (!session || !deps.agent.getContextComposition) return null;
      const composition = await deps.agent.getContextComposition({
        workspacePath: session.workspace.workspacePath,
        ...(session.workspace.workspaceIdentity
          ? { workspaceIdentity: session.workspace.workspaceIdentity }
          : {}),
        sessionId,
        ...(session.isDraft && session.draftModel ? { modelSelection: session.draftModel } : {}),
      });
      if (composition) noteRevision(sessionId, composition.revision);
      deps.logger.debug(
        undefined,
        `context.get sessionId=${sessionId} draft=${session.isDraft} phase=${composition?.phase ?? "null"}`,
      );
      return composition;
    },
    onDidChange: changes.event,
    dispose() {
      reportSubscription.dispose();
      subscriptions.disposeAll();
      changes.dispose();
    },
  };
}
