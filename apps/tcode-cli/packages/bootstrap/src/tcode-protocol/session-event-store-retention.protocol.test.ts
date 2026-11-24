// sessionEventStore 保留与轻量内存诊断统计契约（含 includeEventStats、close 删除与 idle prune）。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InMemorySessionEventStore,
  SessionEventType,
  type SessionEvent,
  type SessionId,
  type SessionProjection,
} from "@tcode/contracts";
import {
  tcodeProtocolMethods,
  tcodeSessionEventsResultSchema,
  tcodeSessionStateSnapshotSchema,
  type TCodeProtocolMessage,
} from "@tcode/shared";
import type { TCodeApp, TCodeAppOptions } from "../app/types.js";
import { TCodeProtocolAgentServer } from "./server.js";

const tempRoots: string[] = [];

afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function requestResult(server: TCodeProtocolAgentServer, message: TCodeProtocolMessage) {
  const response = await server.handleMessage(message);
  if (!response || !("result" in response)) {
    throw new Error(`Expected protocol success response: ${JSON.stringify(response)}`);
  }
  return response.result;
}

interface Harness {
  server: TCodeProtocolAgentServer;
  workspacePath: string;
  stores: InMemorySessionEventStore[];
  factoryCalls: string[];
  eventStore: () => TCodeAppOptions["eventStore"];
  liveSink: () => ((event: SessionEvent) => void | Promise<void>) | undefined;
  dispose: () => Promise<void>;
}

function createFakeApp(
  options: Omit<TCodeAppOptions, "providerRegistry"> | undefined,
  onSubscribeEvents: (sink: { onSessionEvent(event: SessionEvent): void | Promise<void> }) => void,
): TCodeApp {
  const sessionId = (options?.sessionId ?? "sess_retention") as SessionId;
  const traceId = options?.traceContext?.traceId ?? ("trace_retention" as never);
  return {
    sessionId,
    traceId,
    getMode: () => options?.runtimeConfig?.mode ?? "build",
    getModel: () => "glm/glm-4.6",
    getLocale: () => "en-US",
    getTheme: () => "auto",
    getDefaultThoughtLevel: () => "medium",
    getThoughtLevel: () => "medium",
    listModels: () => [],
    listThoughtLevels: () => ["medium"],
    listCustomCommands: async () => [],
    listMcpServers: async () => ({}),
    listPlugins: async () => ({ loaded: [], failed: [] }) as never,
    readTodos: async () => [],
    readTarget: async () => null,
    loadSessionTranscript: async () => [],
    resume: async () => ({
      directory: options?.runtimeConfig?.workingDirectory ?? join(tmpdir(), "retention"),
      interruptedToolCount: 0,
      messageCount: 0,
      partCount: 0,
      persistedMessagesReloadRequired: false,
      restoredMessages: [],
      traceId,
    }),
    close: async () => {},
    runtime: {
      beginShutdown: () => {},
      hasResidencyBlockingWork: () => false,
      hasActiveOrQueuedTurnWork: () => false,
      hasRunningBackgroundTasks: () => false,
      isSessionPersisted: () => false,
      getActiveTurnInfo: () => undefined,
      getSessionModelSelection: () => undefined,
      subscribeEvents: (sink: { onSessionEvent(event: SessionEvent): void | Promise<void> }) => {
        onSubscribeEvents(sink);
        return () => {};
      },
      subscribeContextCompositionChanged: () => () => {},
      getProjection: async (): Promise<SessionProjection> =>
        ({
          activeToolCalls: [],
          backgroundTasks: [],
          contextUsed: 0,
          contextWindow: 128_000,
          createdAt: new Date(1),
          id: sessionId,
          mode: "build",
          pendingPermissions: [],
          pendingSteerInputs: [],
          status: "idle",
          streamingToolLedger: [],
          target: null,
          totalTokenCount: 0,
          turnCount: 0,
          updatedAt: new Date(1),
        }) as unknown as SessionProjection,
    },
  } as unknown as TCodeApp;
}

