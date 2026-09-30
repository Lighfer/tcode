import type { TCodeSessionStateSnapshot } from "@tcode/shared";
import type {
  TCodeSessionWorkspaceTarget,
  TCodeTaskTarget,
} from "#src/tcode-session/tcodeSession.js";

function getWorkspaceKey(target: TCodeSessionWorkspaceTarget): string {
  return target.workspaceIdentity?.trim() || target.workspacePath;
}

function getSessionScopedKey(target: TCodeTaskTarget): string {
  return `${getWorkspaceKey(target)}\0${target.sessionId}`;
}

export function createTCodeDeferredDraftRegistry() {
  const sessionKeys = new Set<string>();

  return {
    remember(params: TCodeSessionWorkspaceTarget, snapshot: TCodeSessionStateSnapshot): void {
      sessionKeys.add(
        getSessionScopedKey({
          workspacePath: snapshot.session.workspace.workspacePath,
          workspaceIdentity:
            snapshot.session.workspace.workspaceIdentity ?? params.workspaceIdentity,
          sessionId: snapshot.session.sessionId,
        }),
      );
    },

    has(target: TCodeTaskTarget): boolean {
      return sessionKeys.has(getSessionScopedKey(target));
    },

    forget(target: TCodeTaskTarget): void {
      sessionKeys.delete(getSessionScopedKey(target));
    },
  };
}
