import { Emitter, type Event } from "@tcode/rpc";
import {
  toWorkbenchSessions,
  workspaceScopeKey,
  type WorkbenchReport,
  type WorkbenchReportSession,
  type WorkbenchSession,
  type WorkspaceRef,
} from "@tcode/shared/extension-host";

export interface WorkbenchState {
  report(next: WorkbenchReport): void;
  sessions(): WorkbenchSession[];
  find(sessionId: string): WorkbenchReportSession | undefined;
  workspaces(): WorkspaceRef[];
  readonly onDidChangeSessions: Event<WorkbenchSession[]>;
  readonly onDidChangeReport: Event<WorkbenchReport>;
  dispose(): void;
}

export function createWorkbenchState(): WorkbenchState {
  let current: WorkbenchReport = { sessions: [] };
  let publicKey = "[]";
  const sessionsChanged = new Emitter<WorkbenchSession[]>();
  const reportChanged = new Emitter<WorkbenchReport>();
  return {
    report(next) {
      current = next;
      reportChanged.fire(next);
      const sessions = toWorkbenchSessions(next);
      const key = JSON.stringify(sessions);
      if (key === publicKey) return;
      publicKey = key;
      sessionsChanged.fire(sessions);
    },
    sessions: () => toWorkbenchSessions(current),
    find: (sessionId) => current.sessions.find((session) => session.sessionId === sessionId),
    workspaces() {
      const byKey = new Map<string, WorkspaceRef>();
      for (const session of current.sessions) {
        byKey.set(workspaceScopeKey(session.workspace), session.workspace);
      }
      return [...byKey.values()];
    },
    onDidChangeSessions: sessionsChanged.event,
    onDidChangeReport: reportChanged.event,
    dispose() {
      sessionsChanged.dispose();
      reportChanged.dispose();
    },
  };
}

export function createWorkspaceSubscriptions<T>(
  subscribe: (workspace: WorkspaceRef) => Event<T> | undefined,
  onEvent: (workspace: WorkspaceRef, event: T) => void,
  onSubscribed?: (workspaceKey: string) => void,
): { sync(workspaces: readonly WorkspaceRef[]): void; disposeAll(): void; size(): number } {
  const active = new Map<string, { dispose(): void }>();
  return {
    sync(workspaces) {
      for (const workspace of workspaces) {
        const key = workspaceScopeKey(workspace);
        if (active.has(key)) continue;
        const event = subscribe(workspace);
        if (!event) continue;
        active.set(
          key,
          event((payload) => onEvent(workspace, payload)),
        );
        onSubscribed?.(key);
      }
    },
    disposeAll() {
      for (const subscription of active.values()) subscription.dispose();
      active.clear();
    },
    size: () => active.size,
  };
}
