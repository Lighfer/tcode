import type { ITCodeTaskService } from "@tcode/services";
import type { TCodeWorkspaceTaskListChanged } from "@tcode/shared";

export interface ForegroundUnreadTarget {
  sourceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
}
type TaskService = Pick<ITCodeTaskService, "setTaskUnread">;
interface Completion {
  target: ForegroundUnreadTarget;
  updatedAt: number;
  left: boolean;
  written: boolean;
  marker?: number;
  /** 同一已拒绝版本不随普通界面更新反复补写；收到新的有序元数据后再尝试。 */
  rejectedVersion?: number;
}
const targetKey = (target: ForegroundUnreadTarget) =>
  JSON.stringify([
    target.sourceKey,
    target.workspaceIdentity?.trim() || target.workspacePath,
    target.taskId,
  ]);

/**
 * 根界面仅保存收到的前台完成及在途顺序；未读事实仍由所属 Host 持久化。
 * 同一任务的写入和精确清除共用一条 Promise 链，窗口生命周期不创建额外队列事实。
 */
export class ForegroundUnreadLifecycle {
  private readonly completions = new Map<string, Completion>();
  private readonly received = new Map<string, number>();
  private readonly queues = new Map<string, Promise<void>>();
  private disposed = false;
  constructor(
    private readonly ports: {
      service(target: ForegroundUnreadTarget): TaskService;
      isViewing(target: ForegroundUnreadTarget): boolean;
      changed(): Promise<void>;
      failed(error: unknown): void;
    },
  ) {}

  /** React 重新建立同一根订阅时恢复接收；清理由 dispose 统一处理。 */
  activate(): void {
    this.disposed = false;
  }

  receive(sourceKey: string, event: TCodeWorkspaceTaskListChanged): void {
    const taskId = event.taskId ?? event.taskMeta?.taskId;
    const meta = event.taskMeta;
    if (this.disposed || !taskId || !meta) return;
    const target = {
      sourceKey,
      workspacePath: event.workspacePath,
      workspaceIdentity: event.workspaceIdentity,
      taskId,
    };
    const key = targetKey(target);
    if (meta.status !== "completed" && meta.status !== "error") {
      if ((this.completions.get(key)?.updatedAt ?? Infinity) <= meta.updatedAt)
        this.completions.delete(key);
      if ((this.received.get(key) ?? Infinity) <= meta.updatedAt) this.received.delete(key);
      return;
    }
    const pending = this.completions.get(key);
    if (pending && meta.updatedAt >= pending.updatedAt) {
      // 完成后自动标题和回源快照仍会推进同一任务版本。只更新已收到的完成记录，
      // 普通元数据不能新造提醒；下一轮的运行事件已经在上方撤销旧完成记录。
      pending.updatedAt = meta.updatedAt;
      this.received.set(key, Math.max(this.received.get(key) ?? 0, meta.updatedAt));
    }
    if (
      event.reason !== "task_status_changed" ||
      event.unreadSignal !== "background_terminal" ||
      !this.ports.isViewing(target) ||
      (this.received.get(key) ?? -1) >= meta.updatedAt
    )
      return;
    this.received.set(key, meta.updatedAt);
    // 水位只去重 live 信号；数量有界，历史快照本身不携带 terminal 信号，不会因此重新提醒。
    if (this.received.size > 1024) this.received.delete(this.received.keys().next().value!);
    this.completions.set(key, { target, updatedAt: meta.updatedAt, left: false, written: false });
  }

  private enqueue(key: string, command: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(key) ?? Promise.resolve();
    const operation = previous.catch(() => undefined).then(command);
    const settled = operation
      .catch((error: unknown) => this.ports.failed(error))
      .finally(() => {
        if (this.queues.get(key) === settled) this.queues.delete(key);
      });
    this.queues.set(key, settled);
    return settled;
  }

  private flush(): Promise<void> {
    return Promise.all(
      [...this.completions].map(([key, entry]) =>
        this.enqueue(key, async () => {
          while (
            !this.disposed &&
            this.completions.get(key) === entry &&
            entry.left &&
            !entry.written &&
            entry.rejectedVersion !== entry.updatedAt
          ) {
            // 本次调用的比较版本必须冻结；在途标题事件可以推进记录，不能改写回包的归属依据。
            const attemptedVersion = entry.updatedAt;
            const meta = await this.ports.service(entry.target).setTaskUnread({
              taskId: entry.target.taskId,
              workspacePath: entry.target.workspacePath,
              workspaceIdentity: entry.target.workspaceIdentity,
              unread: true,
              expectedUpdatedAt: attemptedVersion,
            });
            if (this.completions.get(key) !== entry) {
              // 补写在途时已进入新一轮；只清除已经实际看过的旧 marker，不占用新完成的记录。
              if (meta.unreadAt !== undefined && this.ports.isViewing(entry.target))
                await this.ports.service(entry.target).setTaskUnread({
                  taskId: entry.target.taskId,
                  workspacePath: entry.target.workspacePath,
                  workspaceIdentity: entry.target.workspaceIdentity,
                  unread: false,
                  expectedUnreadAt: meta.unreadAt,
                });
              return;
            }
            // Host 拒绝旧版本时不能把别的轮次的 marker 当成本次补写结果来清除。
            if (
              meta.updatedAt !== attemptedVersion ||
              (meta.status !== "completed" && meta.status !== "error") ||
              meta.unreadAt === undefined
            ) {
              if (meta.status !== "completed" && meta.status !== "error") {
                this.completions.delete(key);
                return;
              }
              // 只有有序事件已经证明这仍是同一完成的新版本，才沿原命令顺序重试。
              // 比较失败回包本身不能制造新的完成；相同版本等待新的事件后再尝试。
              entry.rejectedVersion = attemptedVersion;
              continue;
            }
            entry.written = true;
            entry.marker = meta.unreadAt;
            await this.ports.changed();
          }
        }),
      ),
    ).then(() => undefined);
  }

  async leave(): Promise<void> {
    for (const entry of this.completions.values()) entry.left = true;
    await this.flush();
  }

  async focus(): Promise<void> {
    // 聚焦只重试曾经离开后的补写，聚焦期间刚收到的完成不会被新造为未读。
    await this.flush();
    await Promise.all(
      [...this.completions].map(([key, entry]) =>
        this.enqueue(key, async () => {
          if (
            this.disposed ||
            this.completions.get(key) !== entry ||
            !entry.written ||
            entry.marker === undefined ||
            !this.ports.isViewing(entry.target)
          )
            return;
          await this.ports.service(entry.target).setTaskUnread({
            taskId: entry.target.taskId,
            workspacePath: entry.target.workspacePath,
            workspaceIdentity: entry.target.workspaceIdentity,
            unread: false,
            expectedUnreadAt: entry.marker,
          });
          if (this.completions.get(key) === entry) this.completions.delete(key);
          await this.ports.changed();
        }),
      ),
    );
  }

  dispose(): void {
    this.disposed = true;
    this.completions.clear();
    this.received.clear();
  }
}
