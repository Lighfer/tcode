// Gen UI 参数值与目标快照的无状态辅助，许可见 Visualize LICENSE.md。

export function isTweakValue(control, value) {
  switch (control.type) {
    case "range":
      return Number.isFinite(value) && value >= control.min && value <= control.max;
    case "color":
      return (
        typeof value === "string" &&
        /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)
      );
    case "toggle":
      return typeof value === "boolean";
    case "select":
      return typeof value === "string" && control.options.some((option) => option.value === value);
    default:
      return false;
  }
}

export function createTweakAnnotationControls(controls, definition, callback) {
  const payload = JSON.stringify({
    controlsMode: "replace",
    controls: [...controls, { ...definition, callback }],
  });
  if (payload.length > 16_384) {
    throw new RangeError("Tweak controls exceed the maximum size");
  }
  return JSON.parse(payload);
}

function sanitizeTweakLabel(value) {
  if (value == null) return undefined;
  // 与宿主元数据一致，逐码点清除控制字符和方向标记，避免在正则中包含控制字符。
  return Array.from(value, (character) => {
    const code = character.codePointAt(0);
    const forbidden =
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x61c ||
      (code >= 0x200e && code <= 0x200f) ||
      (code >= 0x2028 && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069);
    return forbidden ? " " : character;
  })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

export function snapshotTweakTarget(target, targetId) {
  if (target == null) {
    throw new TypeError("Tweak container is unavailable");
  }
  const parts = [];
  for (
    let element = target;
    element != null && parts.length < 12;
    element = element.parentElement
  ) {
    const id = element.id && globalThis.CSS?.escape?.(element.id);
    if (id && id.length < 256) {
      parts.unshift(`#${id}`);
      break;
    }
    let index = 1;
    for (
      let sibling = element.previousElementSibling;
      sibling != null;
      sibling = sibling.previousElementSibling
    ) {
      if (sibling.localName === element.localName) {
        index += 1;
      }
    }
    parts.unshift(`${element.localName}:nth-of-type(${index})`);
  }
  const label = [
    target.getAttribute("aria-label"),
    target.getAttribute("title"),
    target.id,
    target.localName,
  ]
    .map(sanitizeTweakLabel)
    .find((value) => value);
  const { x, y, width, height } = target.getBoundingClientRect();
  return {
    id: targetId,
    label: label.slice(0, 80),
    selector: parts.join(" > ").slice(0, 1024),
    tagName: target.localName.toLowerCase(),
    rect: { x, y, width, height },
  };
}
