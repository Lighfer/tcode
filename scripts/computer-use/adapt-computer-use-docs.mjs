/**
 * 随包文档与技能的 TCode 适配（在品牌与环境变量名替换之后执行）。
 *
 * 同步 SDK 的观察输出和返回类型，保留本地环境变量、Windows 使用约束与错误码说明。
 * 技能文本按需注入模型上下文，补充约束保持精炼；完整说明放在 docs 里。
 */

const BOOTSTRAP_ROOT_BEFORE = `const root =
  process.env.TCODE_CUA_PLUGIN_ROOT ??
  process.env.TCODE_PLUGIN_ROOT ??
  process.env.CLAUDE_PLUGIN_ROOT;`;

/**
 * 引导语句只信任电脑控制自己的插件根。
 *
 * 原文在 TCODE_CUA_PLUGIN_ROOT 缺失时回落到 TCODE_PLUGIN_ROOT（浏览器插件的根目录），
 * 电脑控制停用后已有对话照抄引导语句就会去那里找 SDK，得到原始的“Cannot find module”。
 * 缺失时直接说明原因与处理方式。
 */
const BOOTSTRAP_ROOT_AFTER = `const root = process.env.TCODE_CUA_PLUGIN_ROOT;
if (!root) {
  throw new Error(
    "电脑控制插件当前未启用，或是在本对话开始之后才启用或停用的。请在 TCode 设置的插件页确认已启用“电脑控制”，然后新开对话再试。",
  );
}`;

const SKILL_PATH = "skills/computer-use/SKILL.md";
const DOC_PATH = "docs/computer-use.md";

const SKILL_SUPPLEMENT = `
## TCode 补充约束（Windows）

- 只需要在代码中判断状态时传入 \`{ emit: false }\`。绑定应用和内部元素读取默认不展示截图或整棵界面树。
- 不能操作 TCode 自己的窗口；收到“不能操作 TCode 自己的窗口”的拒绝后改为操作其他应用，不要尝试绕过。
- 向系统“另存为”“打开”等文件对话框写入文件名后，保存前先重新观察并核对完整保存路径；出现覆盖确认时不要选择“是”，除非用户明确要求覆盖。
- \`setValue\` 写入后应用可能不会把文档标记为已修改（窗口标题没有“*”）。需要保存时显式使用应用自己的保存功能，并重新观察核对结果。
- 系统文件对话框的界面树读取较慢（数秒）；读取一次后集中选定目标元素，不要连续重复读取。
- 上文“不抢占焦点”按 macOS 理解。Windows 上对后台应用调用 \`typeText\`、\`pressKey\`、\`paste\` 或使用 \`strategy: "event"\`，会把目标窗口临时置前约半秒再还原，期间用户的键盘输入可能落到目标应用；后台 \`paste\` 还可能返回 \`TIMEOUT\`，此时先观察再决定是否重试。不想打扰用户时优先使用元素索引动作（\`setValue\`、元素目标的 \`click\`、\`performSecondaryAction\`），它们不置前。
- 参数不合法（元素索引或坐标格式错误、目标类型错误、鼠标键或滚动方向取值不合法、文本类型错误、按键名无法识别）的错误码是 \`INVALID_ARGUMENT\`，不在上面的错误码列表里；不要原样重试，先改正参数。
- \`selectText\` 按文字定位时只使用最近一次观察里该元素的文字。\`setValue\`、\`typeText\`、\`paste\`、\`pressKey\` 之后（\`actionSent\` 为 \`false\` 的失败除外）先重新观察（\`getAXState()\` 或 \`await app.elements()\`）再按文字选择，否则抛出 \`STALE_STATE\` 且不发出选择请求；也可以直接传 \`{ start, length }\`。点击等其他动作如果会改变文字，同样先重新观察。
`;

