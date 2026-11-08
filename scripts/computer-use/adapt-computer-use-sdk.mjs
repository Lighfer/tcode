import { createHash } from "node:crypto";

/** 原版 SDK（ZCode 3.17.2 内 computer-use-client.mjs）的来源哈希；适配前先核对，避免对错误输入打补丁。 */
export const ORIGINAL_SDK_SHA256 =
  "ac513cad366cf3a5c07cfce28b5a53a9f9f9cf707bbf2d7bb3194182bbabef4a";

/** 原版 SDK 本地参数校验的抛出点个数（元素索引、坐标、目标类型、鼠标键、按键、滚动方向、文本类型）。 */
const LOCAL_VALIDATION_THROW_COUNT = 10;

/**
 * 失败归类函数的源码，原样插入 SDK。
 *
 * 宿主工具层把失败写成纯文本、不带 broker 错误码，原版 SDK 因此把所有失败都归为 INTERNAL，
 * 模型按文档里的 e.code 分支无法区分“重新观察”“改用元素目标”“新开会话”。这里按现行提示文案归类，
 * 只在没有可用错误码时调用；匹配不上返回 undefined，由调用方落到 INTERNAL，不猜测未知失败。
 * 源码保持为字符串，单元测试用同一份文本求值，保证测的就是插入 SDK 的那段代码。
 */
export const FAILURE_CLASSIFIER_SOURCE = `// TCode 适配：宿主工具层的失败是纯文本、不带 broker 错误码，原版 SDK 因此把所有失败都归为 INTERNAL，
// 模型按文档里的 e.code 分支无法区分“重新观察”“改用元素目标”“新开会话”。这里按现行提示文案归类；
// 只在没有可用错误码时调用，匹配不上返回 undefined，调用方继续落到 INTERNAL，不猜测未知失败。
function tcodeClassifyFailureCode(result, dispatch) {
  // 输入可能已发出但结果无法确认：文档约定这类失败的错误码是 TIMEOUT，且必须先观察再决定是否重试。
  if (dispatch === "possibly_sent") return "TIMEOUT";
  const text = textBlocks(result).join("\\n");
  if (/Computer control was stopped/u.test(text)) return "CONTROL_STOPPED";
  if (/TCode 自己的窗口/u.test(text)) return "PERMISSION_DENIED";
  if (/could not be brought to the foreground|could not be atomically raised, focused, activated, and verified|raw foreground event for app_ref .* was refused because/u.test(text)) return "FOREGROUND_REQUIRED";
  if (/target app is not running|target Windows app could not be resolved|Windows UI Automation returned no tree for pid/u.test(text)) return "APP_NOT_FOUND";
  if (/app_ref\\.name is ambiguous/u.test(text)) return "AMBIGUOUS_APP";
  if (/element index \\d+ is out of range for the latest observation/u.test(text)) return "STALE_STATE";
  if (/Windows 元素已不属于当前窗口/u.test(text)) return "ELEMENT_UNAVAILABLE";
  if (/is not settable; refuse set_value/u.test(text)) return "NOT_SETTABLE";
  if (/is not selectable; refuse select_text/u.test(text)) return "NOT_SELECTABLE";
  if (/perform_action refused: action .* is not available on element/u.test(text)) return "ACTION_UNAVAILABLE";
  if (/key text contains unsupported key token|modifiers must be a '\\+'-separated chord/u.test(text)) return "INVALID_ARGUMENT";
  return undefined;
}

`;

/**
 * 适配原版 Computer Use SDK，返回新源码与适配说明。
 *
 * 全部以唯一锚点精确替换，任一锚点缺失或重复都直接失败，不静默跳过；
 * 外层 API、调用顺序与返回结构保持原版。
 */
