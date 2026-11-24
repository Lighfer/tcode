import { randomUUID } from "node:crypto";
import type { MessageWithParts } from "@tcode/contracts";
import type { ConversationSnapshot } from "@tcode/shared/tcode-protocol-v4";
import {
  createColdSessionReadyOperation,
  type ColdSessionResumeCoordinator,
} from "./cold-session-resume.js";
import type { ConversationTopicPublisher } from "./conversation-topic-publisher.js";
/** 只协调 Gateway 既有 flight 登记；记录、生命周期与权限仍由原 owner 持有。 */
export function runSessionInitializationFlight<T>(options: {
  sessionId: string;
  initialize: () => Promise<T>;
  hydrate: (value: T) => Promise<ConversationTopicPublisher>;
  isDisposed: () => boolean;
  flights: Map<string, Promise<ConversationTopicPublisher>>;
  ensurePublisher: () => ConversationTopicPublisher;
  publish: (
    publisher: ConversationTopicPublisher,
    state: NonNullable<ConversationSnapshot["runtimeInitialization"]>,
  ) => void;
}): Promise<T> {
  const { sessionId, initialize, hydrate } = options;
  if (options.isDisposed()) return Promise.reject(new Error("会话网关已关闭"));
  if (options.flights.has(sessionId)) return Promise.reject(new Error("会话正在初始化"));
  const attemptId = randomUUID();
  options.publish(options.ensurePublisher(), { status: "initializing", attemptId });
  const work = Promise.resolve().then(initialize);
  const ready = work.then(async (value) => {
    if (options.isDisposed() || options.flights.get(sessionId) !== ready)
      throw new Error("会话初始化已失效");
    const publisher = await hydrate(value);
    if (options.isDisposed() || options.flights.get(sessionId) !== ready)
      throw new Error("会话初始化已失效");
    options.publish(publisher, { status: "ready", attemptId });
    return publisher;
  });
  options.flights.set(sessionId, ready);
  const clear = () => {
    if (options.flights.get(sessionId) === ready) options.flights.delete(sessionId);
  };
  void ready.then(clear, (error) => {
    if (!options.isDisposed() && options.flights.get(sessionId) === ready)
      options.publish(options.ensurePublisher(), {
        status: "failed",
        attemptId,
        reasonCode: "fault.runtimeInitializationFailed",
        message: error instanceof Error ? error.message : String(error),
      });
    clear();
  });
  return work.then(async (value) => {
    await ready;
    return value;
  });
}

/**
 * 调度冷恢复 READY 单飞：
 * - 已完成首次 hydration 的活会话（如 detached child 触发 fileRewindPreview）仅唤醒 runtime 并
 *   复用既有投影，不发布 runtimeInitialization，避免推进 revision 导致调用方 baseRevision 失效；
 * - 未水合会话走标准初始化 flight，并在完成后发布 ready。
 */
export function dispatchColdSessionReady(options: {
  sessionId: string;
  flights: Map<string, Promise<ConversationTopicPublisher>>;
  reuseExistingHydrated: boolean;
  coldResume: ColdSessionResumeCoordinator;
  resumeArgs: Parameters<ColdSessionResumeCoordinator["ensureResumed"]>;
  hydrate: (messages: MessageWithParts[] | undefined) => Promise<ConversationTopicPublisher>;
  isDisposed: () => boolean;
  ensurePublisher: () => ConversationTopicPublisher;
  publish: (
    publisher: ConversationTopicPublisher,
    state: NonNullable<ConversationSnapshot["runtimeInitialization"]>,
  ) => void;
}): Promise<ConversationTopicPublisher> {
  const existing = options.flights.get(options.sessionId);
  if (existing) return existing;
  if (options.reuseExistingHydrated) {
    return createColdSessionReadyOperation(
      options.coldResume,
      options.resumeArgs,
      options.hydrate,
      options.flights,
    );
  }
  return runSessionInitializationFlight({
    sessionId: options.sessionId,
    initialize: () =>
      createColdSessionReadyOperation(options.coldResume, options.resumeArgs, options.hydrate),
    hydrate: (publisher) => Promise.resolve(publisher),
    flights: options.flights,
    isDisposed: options.isDisposed,
    ensurePublisher: options.ensurePublisher,
    publish: options.publish,
  });
}
