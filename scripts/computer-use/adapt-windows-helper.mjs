import { adaptWindowsGhostLifecycle } from "./adapt-windows-ghost-lifecycle.mjs";
import { createHash } from "node:crypto";

const ORIGINAL_HELPER_SHA256 = "fccf66e0d28a251e24e1bf8fffe6498eb3ff66b40819d4b7fa5cba63d56e9d9c";

/**
 * 拒绝绑定 TCode 自己窗口的守卫源码，插入 helper 的 targetOf 之前。
 *
 * 模型若能操作 TCode 自己的界面，就能点击权限确认卡片、改设置，绕开用户确认。
 * helper 与 TCode 主程序由同一个可执行文件启动（ELECTRON_RUN_AS_NODE），因此窗口所属进程的可执行文件
 * 等于 helper 自身的 process.execPath 即视为 TCode 窗口；不依赖窗口标题。
 * 守卫放在 targetOf：它是所有目标绑定的汇合点，覆盖进程号、名称、包标识和安装项几条解析路径。
 * 局限：不拦截不带目标的屏幕坐标输入，该路径依赖随包文档的使用约束。
 */
export const OWN_WINDOW_GUARD_SOURCE = `// TCode 适配：拒绝绑定 TCode 自己的窗口（权限确认卡片、设置页等），避免模型自行批准自己的请求。
function tcodeAssertNotOwnApplication(app) {
  if (windowsIdentitiesEqual(app?.bundle_id, process.execPath)) {
    throw permissionDenied(
      "电脑控制不能操作 TCode 自己的窗口（进程 " + app.pid + "）：这会让模型操作自己的权限确认和设置界面。请改为操作其他应用；该限制不可关闭。",
      { action_sent: false, reason: "own_window_blocked", pid: app.pid }
    );
  }
}
`;

/**
 * 用户和模型可见文案所在行的稳定片段；所在行里的 ZCode 逐行替换为 TCode。
 *
 * 授权主体显示名与访问报告的 note 一行是 Windows 访问报告里“xxx 在 Windows 上无需系统授权”和
 * “Authorization status belongs to …”的来源。种类标识 "zcode_helper"、HELPER_APP_NAME 与 bundle_id
 * 是与原生模块和运行时约定的协议标识，不在这两行的替换范围内（替换只匹配大小写一致的 ZCode）。
 */
export const HELPER_BRAND_ANCHORS = [
  'var HELPER_DISPLAY_NAME = "ZCode Computer Use";',
  "const winHead = anyMissing ? ",
  "const subject = subjectPath ? `Current ZCode authorization subject is",
  'const causes = brokerInfo.platform === "win32" ? " Check instead: the target process runs elevated',
  "capture_app: the target process (pid ${pid}) runs elevated, so Windows UIPI blocks",
  'return "ZCode Computer Use.app";',
  'note: authorizationSubjectKind(brokerInfo) === "zcode_helper" ? "Authorization status belongs to ZCode Computer Use.app.',
];