export function adaptComputerUseSdk(source) {
  const actualSha256 = createHash("sha256").update(source).digest("hex");
  if (actualSha256 !== ORIGINAL_SDK_SHA256) {
    throw new Error(
      `原版 Computer Use SDK 来源哈希不符：期望 ${ORIGINAL_SDK_SHA256}，实际 ${actualSha256}`,
    );
  }

  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  let adapted = source;

  const replaceOnce = (name, before, after) => {
    const from = before.replace(/\r?\n/g, newline);
    const to = after.replace(/\r?\n/g, newline);
    const occurrences = adapted.split(from).length - 1;
    if (occurrences !== 1) {
      throw new Error(`SDK 适配锚点“${name}”应当唯一出现，实际 ${occurrences} 次`);
    }
    adapted = adapted.replace(from, () => to);
  };

  replaceOnce(
    "桥接 Symbol",
    'Symbol.for("zcode.node-repl.computer-use-bridge")',
    'Symbol.for("tcode.node-repl.computer-use-bridge")',
  );

  // 文档明确 FOREGROUND_REQUIRED 不应重试；原版没有把它列入禁止重试的集合，retry 会误报为 "retry"。
  // INVALID_ARGUMENT 是相对原版新增的错误码：参数不合法时原样重发不会成功，同样列入禁止重试的集合。
  replaceOnce(
    "禁止重试集合",
    '  "NOT_SELECTABLE",\n]);',
    '  "NOT_SELECTABLE",\n  "FOREGROUND_REQUIRED",\n  "INVALID_ARGUMENT",\n]);',
  );

  // SDK 在请求发出之前对参数做本地校验，原版全部抛 INTERNAL，模型无法区分“改参数”与真正的内部故障。
  // 抛出点个数必须与原版一致；个数变了说明上游新增或删除了校验，要停下来逐处确认，不能静默改一部分。
  const localValidationCode = '{ code: "INTERNAL" }';
  const localValidationCount = adapted.split(localValidationCode).length - 1;
  if (localValidationCount !== LOCAL_VALIDATION_THROW_COUNT) {
    throw new Error(
      `SDK 适配锚点“本地参数校验”应当出现 ${LOCAL_VALIDATION_THROW_COUNT} 次，实际 ${localValidationCount} 次`,
    );
  }
  adapted = adapted.replaceAll(localValidationCode, '{ code: "INVALID_ARGUMENT" }');

  // Windows 工具层的“应用无法解析”文案与原版匹配的 macOS 文案不同，漏匹配会跳过按另一字段重查的回退。
  replaceOnce(
    "应用未找到判定",
    "    /target app is not running/u.test(text),",
    "    /target app is not running|target Windows app could not be resolved/u.test(text),",
  );

  replaceOnce(
    "失败归类函数插入点",
    "function assertOk(methodName, result) {",
    `${FAILURE_CLASSIFIER_SOURCE}function assertOk(methodName, result) {`,
  );

  replaceOnce(
    "错误码取值",
    `  const code = isError
    ? (ERROR_CODE_BY_BROKER[brokerCode] ?? "INTERNAL")
    : "TIMEOUT";`,
    `  // 没有可用 broker 码（或码就是 internal）时，按提示文案归类；归不了才是 INTERNAL。
  const mappedCode = ERROR_CODE_BY_BROKER[brokerCode];
  const code = isError
    ? (mappedCode && mappedCode !== "INTERNAL"
        ? mappedCode
        : (tcodeClassifyFailureCode(result, dispatch) ?? "INTERNAL"))
    : "TIMEOUT";`,
  );

  return {
    source: adapted,
    sourceSha256: ORIGINAL_SDK_SHA256,
    adaptations: [
      "桥接 Symbol 改为 TCode 现有宿主名称",
      "失败按提示文案归类为文档约定的错误码（应用未找到、前台不可用、控制已停止、元素索引越界、元素不可设置或不可选择、动作未声明等），不再一律 INTERNAL",
      "FOREGROUND_REQUIRED 列入禁止重试集合，与随包文档一致",
      "识别 Windows 工具层的“应用无法解析”文案，恢复按另一字段重查的回退",
      "SDK 本地参数校验与不合法的按键名改用新增的 INVALID_ARGUMENT（原版为 INTERNAL），列入禁止重试集合",
    ],
  };
}
