import type { TCodeWorkspaceRef } from "@tcode/shared";

export type SessionLifecycleState = "unloaded" | "starting" | "ready" | "stopping" | "faulted";
export type SessionLifecycleOperation = "ensureReady" | "stop" | "restart";
export interface SessionLifecycleSnapshot {
  sessionId: string;
  state: SessionLifecycleState;
  generation: number;
  revision: number;
  lastError: { operation: SessionLifecycleOperation; code: string; message: string } | null;
}
/** 物理实例的副作用端口；会话内容、持久任务与CommandInbox仍由原owner持有。 */
export interface SessionLifecycleHost {
  exists(sessionId: string): Promise<boolean>;
  hasRuntime(sessionId: string): boolean;
  validateActivation(sessionId: string, workspace?: TCodeWorkspaceRef): Promise<void>;
  activate(sessionId: string, workspace?: TCodeWorkspaceRef): Promise<void>;
  assertCanStop(sessionId: string): void;
  release(sessionId: string, initializationFailed?: boolean): Promise<void>;
  onOperationSettled?(sessionId: string): void;
  onChange?(snapshot: SessionLifecycleSnapshot): void;
  onCleanupFailure?(sessionId: string, primary: unknown, cleanupError: unknown): void;
}
export class SessionLifecycleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "SessionLifecycleError";
  }
}
