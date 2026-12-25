import type { McpServerConfig, TCodeMcpServer } from "@tcode/shared";

export const MCP_SECTIONS = ["tcodeagentmcp"] as const;

export type ServerScope = (typeof MCP_SECTIONS)[number];

export const SOURCE_META: Record<
  ServerScope,
  { label: string; section: string; badgeClass: string }
> = {
  tcodeagentmcp: {
    label: "TCode Agent",
    section: "TCode Agent",
    badgeClass: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400",
  },
};
export type ConfigStorageLevel = "user" | "workspace";
export type McpEditorMode = "form" | "json";

export interface FormState {
  name: string;
  scope: ServerScope;
  storageLevel: ConfigStorageLevel;
  type: "stdio" | "http" | "sse" | "streamableHttp";
  command: string;
  args: string;
  env: string;
  url: string;
  headers: string;
  timeoutMs: string;
  oauth?: string;
  protocolVersion: string;
  // 空串 = 未设置（等价 session，每个会话独立进程）；"workspace" = 同项目会话共用进程。
  isolation: "" | "workspace";
}

export const EMPTY_FORM: FormState = {
  name: "",
  scope: "tcodeagentmcp",
  storageLevel: "user",
  type: "stdio",
  command: "",
  args: "",
  env: "",
  url: "",
  headers: "",
  timeoutMs: "",
  oauth: "",
  protocolVersion: "",
  isolation: "",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function serverToForm(server: TCodeMcpServer): FormState {
  const cfg = server.config;
  let type: FormState["type"];
  if (cfg.type === "sse") {
    type = "sse";
  } else if (cfg.type === "streamableHttp") {
    type = "streamableHttp";
  } else if (cfg.command) {
    type = "stdio";
  } else {
    type = "http";
  }
  return {
    name: server.name,
    scope: "tcodeagentmcp",
    storageLevel: server.scope === "workspace" ? "workspace" : "user",
    type,
    command: cfg.command ?? "",
    args: (cfg.args ?? []).join(" "),
    env: cfg.env ? JSON.stringify(cfg.env, null, 2) : "",
    url: cfg.url ?? "",
    headers: cfg.headers ? JSON.stringify(cfg.headers, null, 2) : "",
    timeoutMs: typeof cfg.timeoutMs === "number" ? String(cfg.timeoutMs) : "",
    oauth: isRecord(cfg.oauth) ? JSON.stringify(cfg.oauth, null, 2) : "",
    // 非法枚举值归一为未设置（等价 auto），与 shared DTO 的 isMcpProtocolVersion
    // 静默丢弃行为对齐；否则 config 里的手滑值会让协议版本下拉显示空白。
    protocolVersion: isMcpProtocolVersion(cfg.protocolVersion) ? cfg.protocolVersion : "",
    // 只把 workspace 视为开启；session、缺失值与非法值都归一为默认会话隔离。
    isolation: cfg.isolation === "workspace" ? "workspace" : "",
  };
}

export function formToConfig(form: FormState): McpServerConfig {
  const timeoutMs = parseTimeoutMs(form.timeoutMs);
  if (form.type === "stdio") {
    let env: Record<string, string> | undefined;
    if (form.env.trim()) {
      try {
        env = JSON.parse(form.env) as Record<string, string>;
      } catch {
        // ignore invalid json until save validation
      }
    }

    return {
      type: "stdio",
      command: form.command,
      args: form.args.trim() ? form.args.trim().split(/\s+/) : [],
      env,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(form.protocolVersion
        ? { protocolVersion: form.protocolVersion as McpServerConfig["protocolVersion"] }
        : {}),
      ...(form.isolation ? { isolation: form.isolation } : {}),
    };
  }

  let headers: Record<string, string> | undefined;
  if (form.headers.trim()) {
    try {
      headers = JSON.parse(form.headers) as Record<string, string>;
    } catch {
      // ignore invalid json until save validation
    }
  }

  let oauth: McpServerConfig["oauth"] | undefined;
  if (form.oauth?.trim()) {
    try {
      oauth = JSON.parse(form.oauth) as McpServerConfig["oauth"];
    } catch {
      // ignore invalid json until save validation
    }
  }

  return {
    type: form.type,
    url: form.url,
    headers,
    ...(oauth !== undefined ? { oauth } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(form.protocolVersion
      ? { protocolVersion: form.protocolVersion as McpServerConfig["protocolVersion"] }
      : {}),
    ...(form.isolation ? { isolation: form.isolation } : {}),
  };
}

function parseTimeoutMs(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

export function formToJsonDraft(form: FormState): string {
  const fallbackName = form.name.trim() || "my-mcp-server";
  return JSON.stringify({ [fallbackName]: formToConfig(form) }, null, 2);
}

/** 表单编辑状态快照；JSON 模式下草稿是用户输入的事实来源。 */
export interface McpFormDraftState {
  editorMode: McpEditorMode;
  form: FormState;
  jsonDraft: string;
}

/**
 * 合并一次表单字段修改并决定是否重建 JSON 草稿。
 *
 * JSON 模式下切换作用域只改变保存目标，不能以尚未包含草稿编辑内容的旧表单重写草稿，
 * 否则用户刚输入的 JSON 会被静默覆盖。
 */
export function applyMcpFormPatch(
  state: McpFormDraftState,
  patch: Partial<FormState>,
): McpFormDraftState {
  const form = { ...state.form, ...patch };
  const patchKeys = Object.keys(patch);
  const scopeOnly = patchKeys.length === 1 && patchKeys[0] === "storageLevel";
  if (state.editorMode !== "json" || scopeOnly) {
    return { ...state, form };
  }
  return { ...state, form, jsonDraft: formToJsonDraft(form) };
}

/** JSON 草稿结构不合法的原因；文案由显示层按当前 locale 选择。 */
export type McpJsonDraftErrorReason =
  | "multipleServers"
  | "invalidServerConfig"
  | "missingServerName";

/**
 * JSON 草稿结构不合法时抛出，只携带结构化原因与可选数量。
 *
 * Bug 原因：这里原来直接抛中文 Error，英文等界面在切换页签或保存失败时仍看到中文提示；
 * 显示层需要按 reason 选择当前语言包的文案。
 */
export class McpJsonDraftError extends Error {
  readonly reason: McpJsonDraftErrorReason;
  readonly count?: number;

  constructor(reason: McpJsonDraftErrorReason, count?: number) {
    super(`mcp-json-draft:${reason}`);
    this.name = "McpJsonDraftError";
    this.reason = reason;
    if (count !== undefined) this.count = count;
  }
}

/** 实时草稿校验的结构化失败原因，由表单换算成当前语言包的提示。 */
export type McpJsonDraftIssue =
  | { code: "syntax"; detail: string }
  | { code: "parseFailed" }
  | { code: "multipleServers"; count: number }
  | { code: "invalidServerConfig" }
  | { code: "missingServerName" }
  | { code: "missingStdioCommand"; name: string }
  | { code: "missingServerUrl"; name: string };

type McpJsonDraftResult =
  | { form: FormState; error: null }
  | { form: null; error: McpJsonDraftIssue };

type DraftMessageIntl = {
  formatMessage: (descriptor: { id: string }, values?: Record<string, string | number>) => string;
};

export function formatMcpJsonDraftError(intl: DraftMessageIntl, error: unknown): string {
  if (error instanceof McpJsonDraftError) {
    switch (error.reason) {
      case "multipleServers":
        return error.count === undefined
          ? intl.formatMessage({ id: "settings.mcp.form.jsonMultipleServers" })
          : intl.formatMessage(
              { id: "settings.mcp.form.jsonMultipleServersCount" },
              { count: error.count },
            );
      case "invalidServerConfig":
        return intl.formatMessage({ id: "settings.mcp.form.jsonInvalidServerConfig" });
      case "missingServerName":
        return intl.formatMessage({ id: "settings.mcp.form.jsonMissingServerName" });
    }
  }
  if (error instanceof SyntaxError) {
    return intl.formatMessage(
      { id: "settings.mcp.form.jsonSyntaxError" },
      { message: error.message },
    );
  }
  return error instanceof Error
    ? error.message
    : intl.formatMessage({ id: "settings.mcp.form.jsonParseError" });
}

export function formatMcpJsonDraftIssue(intl: DraftMessageIntl, issue: McpJsonDraftIssue): string {
  switch (issue.code) {
    case "syntax":
      return intl.formatMessage(
        { id: "settings.mcp.form.jsonSyntaxError" },
        { message: issue.detail },
      );
    case "parseFailed":
      return intl.formatMessage({ id: "settings.mcp.form.jsonParseError" });
    case "multipleServers":
      return intl.formatMessage(
        { id: "settings.mcp.form.jsonMultipleServersCount" },
        { count: issue.count },
      );
    case "invalidServerConfig":
      return intl.formatMessage({ id: "settings.mcp.form.jsonInvalidServerConfig" });
    case "missingServerName":
      return intl.formatMessage({ id: "settings.mcp.form.jsonMissingServerName" });
    case "missingStdioCommand":
      return intl.formatMessage(
        { id: "settings.mcp.form.jsonMissingStdioCommand" },
        { name: issue.name },
      );
    case "missingServerUrl":
      return intl.formatMessage(
        { id: "settings.mcp.form.jsonMissingServerUrl" },
        { name: issue.name },
      );
  }
}

/**
 * 解析并校验 JSON 页签的草稿。
 *
 * 原因：保存按钮在草稿无效时只会变灰，用户看不到是语法错误、一次粘贴了多个服务器还是缺字段。
 * 失败时返回面向用户的原因，由表单展示；成功时返回可直接保存的表单状态。
 */
export function parseMcpJsonDraft(jsonText: string, fallback: FormState): McpJsonDraftResult {
  let form: FormState;
  try {
    form = jsonDraftToForm(jsonText, fallback);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { form: null, error: { code: "syntax", detail: error.message } };
    }
    if (error instanceof McpJsonDraftError) {
      return {
        form: null,
        error:
          error.reason === "multipleServers"
            ? { code: "multipleServers", count: error.count ?? 0 }
            : { code: error.reason },
      };
    }
    return { form: null, error: { code: "parseFailed" } };
  }

  if (form.type === "stdio" && !form.command.trim()) {
    return { form: null, error: { code: "missingStdioCommand", name: form.name } };
  }
  if (form.type !== "stdio" && !form.url.trim()) {
    return { form: null, error: { code: "missingServerUrl", name: form.name } };
  }

  return { form, error: null };
}

export function jsonDraftToForm(jsonText: string, fallback: FormState): FormState {
  const parsed = JSON.parse(jsonText) as unknown;

  let serverName = fallback.name.trim();
  let serverConfig: unknown = parsed;

  if (isRecord(parsed) && isRecord(parsed.mcpServers)) {
    const entries = Object.entries(parsed.mcpServers).filter(([, value]) => isRecord(value));
    if (entries.length !== 1) {
      throw new McpJsonDraftError("multipleServers", entries.length);
    }
    const [singleName, singleConfig] = entries[0]!;
    serverName = singleName;
    serverConfig = singleConfig;
  } else if (isRecord(parsed)) {
    const entries = Object.entries(parsed).filter(([, value]) => isRecord(value));
    const isBareServerConfig = "type" in parsed || "command" in parsed || "url" in parsed;
    if (!isBareServerConfig && entries.length === 1) {
      const [singleName, singleConfig] = entries[0]!;
      serverName = singleName;
      serverConfig = singleConfig;
    } else if (!isBareServerConfig) {
      // 没有 mcpServers 外层、直接并列多个服务器时，整个对象不是某个服务器的配置，
      // 继续往下走会按表单里的名称报“缺少 url”，用户看不出是粘贴了多个服务器。
      // 只统计带 type、command 或 url 的条目，单个配置里的 env、headers 等对象字段不算服务器。
      const serverEntries = entries.filter(([, value]) => looksLikeServerConfig(value));
      if (serverEntries.length > 1) {
        throw new McpJsonDraftError("multipleServers", serverEntries.length);
      }
    }
  }

  if (!isRecord(serverConfig)) {
    throw new McpJsonDraftError("invalidServerConfig");
  }

  if (!serverName) {
    throw new McpJsonDraftError("missingServerName");
  }

  const normalizedConfig = serverConfig as McpServerConfig;
  let normalizedType: FormState["type"];
  if (normalizedConfig.type === "sse") {
    normalizedType = "sse";
  } else if (normalizedConfig.type === "streamableHttp") {
    normalizedType = "streamableHttp";
  } else if (normalizedConfig.type === "stdio" || normalizedConfig.command) {
    // 显式声明 stdio 时，即使 command 还是空的也按本地进程处理：
    // 系统生成的 stdio 模板 command 为空，按命令是否存在判断会把它当成远程服务，
    // 校验提示缺少 url，切回表单页签时类型也会被改成 http。
    normalizedType = "stdio";
  } else {
    normalizedType = "http";
  }

  return {
    name: serverName,
    scope: fallback.scope,
    storageLevel: fallback.storageLevel,
    type: normalizedType,
    command: normalizedConfig.command ?? "",
    args: Array.isArray(normalizedConfig.args) ? normalizedConfig.args.join(" ") : "",
    env: normalizedConfig.env ? JSON.stringify(normalizedConfig.env, null, 2) : "",
    url: normalizedConfig.url ?? "",
    headers: normalizedConfig.headers ? JSON.stringify(normalizedConfig.headers, null, 2) : "",
    // JSON 模式会先转成 FormState 再保存；这里必须保留 timeoutMs，
    // 否则用户粘贴的 MCP tool 超时配置会被表单保存链路吞掉。
    timeoutMs:
      typeof normalizedConfig.timeoutMs === "number" ? String(normalizedConfig.timeoutMs) : "",
    // JSON 模式没有 OAuth 表单控件，但保存仍会走 FormState；
    // 需要隐藏保留 oauth，避免 Notion 等授权型 MCP 被保存成裸连配置。
    oauth: isRecord(normalizedConfig.oauth) ? JSON.stringify(normalizedConfig.oauth, null, 2) : "",
    // 手工配置的 protocolVersion 兼容开关也必须保留，否则 UI 编辑保存后
    // 会被表单链路吞掉，非标 legacy server 的兼容配置被静默还原成 auto。
    // 非法枚举值同样归一为未设置，不把可立即发现的配置错误留给连接阶段。
    protocolVersion: isMcpProtocolVersion(normalizedConfig.protocolVersion)
      ? normalizedConfig.protocolVersion
      : "",
    // JSON 模式同样先转成 FormState 再保存；保留共用进程开关，默认仍为会话隔离。
    isolation: normalizedConfig.isolation === "workspace" ? "workspace" : "",
  };
}

function looksLikeServerConfig(value: unknown): boolean {
  return isRecord(value) && ("type" in value || "command" in value || "url" in value);
}

// 与 shared 层 convertToTCodeAgentMcpServer 的 isMcpProtocolVersion 守卫保持同一语义：
// 非法枚举值在 UI 读取侧就归一为未设置（等价 auto），不留给连接阶段。
function isMcpProtocolVersion(value: unknown): value is "legacy" | "auto" | "2026-07-28" {
  return value === "legacy" || value === "auto" || value === "2026-07-28";
}