/** 保留三个Windows操作修复，并接通当前父子IPC的原会话光标收尾。 */
export function adaptWindowsHelper(source) {
  if (createHash("sha256").update(source).digest("hex") !== ORIGINAL_HELPER_SHA256)
    throw new Error("Windows helper 来源哈希不符，停止适配");
  const start = source.indexOf("function createAxWinReadOnlySource(native, sourceOptions = {}) {");
  const end = source.indexOf("// src/broker/server/platformAxSource.ts", start);
  if (start < 0 || end <= start) throw new Error("Windows helper source 边界缺失");
  const prefix = source.slice(0, start);
  const suffix = source.slice(end);
  let body = source.slice(start, end);
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  function replaceOnce(before, after) {
    before = before.replace(/\r?\n/g, newline);
    after = after.replace(/\r?\n/g, newline);
    if (body.split(before).length !== 2) throw new Error("Windows helper 适配入口不唯一");
    body = body.replace(before, after);
  }
  replaceOnce(
    "  native = instrumentWindowsOperationNative(native);",
    `  native = instrumentWindowsOperationNative(native);
  const tcodeLiveGuard = tcodeCreateLiveGuard(native);
  const tcodeRequireLiveElement = (ref) => {
    const element = tcodeLiveGuard.findLive(ref);
    if (!element) throw elementUnavailable("Windows 元素已不属于当前窗口，请重新观察。", {
      action_sent: false, element_lookup: "not_found", recovery: "reresolve_element", auto_reresolve: true
    });
    return element;
  };`,
  );
  replaceOnce(
    "      const adapted = adaptSnapshot2(snap);",
    "      tcodeLiveGuard.remember(snap);\n      const adapted = adaptSnapshot2(snap);",
  );
  replaceOnce(
    "    readElement: (ref) => {\n      const el = native.readElement(ref);",
    "    readElement: (ref) => {\n      const el = tcodeLiveGuard.findLive(ref);",
  );
  replaceOnce(
    "      const el = native.elementAtPoint?.(x, y);",
    "      const el = tcodeLiveGuard.rememberPointElement(native.elementAtPoint?.(x, y));",
  );
  for (const [method, args, nativeCall] of [
    ["elementPress", "ref", 'native.performAction(ref, "AXPress")'],
    ["elementShowMenu", "ref", 'native.performAction(ref, "AXShowMenu")'],
    ["elementFocus", "ref", "native.setFocused(ref)"],
    ["elementSetValue", "ref, value", "native.setValue(ref, value)"],
    ["elementPerformAction", "ref, action", "native.performAction(ref, action)"],
  ])
    replaceOnce(
      `    ${method}: (${args}) => adaptOutcome(${nativeCall}),`,
      `    ${method}: (${args}) => { tcodeRequireLiveElement(ref); return adaptOutcome(${nativeCall}); },`,
    );
  replaceOnce(
    "    elementSelectText: (ref, textRange) => {\n      const start = textRange ? textRange[0] : 0;\n      const length = textRange ? textRange[1] : 0;\n      return adaptOutcome(native.selectText(ref, start, length));\n    }",
    `    elementSelectText: async (ref, textRange) => {
      tcodeRequireLiveElement(ref);
      const window = tcodeLiveGuard.getWindow(ref);
      const start = textRange ? textRange[0] : 0;
      const length = textRange ? textRange[1] : 0;
      const result = await tcodeSelectText({pid:window.pid,windowId:window.windowId,reference:ref,start,length});
      // 桥接可能在派发后无法确认结果；明确报错并保留不确定性，避免上层把回执误报为成功。
      if (!result.ok) throw new BrokerError("internal", "Windows 文本选择未能确认。", {
        action_sent: true, dispatch_status: "possibly_sent", ax_error: result.axError ?? "unknown"
      });
      return adaptOutcome(result);
    }`,
  );
  source = (prefix + body + suffix).replace(
    `#!/usr/bin/env node${newline}`,
    `#!/usr/bin/env node${newline}import { createWindowsLiveElementGuard as tcodeCreateLiveGuard } from "./tcode/windows-live-elements.cjs";${newline}import { selectWindowsText as tcodeSelectText, createWindowsProvidedPaste as tcodeCreateProvidedPaste } from "./tcode/windows-automation-bridge.cjs";${newline}`,
  );
  function replaceHelper(before, after) {
    before = before.replace(/\r?\n/g, newline);
    after = after.replace(/\r?\n/g, newline);
    const occurrences = source.split(before).length - 1;
    if (occurrences !== 1)
      throw new Error(
        `Windows helper 适配入口应当唯一出现，实际 ${occurrences} 次：${before.slice(0, 60)}`,
      );
    source = source.replace(before, () => after);
  }
  // 只替换锚点所在行里的产品名；用于用户和模型可见的提示文案，不触碰协议标识与环境变量名。
  function rebrandLine(anchor) {
    const occurrences = source.split(anchor).length - 1;
    if (occurrences !== 1)
      throw new Error(
        `Windows helper 品牌锚点应当唯一出现，实际 ${occurrences} 次：${anchor.slice(0, 60)}`,
      );
    const anchorIndex = source.indexOf(anchor);
    const lineStart = source.lastIndexOf("\n", anchorIndex) + 1;
    const lineEndIndex = source.indexOf("\n", anchorIndex);
    const lineEnd = lineEndIndex < 0 ? source.length : lineEndIndex;
    const line = source.slice(lineStart, lineEnd);
    if (!line.includes("ZCode"))
      throw new Error(
        `Windows helper 品牌锚点所在行已无 ZCode，原版文案可能变化：${anchor.slice(0, 60)}`,
      );
    source = source.slice(0, lineStart) + line.replaceAll("ZCode", "TCode") + source.slice(lineEnd);
  }
  // 新版原生 Windows 粘贴已等待读取确认；保留原路径，仅缺项时使用本地回退。
  replaceHelper(
    "const marked = providedPaste.markDispatched?.(begun.token) ?? null;",
    "const marked = await (providedPaste.markDispatched?.(begun.token) ?? null);",
  );
  replaceHelper(
    "          const dispatchedAt = Date.now();",
    `          if (brokerInfo.platform === "win32" && providedPaste.tcodeTextOnly === true && marked && !marked.ok) {
            throw new BrokerError("internal", "Windows 剪贴板派发前已被替换，未发送粘贴操作。", {action_sent:false,reason:"pasteboard_changed_during_paste"});
          }
          const dispatchedAt = Date.now();`,
  );
  replaceHelper(
    'if (format !== "text" && !providedPaste) {',
    'if (format !== "text" && (!providedPaste || providedPaste.tcodeTextOnly === true)) {',
  );
  replaceHelper(
    "      finish: (token) => pasteboardFinishProvidedPaste(token)\n    } : void 0,",
    '      finish: (token) => pasteboardFinishProvidedPaste(token)\n    } : platform2 === "win32" && hasNativeClipboard ? tcodeCreateProvidedPaste() : void 0,',
  );
  // 所有目标（按进程号、名称、包标识或安装项解析）最终都经 targetOf 绑定，这里是唯一拦截点。
  replaceHelper(
    "function targetOf(app, proven) {\n  const target = { pid: app.pid };",
    `${OWN_WINDOW_GUARD_SOURCE}function targetOf(app, proven) {\n  tcodeAssertNotOwnApplication(app);\n  const target = { pid: app.pid };`,
  );
  // helper 对外显示名与 Windows 提示文案中的产品名改为 TCode；覆盖层标题由原生模块绘制，不在此处理。
  for (const anchor of HELPER_BRAND_ANCHORS) rebrandLine(anchor);
  return {
    source: adaptWindowsGhostLifecycle(source),
    sourceSha256: ORIGINAL_HELPER_SHA256,
    adaptations: [
      "Windows 元素操作以当前窗口树及原始 runtime ID 校验，不发送已移除元素的操作",
      "仅文本选择改用随包 Windows UI Automation 桥接程序",
      "Windows 文本粘贴等待系统读取确认后恢复剪贴板，沿用原版键盘派发及 helper 消息格式",
      "Windows光标生命周期仅经当前父子IPC复用原协调器，以同次请求派发归属阻止跨代迟到hide，不启用PiP或改原生模块",
      "拒绝绑定 TCode 自己的窗口（按进程可执行文件识别），无设置开关",
      "helper 显示名、Windows 提示文案及访问报告的授权主体名称与说明文字中的产品名改为 TCode，协议标识保持原样",
    ],
  };
}
