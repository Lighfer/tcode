// Main 侧的扩展进程监管器：负责崩溃恢复、崩溃预算、存活探测、环境白名单与 Window Host 配对。
import { MessageChannelMain, utilityProcess as electronUtilityProcess } from "electron";
import type { UtilityProcess as ElectronUtilityProcess } from "electron";
import {
  extensionHostToMainMessageSchema,
  extensionWindowToMainMessageSchema,
  type ExtensionHostStatus,
  type ExtensionLogLevel,
  type MainToExtensionHostMessage,
  type MainToExtensionWindowMessage,
} from "@tcode/shared/extension-host";
import type {
  ExtensionHostNetworkSettings,
  ExtensionHostSupervisor,
  ExtensionHostSupervisorDeps,
} from "#src/extension-host/contract.js";
import { extensionHostModulePath } from "#src/main/desktopRuntimeEnv.js";
import {
  buildExtensionHostEnv,
  createExtensionLogBuffer,
  describeNetworkSources,
  EXTENSION_HOST_ENV_ALLOWLIST,
} from "#src/main/extensionHostEnv.js";

export { EXTENSION_HOST_ENV_ALLOWLIST, buildExtensionHostEnv };

const CRASH_WINDOW_MS = 5 * 60_000;
const RESTART_BACKOFF_MS = [1_000, 2_000, 4_000] as const;
const MAX_AUTO_RESTARTS = RESTART_BACKOFF_MS.length;
const PROBE_INTERVAL_MS = 5_000;
const PROBE_MAX_MISSES = 3;
const DISPOSE_FORCE_KILL_MS = 1_500;

interface WindowHostEntry {
  ready: boolean;
}

type ExitIntent = "planned" | "dispose" | "unresponsive";

