// Tailwind 配置的静态词法提取与主题 token 转换（绝不执行配置代码；动态表达式跳过并记录）。
import { GENERIC_FAMILIES, lengthPx, parseColor } from "./design-tokens.mjs";

const UNKNOWN = Symbol("unknown");
const WORD = /(?:[A-Za-z_$][\w$]*|\d[\d._]*(?:e[+-]?\d+)?|\.\.\.|=>)/y;

function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (source.startsWith("//", i)) {
      i = source.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      let value = "";
      let dynamic = false;
      while (j < source.length && source[j] !== c) {
        if (source[j] === "\\") {
          value += source[j + 1] ?? "";
          j += 2;
          continue;
        }
        if (c === "`" && source.startsWith("${", j)) dynamic = true;
        value += source[j];
        j += 1;
      }
      tokens.push({ type: dynamic ? "dynamic" : "string", value });
      i = j + 1;
      continue;
    }
    WORD.lastIndex = i;
    const word = WORD.exec(source);
    if (word) {
      tokens.push({
        type: /^[\d]/.test(word[0]) ? "number" : /^[A-Za-z_$]/.test(word[0]) ? "ident" : "punct",
        value: word[0],
      });
      i += word[0].length;
      continue;
    }
    tokens.push({ type: "punct", value: c });
    i += 1;
  }
  return tokens;
}

class LiteralParser {
  constructor(tokens, skipped) {
    this.tokens = tokens;
    this.pos = 0;
    this.skipped = skipped;
  }
  peek() {
    return this.tokens[this.pos];
  }
  is(value) {
    return this.peek()?.type === "punct" && this.peek().value === value;
  }
  // Skips one expression we do not understand (function, identifier, call, spread target...).
  skipExpression(label) {
    let depth = 0;
    const start = this.pos;
    while (this.pos < this.tokens.length) {
      const token = this.peek();
      if (token.type === "punct") {
        if ("([{".includes(token.value)) depth += 1;
        else if (")]}".includes(token.value)) {
          if (depth === 0) break;
          depth -= 1;
        } else if (token.value === "," && depth === 0) break;
      }
      this.pos += 1;
    }
    if (this.pos > start) this.skipped.push(label);
    return UNKNOWN;
  }
  value(label) {
    const token = this.peek();
    if (!token) return UNKNOWN;
    if (token.type === "string" || token.type === "number") {
      // A literal followed by an operator (`'a' + b`) is an expression we skip.
      const next = this.tokens[this.pos + 1];
      if (next && next.type === "punct" && !",}]".includes(next.value))
        return this.skipExpression(label);
      this.pos += 1;
      return String(token.value);
    }
    if (this.is("{")) return this.object(label);
    if (this.is("[")) return this.array(label);
    return this.skipExpression(label);
  }
  object(label) {
    const result = {};
    this.pos += 1;
    while (this.pos < this.tokens.length && !this.is("}")) {
      if (this.is("...")) {
        this.pos += 1;
        this.skipExpression(`${label}.(spread)`);
      } else {
        const key = this.peek();
        if (key.type === "ident" || key.type === "string" || key.type === "number") {
          this.pos += 1;
          if (this.is(":")) {
            this.pos += 1;
            result[key.value] = this.value(`${label}.${key.value}`);
          } else this.skipExpression(`${label}.${key.value}`);
        } else this.skipExpression(`${label}.(computed)`);
      }
      if (this.is(",")) this.pos += 1;
      else if (!this.is("}")) this.pos += 1;
    }
    this.pos += 1;
    return result;
  }
  array(label) {
    const result = [];
    this.pos += 1;
    while (this.pos < this.tokens.length && !this.is("]")) {
      result.push(this.value(`${label}[${result.length}]`));
      if (this.is(",")) this.pos += 1;
      else if (!this.is("]")) this.pos += 1;
    }
    this.pos += 1;
    return result;
  }
}

/** Reads `theme` (and `theme.extend`) from a Tailwind config's source text. */
export function parseTailwindTheme(source) {
  const tokens = tokenize(source);
  const skipped = [];
  for (let i = 0; i + 2 < tokens.length; i += 1) {
    if (tokens[i].value === "theme" && tokens[i + 1].value === ":" && tokens[i + 2].value === "{") {
      const parser = new LiteralParser(tokens, skipped);
      parser.pos = i + 2;
      const theme = parser.object("theme");
      const extend = theme.extend && theme.extend !== UNKNOWN ? theme.extend : {};
      const pick = (key) =>
        [theme[key], extend[key]].filter(
          (part) => part && part !== UNKNOWN && typeof part === "object",
        );
      return {
        colors: pick("colors"),
        fontFamily: pick("fontFamily"),
        spacing: pick("spacing"),
        borderRadius: pick("borderRadius"),
        skipped,
      };
    }
  }
  return { colors: [], fontFamily: [], spacing: [], borderRadius: [], skipped };
}

function flatten(object, prefix, out) {
  for (const [key, value] of Object.entries(object)) {
    const name = key === "DEFAULT" ? prefix : prefix ? `${prefix}-${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) flatten(value, name, out);
    else out.push([name, value]);
  }
  return out;
}

function quoteFamily(family) {
  return GENERIC_FAMILIES.has(family.toLowerCase()) || /^[\w-]+$/.test(family)
    ? family
    : `"${family}"`;
}

/** 解析单份 Tailwind 配置并把静态颜色、字体、间距与圆角 token 写入收集器。 */
export function importTailwindSource({ text, source, viaVars, add, skipped }) {
  const theme = parseTailwindTheme(text);
  skipped.push(
    ...theme.skipped.map((label) => `${source}: ${label} (not a static literal; not executed)`),
  );
  for (const part of theme.colors) {
    for (const [key, raw] of flatten(part, "", [])) {
      const value = viaVars(raw);
      if (typeof value === "string" && parseColor(value))
        add("colors", key, value, `tailwind colors${raw !== value ? ` (${raw})` : ""}`, source);
      else if (value !== UNKNOWN)
        skipped.push(`${source}: colors.${key} = ${String(value)} (not a color literal)`);
    }
  }
  for (const part of theme.fontFamily) {
    for (const [key, value] of Object.entries(part)) {
      const list = Array.isArray(value)
        ? Array.isArray(value[0])
          ? value[0]
          : value
        : typeof value === "string"
          ? value.split(",")
          : [];
      const families = list
        .filter((family) => typeof family === "string")
        .map((family) => family.trim().replace(/^['"]|['"]$/g, ""));
      if (families.length > 0)
        add(
          "fonts",
          `font-${key}`,
          families.map(quoteFamily).join(", "),
          "tailwind fontFamily",
          source,
        );
    }
  }
  for (const [section, prefix, entries] of [
    ["spacing", "spacing", theme.spacing],
    ["radii", "rounded", theme.borderRadius],
  ]) {
    for (const part of entries) {
      for (const [key, raw] of flatten(part, "", [])) {
        const value = viaVars(raw);
        const label = `${section === "radii" ? "borderRadius" : "spacing"}.${key || "DEFAULT"}`;
        if (typeof value === "string" && lengthPx(value) !== null)
          add(
            section,
            key ? `${prefix}-${key}` : prefix,
            value,
            `tailwind ${label}${raw !== value ? ` (${raw})` : ""}`,
            source,
          );
        else if (value !== UNKNOWN)
          skipped.push(`${source}: ${label} = ${String(raw)} (not a plain length)`);
      }
    }
  }
}
