import { adaptWindowsGhostLifecycle } from "./adapt-windows-ghost-lifecycle.mjs";
import { createHash } from "node:crypto";

const ORIGINAL_HELPER_SHA256 = "fccf66e0d28a251e24e1bf8fffe6498eb3ff66b40819d4b7fa5cba63d56e9d9c";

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
    if (source.split(before).length !== 2) throw new Error("Windows 剪贴板适配入口不唯一");
    source = source.replace(before, after);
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
  return {
    source: adaptWindowsGhostLifecycle(source),
    sourceSha256: ORIGINAL_HELPER_SHA256,
    adaptations: [
      "Windows 元素操作以当前窗口树及原始 runtime ID 校验，不发送已移除元素的操作",
      "仅文本选择改用随包 Windows UI Automation 桥接程序",
      "Windows 文本粘贴等待系统读取确认后恢复剪贴板，沿用原版键盘派发及 helper 消息格式",
      "Windows光标生命周期仅经当前父子IPC复用原协调器，以同次请求派发归属阻止跨代迟到hide，不启用PiP或改原生模块",
    ],
  };
}
