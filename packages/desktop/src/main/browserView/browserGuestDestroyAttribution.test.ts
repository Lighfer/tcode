import assert from "node:assert/strict";
import test from "node:test";
import {
  GuestDestroyAttributionTracker,
  type GuestDestroyTabFacts,
} from "./browserGuestDestroyAttribution.js";

/** 线上日志里崩溃前最后一个被销毁的 guest 与它所属的 tab。 */
const TAB_ID = "iab-tab:b5aa5a30-3af9-496a-b484-2e87471bc637";
const GUEST_ID = "8";

function createClock(startMs = 1_794_194_340_000) {
  let current = startMs;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

function createGuest(): object {
  return {};
}

function attachedTabFacts(overrides: Partial<GuestDestroyTabFacts> = {}): GuestDestroyTabFacts {
  return {
    tabId: TAB_ID,
    cdpAttached: true,
    tabLifecycle: "active",
    origin: "agent",
    guestLifecycle: "attached",
    pendingCdpCommands: 0,
    ...overrides,
  };
}

/** 复现线上序列：attach 后 Page.enable，再下发一次截图命令。 */
function attachAndScreenshot(
  tracker: GuestDestroyAttributionTracker,
  clock: { advance(ms: number): void },
  guest: object,
) {
  tracker.registerGuest(guest, GUEST_ID);
  tracker.recordCdpCommand(guest, "Page.enable");
  clock.advance(300);
  tracker.recordCdpCommand(guest, "Page.captureScreenshot");
}

test("截图后 0.4 秒销毁且 CDP 仍 attached：没有 Main 侧原因，归因行给出最近命令与间隔", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  attachAndScreenshot(tracker, clock, guest);

  clock.advance(400);

  assert.equal(
    tracker.describeCdpAttachedDestroy(guest, attachedTabFacts()),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=8 trigger=unattributed ` +
      "tabLifecycle=active origin=agent guestLifecycle=attached pending=0 " +
      "lastCdpMethod=Page.captureScreenshot msSinceLastCdp=400 mainClosed=false renderGone=none",
  );
});

test("截图后 1.2 秒销毁（早于 1.5 秒空闲释放）：间隔随时间增长，其余字段不变", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  attachAndScreenshot(tracker, clock, guest);

  clock.advance(1_200);

  assert.equal(
    tracker.describeCdpAttachedDestroy(guest, attachedTabFacts()),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=8 trigger=unattributed ` +
      "tabLifecycle=active origin=agent guestLifecycle=attached pending=0 " +
      "lastCdpMethod=Page.captureScreenshot msSinceLastCdp=1200 mainClosed=false renderGone=none",
  );
});

test("命令仍在途时销毁：pending 如实输出，间隔从最近一条命令开始计", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  attachAndScreenshot(tracker, clock, guest);

  clock.advance(400);
  tracker.recordCdpCommand(guest, "Runtime.evaluate");
  clock.advance(80);

  assert.equal(
    tracker.describeCdpAttachedDestroy(guest, attachedTabFacts({ pendingCdpCommands: 1 })),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=8 trigger=unattributed ` +
      "tabLifecycle=active origin=agent guestLifecycle=attached pending=1 " +
      "lastCdpMethod=Runtime.evaluate msSinceLastCdp=80 mainClosed=false renderGone=none",
  );
});

test("Main 自己关闭的 guest 归因为 main-close", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  attachAndScreenshot(tracker, clock, guest);
  tracker.recordMainClose(guest);

  clock.advance(5);

  assert.equal(
    tracker.describeCdpAttachedDestroy(
      guest,
      attachedTabFacts({ tabLifecycle: "closed", guestLifecycle: "detaching" }),
    ),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=8 trigger=main-close ` +
      "tabLifecycle=closed origin=agent guestLifecycle=detaching pending=0 " +
      "lastCdpMethod=Page.captureScreenshot msSinceLastCdp=5 mainClosed=true renderGone=none",
  );
});

test("Main 已收到 render-process-gone 却仍带着 CDP 销毁：归因为 render-process-gone 并带上退出原因", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  attachAndScreenshot(tracker, clock, guest);
  tracker.recordRenderProcessGone(guest, "crashed");

  clock.advance(5);

  assert.equal(
    tracker.describeCdpAttachedDestroy(guest, attachedTabFacts({ guestLifecycle: "detaching" })),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=8 trigger=render-process-gone ` +
      "tabLifecycle=active origin=agent guestLifecycle=detaching pending=0 " +
      "lastCdpMethod=Page.captureScreenshot msSinceLastCdp=5 mainClosed=false renderGone=crashed",
  );
});

test("Main 关闭与 render-process-gone 同时存在时，以 Main 主动关闭为准", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  attachAndScreenshot(tracker, clock, guest);
  tracker.recordRenderProcessGone(guest, "oom");
  tracker.recordMainClose(guest);

  clock.advance(5);

  assert.equal(
    tracker.describeCdpAttachedDestroy(guest, attachedTabFacts()),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=8 trigger=main-close ` +
      "tabLifecycle=active origin=agent guestLifecycle=attached pending=0 " +
      "lastCdpMethod=Page.captureScreenshot msSinceLastCdp=5 mainClosed=true renderGone=oom",
  );
});

test("销毁时 CDP 已释放：不输出归因行", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  attachAndScreenshot(tracker, clock, guest);

  clock.advance(1_600);

  assert.equal(
    tracker.describeCdpAttachedDestroy(guest, attachedTabFacts({ cdpAttached: false })),
    null,
  );
});

test("guest 从未下发过 CDP 命令：最近命令与间隔输出 none", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const guest = createGuest();
  tracker.registerGuest(guest, GUEST_ID);

  assert.equal(
    tracker.describeCdpAttachedDestroy(guest, attachedTabFacts()),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=8 trigger=unattributed ` +
      "tabLifecycle=active origin=agent guestLifecycle=attached pending=0 " +
      "lastCdpMethod=none msSinceLastCdp=none mainClosed=false renderGone=none",
  );
});

test("同一 tab 换代后，旧 guest 的命令、关闭与退出记录不会串到新 guest", () => {
  const clock = createClock();
  const tracker = new GuestDestroyAttributionTracker(clock.now);
  const previousGuest = createGuest();
  attachAndScreenshot(tracker, clock, previousGuest);
  tracker.recordMainClose(previousGuest);
  tracker.recordRenderProcessGone(previousGuest, "crashed");

  const currentGuest = createGuest();
  clock.advance(2_000);
  tracker.registerGuest(currentGuest, "9");
  tracker.recordCdpCommand(currentGuest, "Page.enable");
  clock.advance(120);

  assert.equal(
    tracker.describeCdpAttachedDestroy(currentGuest, attachedTabFacts()),
    `[browser-use] guest 销毁时 CDP 仍为 attached tabId=${TAB_ID} guestId=9 trigger=unattributed ` +
      "tabLifecycle=active origin=agent guestLifecycle=attached pending=0 " +
      "lastCdpMethod=Page.enable msSinceLastCdp=120 mainClosed=false renderGone=none",
  );
});
