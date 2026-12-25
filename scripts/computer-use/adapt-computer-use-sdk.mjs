import { createHash } from "node:crypto";

/** 原版 SDK（ZCode 3.17.2 内 computer-use-client.mjs）的来源哈希；适配前先核对，避免对错误输入打补丁。 */
export const ORIGINAL_SDK_SHA256 =
  "ac513cad366cf3a5c07cfce28b5a53a9f9f9cf707bbf2d7bb3194182bbabef4a";

/** 原版 SDK 本地参数校验的抛出点个数（元素索引、坐标、目标类型、鼠标键、按键、滚动方向、文本类型）。 */
const LOCAL_VALIDATION_THROW_COUNT = 10;

// 来自 ZCode 4.2.0 的 computer-use-client.mjs。显示选项只影响宿主输出，
// 调用方仍能拿到原始结果，内部观察也必须保留宿主使用的结构化字段。
const PROJECT_TO_HOST_SOURCE = `/**
 * 截图与帧引用相邻，紧随其后的元数据必须来自本次观察。
 * 静默观察不输出媒体和元数据文本，失败仍保留工具的错误说明。
 */
function projectToHost(globals, result, options) {
  const sink = globals.nodeRepl?.emitStructuredResult;
  if (typeof sink !== "function" || !result || !Array.isArray(result.content)) return;
  const raw = result.structuredContent;
  const structured = raw && typeof raw === "object" ? forDisplay(raw) : undefined;
  // 元数据曾只留在结构化字段，模型读取 content 时也需要它，并保持与本次截图一致。
  const metadataContent =
    options?.emit !== false && structured
      ? [{ type: "text", text: JSON.stringify(structured) }]
      : [];
  const media =
    options?.emit === false
      ? []
      : result.content.filter(
          (block) =>
            block?.type === "image" || (block?.type === "text" && isFrameAuthorityText(block.text)),
        );
  if (media.length > 0) {
    const { structuredContent: _raw, ...rest } = result;
    sink({
      ...rest,
      content: [...media, ...metadataContent],
      ...(structured ? { structuredContent: structured } : {}),
    });
    return;
  }
  if (result.isError === true) {
    sink(result);
    return;
  }
  const meta = result._meta && typeof result._meta === "object" ? result._meta : undefined;
  if (!meta && !structured) return;
  sink({
    content: metadataContent,
    ...(structured ? { structuredContent: structured } : {}),
    ...(meta ? { _meta: meta } : {}),
  });
}`;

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
  replaceOnce(
    "宿主不可用提示",
    "Computer Use runtime bridge is unavailable. Use Computer Use from a ZCode desktop or shared-host session.",
    "电脑控制运行时不可用。请从 TCode 桌面端或共享宿主会话使用电脑控制。",
  );

  // 原版输入已按 SHA-256 锁定。整体替换投影函数，避免多处零散改动留下两套展示规则。
  const projection = adapted.match(/\/\*\*\r?\n \* 图片与 frame authority [\s\S]*?^\}/mu)?.[0];
  if (!projection) throw new Error("Computer Use SDK 缺少原版结果投影函数");
  replaceOnce("观察结果投影", projection, PROJECT_TO_HOST_SOURCE);
  replaceOnce(
    "观察传递显示选项",
    'const result = await call("get_app_state", args);',
    'const result = await call("get_app_state", args, options);',
  );
  replaceOnce(
    "调用接收显示选项",
    "const call = async (methodName, args) => {",
    "const call = async (methodName, args, options) => {",
  );
  replaceOnce(
    "宿主接收显示选项",
    "projectToHost(globals, result);",
    "projectToHost(globals, result, options);",
  );
  replaceOnce(
    "绑定说明",
    "绑定即观察：返回前展示该 app 的**全量** AX 树。",
    "绑定只解析身份，元素表留给 SDK，结果不展示给模型。",
  );
  for (const indent of ["    ", "        "]) {
    replaceOnce(
      "绑定及备用应用引用的静默观察",
      `tree_shown_to_model: false,\n${indent}});`,
      `tree_shown_to_model: false,\n${indent}}, { emit: false });`,
    );
  }
  replaceOnce(
    "内部刷新元素表",
    'await call("get_app_state", { app_ref: appRef, tree_shown_to_model: true })',
    'await call("get_app_state", { app_ref: appRef, tree_shown_to_model: true }, { emit: false })',
  );
  replaceOnce("枚举应用", 'await call("list_apps", {})', 'await call("list_apps", {}, options)');
  replaceOnce(
    "解封时排除同次观察的元数据副本",
    "    const textBlocks = result.content.filter(",
    `    // 只移除与结构化结果配对的副本，不能丢掉工具本身的单一文本载荷。
    const metadataText = result.structuredContent && JSON.stringify(forDisplay(result.structuredContent));
    const content =
      result.content.length > 1 && typeof metadataText === "string"
        ? result.content.filter((block) => block?.type !== "text" || block.text !== metadataText)
        : result.content;
    const textBlocks = content.filter(`,
  );
  replaceOnce(
    "按解封后的块数识别单文本",
    "if (textBlocks.length !== 1 || result.content.length !== 1) return result;",
    "if (textBlocks.length !== 1 || content.length !== 1) return result;",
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

  // 按文字选择（selectText）在 SDK 内用 binding.elements 里的 value 算区间。原版注释写明 value 来自
  // “上一次观察”，实现却只在绑定与 elements() 时才缓存，getAXState() 等观察都不更新，真实记事本上有两种后果：
  // 绑定时为空的输入框写入文字后按文字选择报“没有 value”；绑定后文字变了则按旧文字算出区间，
  // 选中无关位置且不报错。以下几处让缓存与最近一次观察一致，并在文字被输入类动作改写后拒绝使用过期缓存。
  replaceOnce(
    "绑定对象的文本过期登记",
    `    elements: undefined,
    // delta 的基线是否是模型**看过**的那棵树。见 createTarget 的 observe()。`,
    `    elements: undefined,
    // TCode 适配：最近一次文本输入类动作（setValue / typeText / paste / pressKey）的 SDK 方法名。
    // 有值说明 elements 里缓存的文字可能已经过期，按文字选择必须先重新观察；每次观察都会清空它。
    textChangedBy: undefined,
    // delta 的基线是否是模型**看过**的那棵树。见 createTarget 的 observe()。`,
  );

  replaceOnce(
    "观察刷新元素表",
    `    binding.stateId = state.state_id;
    binding.treeSeen = yieldsTree === true;`,
    `    binding.stateId = state.state_id;
    // TCode 适配：helper 按“该应用最新一次观察”解析元素索引，delta 与未变化的观察同样带完整元素表，
    // 所以每次观察都用这次的元素表替换缓存（原版只在绑定与 elements() 时刷新），并清除文本过期登记。
    binding.elements = state.elements;
    binding.textChangedBy = undefined;
    binding.treeSeen = yieldsTree === true;`,
  );

  replaceOnce(
    "elements() 清除文本过期登记",
    `        binding.elements = fresh.elements;
        binding.treeSeen = false;`,
    `        binding.elements = fresh.elements;
        binding.textChangedBy = undefined;
        binding.treeSeen = false;`,
  );

  replaceOnce(
    "文本输入类动作登记",
    `  const act = async (methodName, args) => {
    const result = await call(methodName, args);
    assertOk(methodName, result);`,
    `  const act = async (methodName, args) => {
    // TCode 适配：文本输入类动作会改写元素文字，SDK 缓存的 value 从此不可信，直到下一次观察。
    // 在请求发出之前登记：结果无法确认（TIMEOUT）时，文字同样可能已经改写。
    const changedBy = TEXT_CHANGING_ACTIONS[methodName];
    const previousChangedBy = binding.textChangedBy;
    if (changedBy) binding.textChangedBy = changedBy;
    try {
      const result = await call(methodName, args);
      assertOk(methodName, result);
    } catch (error) {
      // 确认请求没有发出（actionSent 为 false，例如元素不可设置、参数被 helper 拒绝）时文字不会变化，
      // 恢复登记前的状态，避免对一次被拒绝的动作误报“文字已被改写”。请求已发出、结果无法确认，
      // 以及桥接层抛出的无法判断是否发出的异常，都保持登记。
      if (changedBy && error instanceof ComputerUseError && error.actionSent === false) {
        binding.textChangedBy = previousChangedBy;
      }
      throw error;
    }`,
  );

  replaceOnce(
    "文本输入类动作表",
    `/**
 * 按内容定位 [start, length]。`,
    `/**
 * TCode 适配：会改写元素文字的动作（工具名 → SDK 方法名）。点击等其他动作是否改写文字取决于控件，
 * SDK 无从判断，不在此列；需要时由调用方自行重新观察。
 */
const TEXT_CHANGING_ACTIONS = Object.freeze({
  set_value: "setValue",
  type: "typeText",
  paste: "paste",
  key: "pressKey",
});

/**
 * 按内容定位 [start, length]。`,
  );

  replaceOnce(
    "按文字选择的过期拒绝",
    "  const element = binding.elements?.[elementIndex];",
    `  // TCode 适配：上一次观察之后文字已被输入类动作改写，缓存的 value 不能再用来算区间。
  // 不自动补观察：那会替模型决定“观察什么”，与 bindTarget 不自动补观察的约束一致；拒绝并说明做法。
  if (binding.textChangedBy) {
    throw new ComputerUseError(
      \`selectText cannot locate text in element \${elementIndex}: \${binding.textChangedBy}() ran after the last observation, so the element text held by this SDK may be out of date. Call getAXState() (or await app.elements()) and then selectText again, or use a range { start, length }.\`,
      { code: "STALE_STATE", details: { elementIndex, changedBy: binding.textChangedBy } },
    );
  }
  const element = binding.elements?.[elementIndex];`,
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
      "按 ZCode 4.2.0 区分内部观察和可见观察，截图配对精简元数据并保持平台方法返回类型",
      "桥接 Symbol 和宿主不可用提示使用 TCode 名称",
      "失败按提示文案归类为文档约定的错误码（应用未找到、前台不可用、控制已停止、元素索引越界、元素不可设置或不可选择、动作未声明等），不再一律 INTERNAL",
      "FOREGROUND_REQUIRED 列入禁止重试集合，与随包文档一致",
      "识别 Windows 工具层的“应用无法解析”文案，恢复按另一字段重查的回退",
      "SDK 本地参数校验与不合法的按键名改用新增的 INVALID_ARGUMENT（原版为 INTERNAL），列入禁止重试集合",
      "按文字选择只用最近一次观察的元素文本：每次观察刷新元素表；setValue、typeText、paste、pressKey 之后（确认未发出的失败除外）须先重新观察，否则以 STALE_STATE 拒绝（原版只在绑定与 elements() 时缓存，旧文字会算出错误区间且不报错）",
    ],
  };
}
