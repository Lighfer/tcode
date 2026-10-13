"use strict";

/** 原版 UIA 缓存可能保留已移除元素；每次读取以原窗口的当前树成员为准。 */
function createWindowsLiveElementGuard(native) {
  const observedWindows = new Map();
  function flatten(elements) {
    return (elements ?? []).flatMap((element) => [element, ...flatten(element.children)]);
  }
  function remember(snapshot) {
    if (!snapshot) return snapshot;
    const pid = snapshot.app?.pid;
    const windowId = snapshot.window?.window_id;
    if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(windowId)) return snapshot;
    for (const element of flatten(snapshot.elements))
      observedWindows.set(element.ref, { pid, windowId });
    return snapshot;
  }
  function findLive(ref) {
    const window = observedWindows.get(ref);
    if (!window) return null;
    let snapshot;
    try {
      snapshot = native.captureApp(window.pid, window.windowId);
    } catch {
      return null;
    }
    if (
      !snapshot ||
      snapshot.app?.pid !== window.pid ||
      snapshot.window?.window_id !== window.windowId
    )
      return null;
    return flatten(snapshot.elements).find((element) => element.ref === ref) ?? null;
  }
  function rememberPointElement(element) {
    if (!element || observedWindows.has(element.ref)) return element;
    if (!Number.isSafeInteger(element.ownerPid)) return null;
    for (const window of (native.listWindows(element.ownerPid) ?? []).slice(0, 128)) {
      const snapshot = native.captureApp(element.ownerPid, window.window_id);
      if (snapshot?.window?.window_id !== window.window_id) continue;
      if (!flatten(snapshot.elements).some((candidate) => candidate.ref === element.ref)) continue;
      remember(snapshot);
      return element;
    }
    return null;
  }
  return { remember, findLive, rememberPointElement, getWindow: (ref) => observedWindows.get(ref) };
}

module.exports = { createWindowsLiveElementGuard };