function createHarness(): Harness {
  const root = mkdtempSync(join(tmpdir(), "tcode-event-retention-"));
  tempRoots.push(root);
  const workspacePath = join(root, "workspace");
  const stores: InMemorySessionEventStore[] = [];
  const factoryCalls: string[] = [];
  let eventStore: TCodeAppOptions["eventStore"];
  let liveSink: ((event: SessionEvent) => void | Promise<void>) | undefined;
  const controller = new AbortController();
  const server = new TCodeProtocolAgentServer({
    cwd: workspacePath,
    env: {
      TCODE_DATA_BASE_DIR: root,
      TCODE_STORAGE_DIR: join(root, ".tcode"),
      TCODE_LOG_DIR: join(root, ".tcode", "cli", "log"),
      HOME: root,
      USERPROFILE: root,
    },
    pluginDiscovery: {
      invalidate() {},
      async discoverPlugins() {
        return {
          commandRoots: [],
          diagnostics: [],
          hooks: {},
          mcpServers: {},
          plugins: [],
          skillRoots: [],
        };
      },
    },
    pluginPreparation: {
      signal: controller.signal,
      startupDegraded: false,
      resolvePlugins: (fn) => fn(),
      prepare: async () => [],
      invalidate() {},
      async dispose() {},
    },
    createSessionEventStore: (sessionId) => {
      factoryCalls.push(sessionId);
      const store = new InMemorySessionEventStore();
      stores.push(store);
      return store;
    },
    createTCodeApp: (options) => {
      eventStore = options?.eventStore;
      return createFakeApp(options, (sink) => {
        liveSink = sink.onSessionEvent;
      });
    },
    version: "test-version",
  });
  server.setNotificationSink((message) => {
    if (
      "id" in message &&
      message.method === tcodeProtocolMethods.sessionRequestRuntimePreferences
    ) {
      void server.handleMessage({
        id: message.id,
        result: { nativeSearchEnhancementsEnabled: true, memoryEnabled: true },
      });
    }
  });
  return {
    server,
    workspacePath,
    stores,
    factoryCalls,
    eventStore: () => eventStore,
    liveSink: () => liveSink,
    dispose: async () => {
      await server.shutdown();
      server.disposeProjections();
    },
  };
}

async function createSubscribedSession(harness: Harness): Promise<string> {
  const created = tcodeSessionStateSnapshotSchema.parse(
    await requestResult(harness.server, {
      id: 1,
      method: tcodeProtocolMethods.sessionCreate,
      params: {
        workspace: { workspacePath: harness.workspacePath, workspaceKey: harness.workspacePath },
      },
    }),
  );
  await requestResult(harness.server, {
    id: 2,
    method: tcodeProtocolMethods.sessionSubscribe,
    params: {
      sessionId: created.session.sessionId,
      deliveryKind: "desktop-continuous",
      includeSnapshot: false,
    },
  });
  return created.session.sessionId;
}

