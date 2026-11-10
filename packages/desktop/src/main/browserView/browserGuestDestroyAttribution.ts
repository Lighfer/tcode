/**
 * guest 销毁归因所需的 Main 侧事实。
 *
 * guest WebContents 在 CDP 仍 attached 时被销毁，是主进程原生崩溃的前置条件（崩溃链见
 * browserGuestManager.spec.md）。销毁之后 native 状态不可读（isAttached()、isCrashed() 抛
 * "Object has been destroyed"，guest.id 同样不能再读），事后只能依赖 Main 在销毁前记下的事实。
 *
 * 本类只记录事实并拼装一行日志，不决定任何行为；detach 的时机和守卫分层仍由
 * BrowserGuestManager 负责。记录以 guest 对象为键存放在 WeakMap 里，guest 被回收时记录随之释放，
 * 不需要额外清理；只在 Main 线程同步调用，没有并发访问。
 */

/**
 * 销毁来源。只包含 Main 能直接观察到的原因；两者都没有时说明销毁不是 Main 发起的，
 * 可能来自 Renderer 卸载 `<webview>` 节点、页面自行关闭、宿主页面导航或 Chromium 终止。
 */
export type GuestDestroyTrigger = "main-close" | "render-process-gone" | "unattributed";

/** guest 销毁瞬间 tab 上的事实，由调用方在 destroyed 事件里同步读取。 */
export interface GuestDestroyTabFacts {
  tabId: string;
  /** Main 记录的 CDP attach 状态；销毁后无法向 native 查询，只能使用这份记录。 */
  cdpAttached: boolean;
  tabLifecycle: string;
  origin: string;
  guestLifecycle: string;
  /** 尚未 settle 的 debugger.sendCommand 数量。 */
  pendingCdpCommands: number;
}

interface GuestDestroyRecord {
  guestId: string;
  lastCdp?: { method: string; startedAtMs: number };
  mainClosed: boolean;
  renderGoneReason?: string;
}

export class GuestDestroyAttributionTracker {
  private readonly records = new WeakMap<object, GuestDestroyRecord>();

  constructor(private readonly now: () => number) {}

  /** guest 绑定到 tab 时登记 id；重复登记同一个 guest 没有副作用。 */
  registerGuest(guest: object, guestId: string): void {
    this.recordOf(guest).guestId = guestId;
  }

  /** 每条经 debugger.sendCommand 下发的命令开始时调用，只保留最近一条的方法与开始时间。 */
  recordCdpCommand(guest: object, method: string): void {
    this.recordOf(guest).lastCdp = { method, startedAtMs: this.now() };
  }

  /** Main 即将主动关闭该 guest 时调用，须早于 guest.close()。 */
  recordMainClose(guest: object): void {
    this.recordOf(guest).mainClosed = true;
  }

  /** Main 收到该 guest 的 render-process-gone 时调用，reason 为 Electron 给出的退出原因。 */
  recordRenderProcessGone(guest: object, reason: string): void {
    this.recordOf(guest).renderGoneReason = reason;
  }

  /**
   * 生成「销毁时 CDP 仍 attached」的归因日志行；CDP 已经释放时返回 null。
   *
   * 间隔 msSinceLastCdp 从最近一条命令的开始时间算起，配合 pending 可区分
   * 「命令仍在途」与「命令已结束、只是尚未触发空闲释放」。
   */
  describeCdpAttachedDestroy(guest: object, facts: GuestDestroyTabFacts): string | null {
    if (!facts.cdpAttached) return null;

    const record = this.recordOf(guest);
    const trigger = resolveTrigger(record);
    const lastCdpMethod = record.lastCdp?.method ?? "none";
    const msSinceLastCdp = record.lastCdp
      ? String(Math.max(0, this.now() - record.lastCdp.startedAtMs))
      : "none";

    return (
      `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${facts.tabId} guestId=${record.guestId} ` +
      `trigger=${trigger} tabLifecycle=${facts.tabLifecycle} origin=${facts.origin} ` +
      `guestLifecycle=${facts.guestLifecycle} pending=${facts.pendingCdpCommands} ` +
      `lastCdpMethod=${lastCdpMethod} msSinceLastCdp=${msSinceLastCdp} ` +
      `mainClosed=${record.mainClosed} renderGone=${record.renderGoneReason ?? "none"}`
    );
  }

  private recordOf(guest: object): GuestDestroyRecord {
    let record = this.records.get(guest);
    if (!record) {
      record = { guestId: "?", mainClosed: false };
      this.records.set(guest, record);
    }
    return record;
  }
}

/** Main 主动关闭优先于 render-process-gone：主动关闭是 Main 自己做出的决定，退出事件只是伴随现象。 */
function resolveTrigger(record: GuestDestroyRecord): GuestDestroyTrigger {
  if (record.mainClosed) return "main-close";
  if (record.renderGoneReason !== undefined) return "render-process-gone";
  return "unattributed";
}
