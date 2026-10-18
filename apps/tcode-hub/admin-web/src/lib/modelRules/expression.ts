/** 请求参数映射表达式：编译求值、写法无关的等价比较，以及面向管理员的中文错误说明。 */
import {
  RestrictedCelError,
  compileModelOptionMap,
  type JsonObject,
  type JsonValue,
  type ModelOptionMapProgram,
  type ModelOptionName,
} from "@tcode/model-option-map";

const MAX_CACHED_PROGRAMS = 256;
const programCache = new Map<string, ModelOptionMapProgram>();

/** 校验表达式时使用的示例输入：思考档位取 enabled，输出长度取常见数值。 */
const SAMPLE_INPUT: Readonly<Record<ModelOptionName, string | number>> = {
  reasoningLevel: "enabled",
  maxOutputTokens: 1024,
};

function compiled(source: string, variable: ModelOptionName): ModelOptionMapProgram {
  const key = `${variable}\u0000${source}`;
  const cached = programCache.get(key);
  if (cached) return cached;
  const program = compileModelOptionMap(source, variable);
  if (programCache.size >= MAX_CACHED_PROGRAMS) programCache.clear();
  programCache.set(key, program);
  return program;
}

/** 编译并求值；表达式有误时抛出 `RestrictedCelError`。 */
export function evaluateOptionMap(
  source: string,
  variable: ModelOptionName,
  input: string | number,
): JsonObject {
  return compiled(source, variable).evaluate(input);
}

/** 字符串字面量结束位置（含结束引号）；未闭合时返回源码末尾。 */
function stringEnd(source: string, start: number): number {
  const quote = source[start];
  for (let index = start + 1; index < source.length; index += 1) {
    if (source[index] === "\\") index += 1;
    else if (source[index] === quote) return index + 1;
  }
  return source.length;
}

/** 把单引号字符串改写成等价的双引号字符串，其余原样保留。 */
function toDoubleQuoted(literal: string): string {
  if (literal[0] === '"') return literal;
  let result = '"';
  const closed = literal.length > 1 && literal.endsWith("'");
  const body = literal.slice(1, closed ? -1 : undefined);
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]!;
    if (char === "\\" && index + 1 < body.length) {
      const next = body[index + 1]!;
      result += next === "'" ? "'" : `\\${next}`;
      index += 1;
    } else {
      result += char === '"' ? '\\"' : char;
    }
  }
  return closed ? `${result}"` : result;
}

/** 去掉字符串之外的空白并统一引号，让仅排版不同的表达式可以直接比较。 */
export function normalizeExpression(source: string): string {
  let result = "";
  let index = 0;
  while (index < source.length) {
    const char = source[index]!;
    if (char === '"' || char === "'") {
      const end = stringEnd(source, index);
      result += toDoubleQuoted(source.slice(index, end));
      index = end;
    } else {
      if (!/\s/u.test(char)) result += char;
      index += 1;
    }
  }
  return result;
}

/** 按键名排序后序列化，使键顺序不同但含义相同的结果得到同一文本。 */
export function stableStringify(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as JsonObject;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key]!)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** 两个映射在给定输入下产生相同请求片段即视为等价；任一方无法求值则视为不等价。 */
export function sameOptionMap(
  left: string,
  right: string,
  variable: ModelOptionName,
  inputs: readonly (string | number)[],
): boolean {
  if (normalizeExpression(left) === normalizeExpression(right)) return true;
  try {
    return inputs.every(
      (input) =>
        stableStringify(evaluateOptionMap(left, variable, input)) ===
        stableStringify(evaluateOptionMap(right, variable, input)),
    );
  } catch {
    return false;
  }
}

const ERROR_TEXTS: ReadonlyArray<readonly [RegExp, (match: RegExpExecArray) => string]> = [
  [/^expression must not be empty/u, () => "内容不能为空"],
  [/^model option map must return a JSON object/u, () => "结果必须是 JSON 对象（以 { 开头）"],
  [/^member access is not supported/u, () => "不支持用“.”访问成员"],
  [/^function calls are not supported/u, () => "不支持函数调用"],
  [/^unexpected token (.+)$/u, (match) => `出现了不该出现的符号 ${match[1]}`],
  [/^unsupported token (.+)$/u, (match) => `不支持的字符 ${match[1]}`],
  [/^number literal is not JSON-safe/u, () => "数字超出了 JSON 能表示的范围"],
  [/^invalid number literal/u, () => "数字写法不正确"],
  [/^unknown identifier (.+)$/u, (match) => `未知的名称 ${match[1]}`],
  [/^object keys must be string literals/u, () => "对象的键必须是带引号的字符串"],
  [/^duplicate object key (.+)$/u, (match) => `对象里重复出现了键 ${match[1]}`],
  [/^expected (.+)$/u, (match) => `这里应当出现 ${match[1]}`],
  [/^unsupported operator (.+)$/u, (match) => `不支持运算符 ${match[1]}`],
  [/^comparison operands must have the same/u, () => "比较的两边必须同为数字或同为字符串"],
  [/^boolean operand required/u, () => "这里需要布尔值（true 或 false）"],
  [/^numeric operand required/u, () => "这里需要数字"],
  [/^numeric result is not JSON-safe/u, () => "计算结果超出了 JSON 能表示的数字范围"],
  [/^input value must be a string or number/u, () => "输入值必须是字符串或数字"],
  [/^unterminated string literal/u, () => "字符串缺少结束引号"],
  [/^unterminated string escape/u, () => "字符串末尾的转义符不完整"],
  [/^invalid unicode escape/u, () => "\\u 转义后需要 4 位十六进制数字"],
  [/^unsupported string escape (.+)$/u, (match) => `不支持的转义写法 ${match[1]}`],
];

/** 把表达式错误翻译成中文，并在能定位时附上字符位置。 */
export function explainExpressionError(error: unknown, variable?: ModelOptionName): string {
  if (!(error instanceof RestrictedCelError)) return "表达式无法解析，请检查语法";
  const detail = error.message.replace(/ at offset \d+$/u, "");
  let text = "语法不被支持";
  for (const [pattern, translate] of ERROR_TEXTS) {
    const match = pattern.exec(detail);
    if (match) {
      text = translate(match);
      break;
    }
  }
  if (variable && detail.startsWith("unknown identifier")) text += `，这里只能使用变量 ${variable}`;
  const position = error.offset > 0 ? `（第 ${error.offset + 1} 个字符附近）` : "";
  return `表达式有误：${text}${position}`;
}

/** 表达式可用返回 `null`，否则返回中文原因。 */
export function checkOptionMap(source: string, variable: ModelOptionName): string | null {
  try {
    evaluateOptionMap(source, variable, SAMPLE_INPUT[variable]);
    return null;
  } catch (error) {
    return explainExpressionError(error, variable);
  }
}
