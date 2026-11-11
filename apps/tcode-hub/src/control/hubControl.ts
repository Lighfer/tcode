import type { HubMessage, HubMessageStore } from "../store/hubMessages.js";
import type { HubModelConfigSnapshot, ProviderPresetStore } from "../store/providerPresets.js";
import type { TerminalStore, TerminalSyncInput } from "../store/terminals.js";
import { parseControlSyncInput, type ControlSyncInput } from "./controlInput.js";

export interface HubModelVersion {
  readonly instanceId: string;
  readonly revision: number;
}

export interface ControlSyncReply {
  readonly modelVersion: HubModelVersion;
  readonly models: HubModelConfigSnapshot | null;
  readonly messages: readonly HubMessage[];
  readonly terminalId: string;
  readonly serverTime: number;
}

interface WaitingSync {
  changed(): void;
  finish(): void;
}

/**
 * Hub 存储拥有事实；本服务只持有有界 HTTP 等待，不创建第二份配置或消息队列。
 * 先确认输入和凭据，再写心跳/确认，最后订阅持久化后的变更，取消与关闭均释放资源。
 */
export class HubControlService {
  private readonly waiting = new Set<WaitingSync>();
  private readonly subscriptions: readonly (() => void)[];
  private disposed = false;

  constructor(
    private readonly terminals: TerminalStore,
    private readonly models: ProviderPresetStore,
    private readonly messages: HubMessageStore,
  ) {
    const notify = () => {
      for (const request of this.waiting) request.changed();
    };
    this.subscriptions = [models.onDidChange(notify), messages.onDidPublish(notify)];
  }

  sync(
    input: ControlSyncInput,
    peerAddress: string | null,
    signal?: AbortSignal,
  ): Promise<ControlSyncReply> {
    if (this.disposed) return Promise.reject(new Error("Hub 控制同步服务已停止"));
    const command = parseControlSyncInput(input);
    this.terminals.sync(command.terminal, peerAddress);
    this.messages.acknowledge(command.terminal.id, command.acknowledgedMessageIds);
    const initial = this.snapshot(command.terminal);
    if (
      command.waitMs === 0 ||
      initial.models !== null ||
      initial.messages.length ||
      signal?.aborted
    ) {
      return Promise.resolve(initial);
    }
    return new Promise((resolveSync) => {
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (timer !== undefined) clearTimeout(timer);
        signal?.removeEventListener("abort", finish);
        this.waiting.delete(waiter);
        resolveSync(this.snapshot(command.terminal));
      };
      const waiter: WaitingSync = {
        finish,
        changed: () => {
          const reply = this.snapshot(command.terminal);
          if (reply.models !== null || reply.messages.length) finish();
        },
      };
      this.waiting.add(waiter);
      timer = setTimeout(finish, command.waitMs);
      signal?.addEventListener("abort", finish, { once: true });
      // 订阅后再检查事实，不能用下一次超时轮询补偿订阅边界上的变更遗漏。
      if (signal?.aborted) finish();
      else waiter.changed();
    });
  }

  /** 当前仍在等待变更的控制同步请求数，供运行状态日志使用。 */
  waitingCount(): number {
    return this.waiting.size;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.subscriptions) unsubscribe();
    for (const request of this.waiting) request.finish();
  }

  private snapshot(terminal: TerminalSyncInput): ControlSyncReply {
    const snapshot = this.models.getSnapshot();
    const unchanged =
      terminal.modelVersion?.instanceId === snapshot.instanceId &&
      terminal.modelVersion.revision === snapshot.revision;
    return {
      modelVersion: { instanceId: snapshot.instanceId, revision: snapshot.revision },
      models: unchanged ? null : snapshot,
      messages: this.messages.pending(terminal.id),
      terminalId: terminal.id,
      serverTime: Date.now(),
    };
  }
}