/** 创建 Main 侧扩展进程监管器，管理子进程生命周期及 Window Host 桥接。 */
export function createExtensionHostSupervisor(
  deps: ExtensionHostSupervisorDeps,
): ExtensionHostSupervisor {
  const { logger } = deps;
  const windowHosts = new Map<ElectronUtilityProcess, WindowHostEntry>();
  let paired: ElectronUtilityProcess | null = null;
  let child: ElectronUtilityProcess | null = null;
  let childReady = false;
  let gen = 0;
  let status: ExtensionHostStatus = { state: "starting", gen: 0 };
  let crashTimes: number[] = [];
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let probeTimer: ReturnType<typeof setInterval> | null = null;
  let probeSeq = 0;
  let awaitingProbe = false;
  let probeMisses = 0;
  let exitIntent: ExitIntent | null = null;
  let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
  let disposing = false;
  let disposePromise: Promise<void> | null = null;

  const prefix = (target = gen) => `[extension-host] gen=${target}`;

  const postToWindowHost = (
    host: ElectronUtilityProcess,
    message: MainToExtensionWindowMessage,
    transfer?: Electron.MessagePortMain[],
  ) => {
    try {
      host.postMessage(message, transfer);
    } catch (error) {
      logger.warn(`${prefix()} post to window host failed:`, error);
    }
  };

  const logBuffer = createExtensionLogBuffer((entries) => {
    for (const [host, entry] of windowHosts) {
      if (entry.ready) postToWindowHost(host, { type: "extension-host/logs", entries });
    }
  });

  const log = (
    level: ExtensionLogLevel,
    message: string,
    options: { gen?: number; pluginId?: string } = {},
  ) => {
    const target = options.gen ?? gen;
    logger[level](
      `${prefix(target)}${options.pluginId ? ` [${options.pluginId}]` : ""} ${message}`,
    );
    logBuffer.append(level, message, target, options.pluginId);
  };

  const postToChild = (
    message: MainToExtensionHostMessage,
    transfer?: Electron.MessagePortMain[],
  ) => {
    try {
      child?.postMessage(message, transfer);
    } catch (error) {
      logger.warn(`${prefix()} post to extension host failed:`, error);
    }
  };

  const setStatus = (next: ExtensionHostStatus) => {
    status = next;
    log("info", `status=${next.state}${next.reason ? ` reason=${next.reason}` : ""}`, {
      gen: next.gen,
    });
    for (const [host, entry] of windowHosts) {
      if (entry.ready) postToWindowHost(host, { type: "extension-host/status", status });
    }
  };

  /** 同一时刻只给一个 Window Host 牵线；当前没有时，给下一个就绪的 Window Host。 */
  const pair = () => {
    if (!child || !childReady || disposing) return;
    const target =
      paired && windowHosts.get(paired)?.ready
        ? paired
        : ([...windowHosts].find(([, entry]) => entry.ready)?.[0] ?? null);
    if (!target) return;
    const { port1, port2 } = new MessageChannelMain();
    postToWindowHost(target, { type: "extension-host/pair", gen }, [port1]);
    postToChild({ type: "extension-host/attach-window", gen }, [port2]);
    paired = target;
    log("info", `paired window host pid=${target.pid ?? "unknown"}`);
  };

  const stopProbe = () => {
    if (probeTimer) clearInterval(probeTimer);
    probeTimer = null;
    awaitingProbe = false;
    probeMisses = 0;
  };

  const startProbe = (target: ElectronUtilityProcess) => {
    stopProbe();
    probeTimer = setInterval(() => {
      if (child !== target) return;
      if (awaitingProbe) {
        probeMisses += 1;
        if (probeMisses >= PROBE_MAX_MISSES) {
          log(
            "error",
            `unresponsive: ${probeMisses} probes missed in ${(probeMisses * PROBE_INTERVAL_MS) / 1000}s, killing pid=${target.pid ?? "unknown"}`,
          );
          stopProbe();
          exitIntent = "unresponsive";
          target.kill();
          return;
        }
      }
      probeSeq += 1;
      awaitingProbe = true;
      postToChild({ type: "extension-host/probe", seq: probeSeq });
    }, PROBE_INTERVAL_MS);
  };

  const relayStream = (
    stream: NodeJS.ReadableStream | null | undefined,
    level: "info" | "warn",
  ) => {
    stream?.on("data", (data: Buffer) => {
      for (const line of data.toString().split(/\r?\n/)) {
        if (line.trim()) log(level, `[${level === "info" ? "stdout" : "stderr"}] ${line}`);
      }
    });
  };

  const readNetworkSettings = async (): Promise<ExtensionHostNetworkSettings> => {
    if (!deps.readNetworkSettings) return {};
    try {
      return await deps.readNetworkSettings();
    } catch (error) {
      log(
        "warn",
        `network settings unavailable; using the main process environment (${error instanceof Error ? error.name : "unknown"})`,
      );
      return {};
    }
  };

  const spawn = () => {
    if (disposing) return;
    restartTimer = null;
    gen += 1;
    const myGen = gen;
    childReady = false;
    setStatus({ state: "starting", gen: myGen });
    void readNetworkSettings().then((network) => {
      if (disposing || gen !== myGen) return;
      fork(myGen, network);
    });
  };

  const fork = (myGen: number, network: ExtensionHostNetworkSettings) => {
    const env = buildExtensionHostEnv(process.env, process.platform, network);
    log("info", `network ${describeNetworkSources(network)}`, { gen: myGen });
    const next = electronUtilityProcess.fork(extensionHostModulePath, [], {
      serviceName: "tcode-extension-host",
      execArgv: ["--no-warnings"],
      env,
      stdio: "pipe",
    });
    child = next;
    next.once("spawn", () => {
      log("info", `forked extension host pid=${next.pid ?? "unknown"}`, { gen: myGen });
    });
    relayStream(next.stdout, "info");
    relayStream(next.stderr, "warn");
    next.on("message", (raw: unknown) => {
      if (child !== next) return;
      const parsed = extensionHostToMainMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.type === "extension-host/probe-ack") {
        awaitingProbe = false;
        probeMisses = 0;
        return;
      }
      if (message.type === "extension-host/log") {
        log(message.level, message.message, {
          gen: myGen,
          ...(message.pluginId ? { pluginId: message.pluginId } : {}),
        });
        return;
      }
      if (message.type === "extension-host/ready") {
        childReady = true;
        setStatus({ state: "running", gen: myGen });
        pair();
        return;
      }
      if (message.type === "extension-host/request-restart") {
        log("info", `planned restart requested: ${message.reason}`, { gen: myGen });
        restart("planned");
      }
    });
    next.once("exit", (code) => onExit(next, myGen, code));
    postToChild({ type: "extension-host/init", gen: myGen });
    startProbe(next);
  };

  const onExit = (exited: ElectronUtilityProcess, exitedGen: number, code: number) => {
    if (forceKillTimer) clearTimeout(forceKillTimer);
    forceKillTimer = null;
    if (child !== exited) return;
    stopProbe();
    child = null;
    childReady = false;
    const intent = exitIntent;
    exitIntent = null;
    log("info", `extension host exited code=${code} intent=${intent ?? "crash"}`, {
      gen: exitedGen,
    });
    if (disposing || intent === "dispose") return;
    if (intent === "planned") {
      spawn();
      return;
    }
    const now = Date.now();
    crashTimes = [...crashTimes.filter((time) => now - time < CRASH_WINDOW_MS), now];
    const reason = intent === "unresponsive" ? "unresponsive" : `crashed (code=${code})`;
    if (crashTimes.length > MAX_AUTO_RESTARTS) {
      log(
        "error",
        `crash budget exhausted (${crashTimes.length} in ${CRASH_WINDOW_MS / 60_000} min); not restarting`,
        { gen: exitedGen },
      );
      setStatus({ state: "stopped", gen: exitedGen, reason });
      return;
    }
    const delay = RESTART_BACKOFF_MS[crashTimes.length - 1]!;
    setStatus({ state: "restarting", gen: exitedGen, reason });
    log("warn", `restarting in ${delay}ms (restart ${crashTimes.length}/${MAX_AUTO_RESTARTS})`, {
      gen: exitedGen,
    });
    restartTimer = setTimeout(spawn, delay);
  };

  const stopChild = (intent: ExitIntent) => {
    const target = child;
    if (!target) return;
    stopProbe();
    exitIntent = intent;
    postToChild({ type: "extension-host/dispose" });
    if (forceKillTimer) clearTimeout(forceKillTimer);
    forceKillTimer = setTimeout(() => {
      if (child === target) {
        log("warn", `dispose timed out; force killing pid=${target.pid ?? "unknown"}`);
        target.kill();
      }
    }, DISPOSE_FORCE_KILL_MS);
  };

  const restart = (intent: "planned") => {
    if (disposing) return;
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = null;
    if (child) stopChild(intent);
    else spawn();
  };

  return {
    trackWindowHost(host) {
      if (windowHosts.has(host)) return;
      const entry: WindowHostEntry = { ready: false };
      windowHosts.set(host, entry);
      host.on("message", (raw: unknown) => {
        const parsed = extensionWindowToMainMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        if (parsed.data.type === "extension-host/window-ready") {
          entry.ready = true;
          postToWindowHost(host, { type: "extension-host/status", status });
          if (gen === 0) spawn();
          else if (!paired || paired === host) pair();
          return;
        }
        if (parsed.data.type === "extension-host/reload") {
          log("info", "reload requested; crash budget reset");
          crashTimes = [];
          restart("planned");
          return;
        }
        if (parsed.data.type === "extension-host/logs-request") {
          const { requestId, sinceSeq } = parsed.data;
          const snapshot = logBuffer.snapshot(sinceSeq);
          postToWindowHost(host, {
            type: "extension-host/logs-snapshot",
            requestId,
            entries: snapshot.entries,
            lastSeq: snapshot.lastSeq,
          });
        }
      });
      host.once("exit", () => {
        windowHosts.delete(host);
        if (paired !== host) return;
        paired = null;
        pair();
      });
    },
    dispose() {
      if (disposePromise) return disposePromise;
      disposing = true;
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = null;
      const target = child;
      if (!target) {
        disposePromise = Promise.resolve();
        return disposePromise;
      }
      disposePromise = new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            target.kill();
          } catch {
            // 忽略。
          }
          resolve();
        }, DISPOSE_FORCE_KILL_MS);
        target.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        stopProbe();
        exitIntent = "dispose";
        postToChild({ type: "extension-host/dispose" });
      });
      return disposePromise;
    },
  };
}
