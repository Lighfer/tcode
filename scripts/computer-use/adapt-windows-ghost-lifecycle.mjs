/** 只增加继承父子IPC生命周期，保留原协调器状态与原native字节。 */
export function adaptWindowsGhostLifecycle(source) {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const replace = (before, after) => {
    before = before.replace(/\r?\n/g, newline);
    after = after.replace(/\r?\n/g, newline);
    if (source.split(before).length !== 2) throw new Error("Windows 光标生命周期适配入口不唯一");
    source = source.replace(before, after);
  };
  replace(
    "#!/usr/bin/env node\n",
    '#!/usr/bin/env node\nimport tcodeWindowsGhostSession from "./tcode/windows-ghost-session.cjs";\n',
  );
  const start = source.indexOf("function createPipSessionCoordinator(options) {");
  const end = source.indexOf("// src/pip-session/presentation-scheduler.ts", start);
  if (start < 0 || end <= start) throw new Error("Windows 光标会话协调器边界缺失");
  const before = source.slice(start, end);
  let body = before
    .replace(/\r\n/g, "\n")
    .replace("function applyEvent(event) {", "function applyEvent(event, applyOptions = {}) {");
  const initialStatus = '      status: "idle"\n';
  if (body.split(initialStatus).length !== 2) throw new Error("Windows 光标初始会话记录不唯一");
  body = body.replace(
    initialStatus,
    '      status: "idle",\n      runtimeIncarnationId: null,\n      bindingRevision: 0,\n      runtimeRetired: false,\n      nativeRequestOwner: null\n',
  );
  const admission = "    const admitted = acceptSequence(event);";
  if (body.split(admission).length !== 2) throw new Error("Windows 光标代际准入入口不唯一");
  body = body.replace(
    admission,
    `    const runtimeBinding = applyOptions.runtimeBinding;
    const currentSession = sessionFor(event.sessionId);
    if (runtimeBinding) {
      if (currentSession.status === "closed") return { applied: false, reason: "session-closed" };
      if (runtimeBinding.bindingRevision <= currentSession.bindingRevision) return { applied: false, reason: "stale-runtime-binding" };
      if (currentSession.runtimeIncarnationId !== null && currentSession.runtimeIncarnationId !== runtimeBinding.runtimeIncarnationId) {
        // 新物理代只重置JS协调状态；原native逻辑组可恢复，remove会留下永久墓碑。
        currentSession.activeTurnId = null;
        currentSession.lastTerminalTurnId = null;
        currentSession.lastSequence = -1;
        currentSession.status = "idle";
        currentSession.runtimeRetired = false;
        clearPendingForSession(event.sessionId);
      }
      currentSession.runtimeIncarnationId = runtimeBinding.runtimeIncarnationId;
      currentSession.bindingRevision = runtimeBinding.bindingRevision;
    } else if (applyOptions.allowUnstartedTerminal === true && currentSession.runtimeIncarnationId !== null) {
      return { applied: false, reason: "runtime-binding-required" };
    }
    if (currentSession.runtimeRetired && event.kind !== "session-closed") return { applied: false, reason: "runtime-retired" };
    const admitted = acceptSequence(event);`,
  );
  const started = '    if (event.kind === "turn-started") {';
  if (body.split(started).length !== 2) throw new Error("Windows 光标资源退役入口不唯一");
  body = body.replace(
    started,
    `    if (event.kind === "runtime-retired") {
      admitted.commit();
      session.activeTurnId = null;
      session.runtimeRetired = true;
      session.status = "retired";
      clearPendingForSession(event.sessionId);
      // 物理资源已释放不等于逻辑会话删除；只复用原turnEnd隐藏，不能永久remove。
      if (mayHideNativeRequest(session, event, applyOptions))
        options.effects.turnEnded({ ...event, outcome: "completed", visible: activeSessionId === event.sessionId });
      return { applied: true, reason: "applied" };
    }
    if (event.kind === "turn-started") {`,
  );
  const capture = "    const session = sessions.get(binding.sessionId);";
  if (body.split(capture).length !== 2) throw new Error("Windows 光标退役capture入口不唯一");
  body = body.replace(
    capture,
    capture +
      '\n    if (session?.runtimeRetired) return { applied: false, reason: "runtime-retired" };',
  );
  const terminal = "      if (session.activeTurnId !== event.turnId) {";
  if (body.split(terminal).length !== 2) throw new Error("Windows 光标冷终态入口不唯一");
  body = body.replace(
    terminal,
    `      // 懒启动前的原turn-start可能尚无helper；只允许可信Windows IPC收尾当前未开启且尚未结束的原turn。
      const coldTerminal = applyOptions.allowUnstartedTerminal === true && session.activeTurnId === null && session.lastTerminalTurnId !== event.turnId;
      // 迟到旧start可覆盖activeTurnId；同一真实原生派发的终态仍须有能力收尾。
      const nativeTerminal = applyOptions.allowUnstartedTerminal === true && mayHideNativeRequest(session, event, applyOptions);
      if (session.activeTurnId !== event.turnId && !coldTerminal && !nativeTerminal) {`,
  );
  const turnEnd = "      options.effects.turnEnded({\n        ...event,";
  if (body.split(turnEnd).length !== 2) throw new Error("Windows 光标终态副作用入口不唯一");
  body = body.replace(
    turnEnd,
    "      if (mayHideNativeRequest(session, event, applyOptions)) options.effects.turnEnded({\n        ...event,",
  );
  const applyFunction = "  function applyEvent(event, applyOptions = {}) {";
  body = body.replace(
    applyFunction,
    `  // 此事实仅记录已提交capture或已派发动作，不是成功证明，也不改变生命周期owner。
  function recordNativeRequest(context) {
    if (!context?.sessionId || !context.turnId) return;
    const session = sessionFor(context.sessionId);
    if (session.status === "closed") return;
    session.nativeRequestOwner = { turnId: context.turnId, runtimeIncarnationId: context.runtimeIncarnationId ?? null };
  }
  function mayHideNativeRequest(session, event, applyOptions) {
    if (applyOptions.allowUnstartedTerminal !== true) return true;
    const owner = session.nativeRequestOwner;
    return Boolean(owner?.runtimeIncarnationId && owner.runtimeIncarnationId === applyOptions.runtimeBinding?.runtimeIncarnationId &&
      (event.kind === "runtime-retired" || owner.turnId === event.turnId));
  }
${applyFunction}`,
  );
  if (body.split("    bindCapture,").length !== 2)
    throw new Error("Windows 原生派发归属导出入口不唯一");
  body = body.replace("    bindCapture,", "    bindCapture,\n    recordNativeRequest,");
  source = source.replace(before, body.replace(/\n/g, newline));
  // 原请求已有turn，补入scope即可覆盖复用旧capture ref直接move，无需改原native。
  replace(
    "function runWithBrokerRequestSession(sessionId, actionTitleOrOperation, maybeOperation) {",
    "function runWithBrokerRequestSession(sessionId, actionTitleOrOperation, maybeOperation, requestOwner) {",
  );
  replace(
    "  return brokerRequestScopeStorage.run({ sessionId, actionTitle }, operation);",
    "  return brokerRequestScopeStorage.run({ sessionId, actionTitle, ...requestOwner }, operation);",
  );
  replace(
    "    actionTitle: valid(actionTitle) ? actionTitle : null\n  };",
    '    actionTitle: valid(actionTitle) ? actionTitle : null,\n    turnId: typeof record2.turn_id === "string" && valid(record2.turn_id) ? record2.turn_id : null,\n    runtimeIncarnationId: typeof record2.runtime_incarnation_id === "string" && valid(record2.runtime_incarnation_id) ? record2.runtime_incarnation_id : null\n  };',
  );
  replace(
    '        `${conn.identity?.connectionId ?? "unclaimed"}:${request.id}`\n      )\n    );',
    '        `${conn.identity?.connectionId ?? "unclaimed"}:${request.id}`\n      ),\n      { turnId: scope.turnId, runtimeIncarnationId: scope.runtimeIncarnationId }\n    );',
  );
  replace(
    "function withGhostRequestSessionScope(addon) {",
    "function withGhostRequestSessionScope(addon, recordRequest) {",
  );
  replace(
    "        const session = currentBrokerRequestSession();\n        setRequestSession(session);",
    "        const session = currentBrokerRequestSession();\n        recordRequest?.(brokerRequestScopeStorage.getStore());\n        setRequestSession(session);",
  );
  replace(
    "  const pipSessionEnabled = options.peerIdentityAuth === true && options.enablePipSession !== false;",
    `  const pipSessionEnabled = options.peerIdentityAuth === true && options.enablePipSession !== false;
  const tcodeGhostOnly = process.platform === "win32" && !pipSessionEnabled;`,
  );
  replace(
    "  const native = withGhostRequestSessionScope(options.native);",
    "  const native = withGhostRequestSessionScope(options.native, (context) => {\n    if (tcodeGhostOnly) pipSessionCoordinator?.recordNativeRequest(context);\n  });",
  );
  replace(
    "            turnId: rawPipContext.turn_id\n          } : null;",
    "            turnId: rawPipContext.turn_id,\n            ...(validPipIdentifier(rawPipContext.runtime_incarnation_id) ? { runtimeIncarnationId: rawPipContext.runtime_incarnation_id } : {})\n          } : null;",
  );
  replace(
    "        const outcome = nextPipSessionCoordinator.bindCapture(binding);",
    "        if (tcodeGhostOnly) nextPipSessionCoordinator.recordNativeRequest(context);\n        const outcome = nextPipSessionCoordinator.bindCapture(binding);",
  );
  replace(
    "    const nextPipPresentationScheduler = options.pipSessionEffects ? null : createPipPresentationScheduler({",
    "    const nextPipPresentationScheduler = options.pipSessionEffects || tcodeGhostOnly ? null : createPipPresentationScheduler({",
  );
  replace(
    "        options.pipSessionEffects ?? nextPipPresentationScheduler,",
    "        tcodeGhostOnly ? tcodeWindowsGhostSession.windowsGhostOnlyPresentationEffects : options.pipSessionEffects ?? nextPipPresentationScheduler,",
  );
  replace(
    "    socketPath: options.socketPath,\n    stop: async () => {",
    `    socketPath: options.socketPath,
    ghostSessionProtocol: tcodeGhostOnly && typeof options.native.ghostSessionTurnEnd === "function" && typeof options.native.ghostRemoveSession === "function" ? tcodeWindowsGhostSession.WINDOWS_GHOST_SESSION_PROTOCOL : undefined,
    applyWindowsGhostSessionEvent(event, metadata) {
      if (!tcodeGhostOnly || !pipSessionCoordinator) return { applied: false, reason: "unsupported" };
      return pipSessionCoordinator.applyEvent(event, { allowUnstartedTerminal: true,
        ...(metadata?.bindCurrentRuntime ? { runtimeBinding: metadata } : {}) });
    },
    stop: async () => {`,
  );
  replace(
    '    addListener("message", shutdownMessage);',
    `    addListener("message", shutdownMessage);
    if (running.ghostSessionProtocol === tcodeWindowsGhostSession.WINDOWS_GHOST_SESSION_PROTOCOL) {
      addListener("message", tcodeWindowsGhostSession.createWindowsGhostSessionHandler({
        pid: runtime.pid,
        isStopping: () => Boolean(stopPromise),
        applyEvent: (event, metadata) => running.applyWindowsGhostSessionEvent(event, metadata),
        send: (message) => { void sendControl(runtime, message).catch(() => {}); }
      }));
    }`,
  );
  replace(
    '      type: "ready",\n      socketPath: boundSocketPath,\n      pid: runtime.pid',
    '      type: "ready",\n      socketPath: boundSocketPath,\n      pid: runtime.pid,\n      ...(running.ghostSessionProtocol ? { ghostSessionProtocol: running.ghostSessionProtocol } : {})',
  );
  return source;
}