const DOC_SUPPLEMENT = `
## TCode 在 Windows 上的补充说明

- 0.6.8 起，观察结果附带同次截图的精简元数据。显式传入 \`{ emit: false }\` 时不展示截图或元数据文本，仍可使用方法的返回值。\`computer.*\` 解封单个文本载荷时会跳过重复的元数据副本。
- **不能操作 TCode 自己的窗口。** 按进程识别，没有设置开关。权限确认卡片和设置页属于 TCode 窗口，模型自行点击会绕开用户确认。被拒绝时错误码为 \`PERMISSION_DENIED\`，改为操作其他应用。该限制只作用于按应用、窗口或元素绑定的操作；不带目标的屏幕坐标输入不受它约束，使用时仍须遵守上面的约定。
- **系统文件对话框。** 对“另存为”“打开”等对话框里的“文件名”文本框使用 \`setValue\` 后，读回和屏幕显示的是新名字，但对话框内部有时仍按原文件名保存（已在经典记事本的另存为中观察到，原因没有查清，也有可能与对话框是否预填了原文件名有关）。保存前重新观察并核对完整保存路径；出现“确认另存为”之类的覆盖确认时选择“否”，除非用户明确要求覆盖。
- **读取耗时。** 这类对话框的界面树有一百多个元素，单次读取可能需要数秒，偶尔出现“响应丢失”。出现后先观察当前界面，不要自动重放同一个动作；避免连续重复读取。
- **写值与修改标记。** 经 \`setValue\` 写入文本后，应用不一定把文档标记为已修改（经典记事本的标题不会出现“*”）。关闭前是否提示保存因应用而异；需要保存时显式使用应用的保存功能并核对结果。
- **身份校验。** 随包的 Windows helper 沿用原版实现，连接身份校验在原版中处于临时关闭状态，任意本地进程可以连接该 helper 的命名管道；原生模块未修改，无法在 TCode 一侧重新启用。仅应在可信的本机环境启用电脑控制。
- **覆盖层标题。** 鼠标指示覆盖层窗口的标题由原生模块绘制，仍是上游名称，无法在不修改原生模块的前提下更改。
- **报告里的协议标识。** 访问报告中的 \`bundle_id\`（\`dev.zcode.cua-helper\`）和 \`api_version\`（\`ZCodeComputerUseIPC-1\`）是与原生模块、运行时约定的协议标识，保留上游名称，不是产品名称，也不能改动。
- **后台应用的键盘输入会短暂置前。** 上文“不抢用户焦点”“\`event\` 对后台应用直接拒绝并返回 \`FOREGROUND_REQUIRED\`”的描述按 macOS 成立，在 Windows 上不完全成立：对后台应用调用 \`typeText\`、\`pressKey\`、\`paste\` 时，helper 会把目标窗口临时置前再恢复原前台窗口（在经典记事本上观察到约 0.4 至 0.6 秒；\`strategy: "event"\` 的动作在后台应用上没有被拒绝，置前时长没有单独测量），其间用户的键盘输入可能落到目标应用。后台 \`paste\` 在同一场景下返回过 \`TIMEOUT\`（\`actionSent\` 为 \`true\`，先观察再决定是否重试）。元素索引动作（\`setValue\`、元素目标的 \`click\`、\`performSecondaryAction\`）不置前，需要不打扰用户时优先使用。
- **\`INVALID_ARGUMENT\`。** 0.6.7 起，SDK 在参数不合法时抛出该错误码（原版统一为 \`INTERNAL\`，上文列表没有它）：元素索引或坐标格式错误、目标类型错误、鼠标键或滚动方向取值不合法、文本类型错误、按键名无法识别。\`retry\` 为 \`"never"\`，原样重发不会成功，先改正参数。
- **\`selectText\` 按文字定位。** SDK 在最近一次观察得到的元素文字上本地算出区间，不额外请求 helper；每次观察（\`getAXState\`、\`getAXStateAndScreenshot\`、\`getScreenshot\`、\`elements()\`，delta 观察同样）都会刷新这份文字。0.6.7 起，\`setValue\`、\`typeText\`、\`paste\`、\`pressKey\` 之后（请求成功、已发出但失败、结果无法确认都算；\`actionSent\` 为 \`false\` 的失败文字没有变化，不算）、下一次观察之前按文字选择会抛出 \`STALE_STATE\`（\`retry\` 为 \`"reobserve"\`，\`actionSent\` 为 \`false\`，不发出选择请求）：先 \`getAXState()\` 或 \`await app.elements()\`，再按文字选择；直接传 \`{ start, length }\` 不受此限制。原版在这种情况下按绑定时的旧文字算出区间，可能选中无关位置且不报错。点击等其他动作是否改变文字取决于控件，SDK 无法判断，需要时自行重新观察。区间按元素 \`value\` 字符串计算，控件自己改写的内容（例如换行）以重新观察得到的为准。
`;

/** 把文本统一成目标换行风格；上游文档使用 CRLF，替换与追加的内容必须与之一致。 */
function withNewline(text, newline) {
  return text.replace(/\r?\n/g, newline);
}

/** 在文档中把唯一的锚点替换掉；锚点不唯一说明上游文档变化，必须停下检查而不是静默跳过。 */
function replaceBootstrap(path, content, newline) {
  const before = withNewline(BOOTSTRAP_ROOT_BEFORE, newline);
  const occurrences = content.split(before).length - 1;
  if (occurrences !== 1) {
    throw new Error(`${path} 的引导语句应当唯一出现，实际 ${occurrences} 次，上游文档可能已变化`);
  }
  return content.replace(before, () => withNewline(BOOTSTRAP_ROOT_AFTER, newline));
}

/**
 * 适配单个随包文档。
 *
 * @param {string} relativePath 相对插件根的路径，使用正斜杠。
 * @param {string} content 已完成品牌与环境变量名替换的文档文本。
 * @returns {string} 适配后的文本；与电脑控制无关的文件原样返回。
 */
export function adaptComputerUseDocument(relativePath, content) {
  const supplement =
    relativePath === SKILL_PATH
      ? SKILL_SUPPLEMENT
      : relativePath === DOC_PATH
        ? DOC_SUPPLEMENT
        : null;
  if (supplement === null) return content;

  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  let replaced = replaceBootstrap(relativePath, content, newline);
  if (relativePath === DOC_PATH) {
    // 方法返回值与宿主展示遵循不同契约，同步更新原文中的解封条件。
    replaced = replaced
      .replace(
        withNewline(
          "itself produced, after one unwrapping step, so a call resolves to one of three\nshapes:",
          newline,
        ),
        withNewline(
          "itself produced after unwrapping. A separate JSON block that mirrors the producer's\ncompact structured metadata is ignored for this step. The metadata remains in the\nhost output. A call resolves to one of three shapes.",
          newline,
        ),
      )
      .replace(
        withNewline(
          "  tree and nothing else: the `structuredContent` that carried `state_id` and the\n  element rows does not survive the unwrap. Use a bound app's `elements()` for\n  that table.",
          newline,
        ),
        "  tree. Use a bound app's `elements()` to access the element table.",
      );
  } else {
    replaced = replaced.replace(
      /identifier\. Do not translate,[\s\S]*?If the exact string does not resolve, call/u,
      withNewline(
        'identifier. Do not translate, localize, normalize, shorten, or remove a suffix.\nA rewritten name resolves to a different app or to nothing, and the failure reads\n"app not found". If the exact string does not resolve, call',
        newline,
      ),
    );
  }
  return replaced.trimEnd() + newline + withNewline(supplement, newline);
}
