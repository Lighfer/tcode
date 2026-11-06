import { randomUUID } from "node:crypto";
import {
  WINDOWS_DEV_CONTROL_PROTOCOL,
  WINDOWS_GHOST_SESSION_PROTOCOL,
  parseWindowsGhostSessionEvent,
  parseWindowsGhostSessionReply,
  type WindowsGhostSessionEvent,
  type WindowsGhostSessionMetadata,
  type WindowsGhostSessionResult,
} from "@tcode/tcode-cua/broker/server";
import type { Generation } from "./windowsCuaHelperHostSupport.js";

type Pending = { generation: Generation; finish(result: WindowsGhostSessionResult): void };
type Attachment = { message(value: unknown): void; exit(): void };

/** 当前owner准入只留在本机；不能把闭包或creationOrdinal发送给Helper。 */
export type WindowsCuaSessionLifecycleMetadata = WindowsGhostSessionMetadata & {
  isCurrentSource?: () => boolean;
};

/** 只传输现有会话事实；Generation和child由WindowsCuaHelperHost拥有，不保存会话状态。 */
export class WindowsCuaSessionLifecycleTransport {
  private readonly pending = new Map<string, Pending>();
  private readonly attachments = new Map<Generation, Attachment>();
  private nextBindingRevision = 0;

  constructor(
    private readonly current: () => Generation | null,
    private readonly timeoutMs = 2_000,
  ) {}

  /** 同步捕获当前child；不启动helper，失败或换代后不向新child重发。 */
  publish(
    event: WindowsGhostSessionEvent,
    metadata?: WindowsCuaSessionLifecycleMetadata,
  ): Promise<WindowsGhostSessionResult> {
    const generation = this.current();
    if (!generation || generation.stopped || generation.exitObserved)
      return Promise.resolve({ applied: false, reason: "helper-not-ready" });
    if (generation.ghostSessionProtocol !== WINDOWS_GHOST_SESSION_PROTOCOL)
      return Promise.resolve({ applied: false, reason: "unsupported" });
    const parsed = parseWindowsGhostSessionEvent(event);
    if (!parsed) return Promise.resolve({ applied: false, reason: "invalid-event" });
    if (metadata?.isCurrentSource && !metadata.isCurrentSource())
      return Promise.resolve({ applied: false, reason: "stale-runtime-source" });
    // 所有绑定共用传输顺序；tracker清空或Agent冷恢复不能使同一child的revision回退。
    const wireMetadata = {
      ...(metadata?.terminationReason ? { terminationReason: metadata.terminationReason } : {}),
      ...(metadata?.runtimeIncarnationId && metadata.bindCurrentRuntime === true
        ? {
            runtimeIncarnationId: metadata.runtimeIncarnationId,
            bindCurrentRuntime: true,
            bindingRevision: ++this.nextBindingRevision,
          }
        : {}),
    };
    const requestId = randomUUID();
    return new Promise((resolve) => {
      let finished = false;
      const timer = setTimeout(
        () => finish({ applied: false, reason: "ack-timeout" }),
        this.timeoutMs,
      );
      timer.unref?.();
      const finish = (result: WindowsGhostSessionResult) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        this.pending.delete(requestId);
        this.detachIfIdle(generation);
        resolve(result);
      };
      this.pending.set(requestId, { generation, finish });
      this.attach(generation);
      try {
        generation.child.send(
          {
            protocol: WINDOWS_DEV_CONTROL_PROTOCOL,
            type: "ghost_session_event",
            ghostProtocol: WINDOWS_GHOST_SESSION_PROTOCOL,
            requestId,
            generation: generation.id,
            event: parsed,
            metadata: wireMetadata,
          },
          (error) => {
            if (error) finish({ applied: false, reason: "send-failed" });
          },
        );
      } catch {
        finish({ applied: false, reason: "send-failed" });
      }
    });
  }

  /** stop/exit提交后立刻结束该代全部等待；迟到回执不能提交到新代。 */
  invalidate(generation: Generation, reason: string): void {
    for (const pending of this.pending.values())
      if (pending.generation === generation) pending.finish({ applied: false, reason });
    this.detachIfIdle(generation);
  }

  private attach(generation: Generation): void {
    if (this.attachments.has(generation)) return;
    const message = (value: unknown) => {
      const reply = parseWindowsGhostSessionReply(value);
      if (!reply) return;
      const pending = this.pending.get(reply.requestId);
      if (
        !pending ||
        pending.generation !== generation ||
        this.current() !== generation ||
        generation.stopped ||
        generation.exitObserved ||
        reply.generation !== generation.id ||
        reply.pid !== generation.child.pid
      )
        return;
      pending.finish({
        applied: reply.applied,
        reason: reply.reason,
        ...(reply.terminationReason ? { terminationReason: reply.terminationReason } : {}),
      });
    };
    const exit = () => this.invalidate(generation, "helper-exited");
    this.attachments.set(generation, { message, exit });
    generation.child.on("message", message);
    generation.child.on("exit", exit);
  }

  private detachIfIdle(generation: Generation): void {
    if ([...this.pending.values()].some((pending) => pending.generation === generation)) return;
    const attachment = this.attachments.get(generation);
    if (!attachment) return;
    generation.child.off("message", attachment.message);
    generation.child.off("exit", attachment.exit);
    this.attachments.delete(generation);
  }
}