describe("session event store retention (protocol)", () => {
  it("分配诊断的轻量计数不遍历历史事件，完整统计保留既有字段", async () => {
    const h = createHarness();
    try {
      await createSubscribedSession(h);
      const readStats = vi.spyOn(h.stores[0]!, "getStats").mockReturnValue({
        sessions: 1,
        events: 23,
        evictedEvents: 2,
        retainedTransient: 3,
      });
      const cheap = h.server.collectMemoryDiagnostics({ includeEventStats: false });
      expect(cheap.sessions).toBe(1);
      expect(cheap).not.toHaveProperty("eventRows");
      expect(readStats).not.toHaveBeenCalled();
      expect(h.server.collectMemoryDiagnostics()).toMatchObject({
        sessions: 1,
        eventRows: 23,
        eventEvicted: 2,
        eventTransientRetained: 3,
      });
      expect(readStats).toHaveBeenCalledTimes(1);
    } finally {
      await h.dispose();
    }
  });

  it("RET-006 record 使用注入的 event store 工厂，session/close 后调用 deleteSession", async () => {
    const harness = createHarness();
    try {
      const sessionId = await createSubscribedSession(harness);

      expect(harness.factoryCalls).toEqual([sessionId]);
      expect(harness.eventStore()).toBe(harness.stores[0]);
      const deleteSpy = vi.spyOn(harness.stores[0]!, "deleteSession");

      await requestResult(harness.server, {
        id: 3,
        method: tcodeProtocolMethods.sessionClose,
        params: { sessionId },
      });

      expect(deleteSpy).toHaveBeenCalledWith(sessionId);
    } finally {
      await harness.dispose();
    }
  });

  it("RET-007 上一 turn 的 delta 在下一 turn 开始后不再回放，协议 seq 仍严格递增", async () => {
    const harness = createHarness();
    try {
      const sessionId = await createSubscribedSession(harness);
      const store = harness.stores[0]!;
      const emitStoredEvent = async (event: SessionEvent) => {
        const eventStore = harness.eventStore();
        const liveSink = harness.liveSink();
        if (!eventStore || !liveSink) {
          throw new Error("Expected fake app event sink to be wired");
        }
        const storedEvent = await eventStore.append(event);
        await liveSink(storedEvent);
      };
      const base = (id: string, turnId: string) => ({
        id: id as SessionEvent["id"],
        sessionId: sessionId as SessionId,
        sequenceNumber: 0,
        timestamp: new Date(7),
        traceId: "trace_retention" as SessionEvent["traceId"],
        turnId: turnId as SessionEvent["turnId"],
      });
      const turnComplete = {
        duration: 1,
        response: "done",
        resultType: "success",
        tokenCount: 2,
        toolCallCount: 0,
      };

      await emitStoredEvent({
        ...base("evt_t1_started", "turn_1"),
        payload: { turnNumber: 1, input: "hi" },
        type: SessionEventType.TurnStarted,
      });
      for (let index = 1; index <= 3; index += 1) {
        await emitStoredEvent({
          ...base(`evt_t1_delta_${index}`, "turn_1"),
          payload: { delta: `d${index}`, done: false, kind: "text_delta" },
          type: SessionEventType.ModelStreaming,
        });
      }
      await emitStoredEvent({
        ...base("evt_t1_complete", "turn_1"),
        payload: turnComplete,
        type: SessionEventType.TurnComplete,
      });

      const beforeNextTurn = tcodeSessionEventsResultSchema.parse(
        await requestResult(harness.server, {
          id: 10,
          method: tcodeProtocolMethods.sessionEvents,
          params: { sessionId, afterSeq: 0 },
        }),
      );
      expect(beforeNextTurn.events.some((event) => event.type === "model.streaming")).toBe(true);
      expect(store.getStats().evictedEvents).toBe(0);

      await emitStoredEvent({
        ...base("evt_t2_started", "turn_2"),
        payload: { turnNumber: 2, input: "again" },
        type: SessionEventType.TurnStarted,
      });

      const afterNextTurn = tcodeSessionEventsResultSchema.parse(
        await requestResult(harness.server, {
          id: 11,
          method: tcodeProtocolMethods.sessionEvents,
          params: { sessionId, afterSeq: 0 },
        }),
      );
      expect(afterNextTurn.events.some((event) => event.type === "model.streaming")).toBe(false);
      expect(afterNextTurn.events.map((event) => event.eventId)).toEqual(
        expect.arrayContaining(["evt_t1_started", "evt_t1_complete", "evt_t2_started"]),
      );
      const seqs = afterNextTurn.events.map((event) => event.seq);
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
      expect(new Set(seqs).size).toBe(seqs.length);
      expect(store.getStats()).toMatchObject({ evictedEvents: 3, retainedTransient: 0 });
      expect(await store.getLatestSequenceNumber(sessionId as SessionId)).toBeGreaterThanOrEqual(6);
    } finally {
      await harness.dispose();
    }
  });

  it("RET-010 turn 结束后没有后继 turn：超过 grace 由 60s 节拍的 pruneSessionEventStores 淘汰", async () => {
    const harness = createHarness();
    try {
      const sessionId = await createSubscribedSession(harness);
      const store = harness.stores[0]!;
      const emitStoredEvent = async (event: SessionEvent) => {
        const eventStore = harness.eventStore();
        const liveSink = harness.liveSink();
        if (!eventStore || !liveSink) {
          throw new Error("Expected fake app event sink to be wired");
        }
        await liveSink(await eventStore.append(event));
      };
      const base = (id: string) => ({
        id: id as SessionEvent["id"],
        sessionId: sessionId as SessionId,
        sequenceNumber: 0,
        timestamp: new Date(7),
        traceId: "trace_retention_prune" as SessionEvent["traceId"],
        turnId: "turn_only" as SessionEvent["turnId"],
      });
      await emitStoredEvent({
        ...base("evt_only_started"),
        payload: { turnNumber: 1, input: "hi" },
        type: SessionEventType.TurnStarted,
      });
      await emitStoredEvent({
        ...base("evt_only_delta"),
        payload: { delta: "d", done: false, kind: "text_delta" },
        type: SessionEventType.ModelStreaming,
      });
      await emitStoredEvent({
        ...base("evt_only_complete"),
        payload: {
          duration: 1,
          response: "done",
          resultType: "success",
          tokenCount: 1,
          toolCallCount: 0,
        },
        type: SessionEventType.TurnComplete,
      });

      expect(harness.server.pruneSessionEventStores(Date.now() + 60_000)).toBe(0);
      expect(store.getStats().retainedTransient).toBe(1);
      expect(harness.server.pruneSessionEventStores(Date.now() + 3 * 60_000)).toBe(1);
      const replayed = tcodeSessionEventsResultSchema.parse(
        await requestResult(harness.server, {
          id: 20,
          method: tcodeProtocolMethods.sessionEvents,
          params: { sessionId, afterSeq: 0 },
        }),
      );
      expect(replayed.events.some((event) => event.type === "model.streaming")).toBe(false);
      expect(replayed.events.map((event) => event.eventId)).toEqual(
        expect.arrayContaining(["evt_only_started", "evt_only_complete"]),
      );
    } finally {
      await harness.dispose();
    }
  });
});
