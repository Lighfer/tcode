import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TID_MCP_FORM_ISOLATION_SWITCH,
  type McpServerConfig,
  type TCodeMcpServer,
} from "@tcode/shared";
import { TCodeIntlProvider } from "../src/i18n/IntlProvider.js";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import { McpServerForm } from "../src/settings/McpServerForm.js";

import {
  applyMcpFormPatch,
  EMPTY_FORM,
  formatMcpJsonDraftIssue,
  formToConfig,
  formToJsonDraft,
  jsonDraftToForm,
  parseMcpJsonDraft,
  serverToForm,
  type McpJsonDraftIssue,
} from "../src/settings/mcpSettingsShared.js";

function formatIssue(locale: "zh-CN" | "en-US", issue: McpJsonDraftIssue): string {
  const dict: Record<string, string> = locale === "zh-CN" ? zhCN : enUS;
  return formatMcpJsonDraftIssue(
    {
      formatMessage: ({ id }, values) => {
        let message = dict[id] ?? id;
        for (const [key, value] of Object.entries(values ?? {})) {
          message = message.replaceAll(`{${key}}`, String(value));
        }
        return message;
      },
    },
    issue,
  );
}

test("一次粘贴多个服务器时说明数量和处理办法，而不是只让保存按钮变灰", () => {
  const draft = JSON.stringify({
    mcpServers: {
      alpha: { command: "node", args: ["a.js"] },
      beta: { type: "http", url: "http://127.0.0.1:9000/mcp" },
    },
  });

  const result = parseMcpJsonDraft(draft, EMPTY_FORM);

  assert.equal(result.form, null);
  assert.equal(result.error?.code, "multipleServers");
  if (result.error?.code === "multipleServers") assert.equal(result.error.count, 2);
  assert.match(formatIssue("zh-CN", result.error!), /一次只能保存一个/);
  assert.match(formatIssue("zh-CN", result.error!), /2 个/);
  assert.match(formatIssue("en-US", result.error!), /only one MCP server/u);
  assert.match(formatIssue("en-US", result.error!), /2/u);
});

test("没有 mcpServers 外层、直接并列多个服务器时同样说明数量，而不是提示缺少字段", () => {
  const draft = JSON.stringify({
    alpha: { command: "node", args: ["a.js"] },
    beta: { type: "http", url: "http://127.0.0.1:9000/mcp" },
  });

  const result = parseMcpJsonDraft(draft, EMPTY_FORM);

  assert.equal(result.form, null);
  assert.equal(result.error?.code, "multipleServers");
  if (result.error?.code === "multipleServers") assert.equal(result.error.count, 2);
  assert.match(formatIssue("zh-CN", result.error!), /一次只能保存一个/);
  assert.match(formatIssue("zh-CN", result.error!), /2 个/);
  assert.doesNotMatch(
    formatIssue("zh-CN", result.error!),
    /缺少/,
    "并列的服务器不能被当成一个缺字段的服务器",
  );
});

test("单个服务器配置里的 env、headers 对象字段不会被当成多个服务器", () => {
  // 没有外层名称的单个配置沿用表单里已填的服务器名称
  const result = parseMcpJsonDraft(
    JSON.stringify({ command: "node", env: { A: "1" }, headers: { B: "2" } }),
    { ...EMPTY_FORM, name: "gamma" },
  );

  assert.equal(result.error, null);
  assert.equal(result.form?.name, "gamma");
  assert.equal(result.form?.command, "node");
});

test("JSON 语法错误给出解析器的位置信息", () => {
  const result = parseMcpJsonDraft('{"alpha": {"command": "node",', EMPTY_FORM);

  assert.equal(result.form, null);
  assert.equal(result.error?.code, "syntax");
  assert.match(formatIssue("zh-CN", result.error!), /^JSON 格式错误：/);
  assert.match(formatIssue("en-US", result.error!), /^JSON syntax error: /);
});

test("远程服务缺少 url、本地进程缺少 command 时分别指出缺少的字段", () => {
  const remote = parseMcpJsonDraft(JSON.stringify({ alpha: { type: "http" } }), EMPTY_FORM);
  const local = parseMcpJsonDraft(JSON.stringify({ beta: { type: "stdio" } }), EMPTY_FORM);

  assert.equal(remote.form, null);
  assert.equal(remote.error?.code, "missingServerUrl");
  if (remote.error?.code === "missingServerUrl") assert.equal(remote.error.name, "alpha");
  assert.match(formatIssue("zh-CN", remote.error!), /alpha.*url/);
  assert.equal(local.form, null);
  assert.equal(local.error?.code, "missingStdioCommand");
  if (local.error?.code === "missingStdioCommand") assert.equal(local.error.name, "beta");
  assert.match(formatIssue("zh-CN", local.error!), /beta.*command/);
  assert.doesNotMatch(
    formatIssue("zh-CN", local.error!),
    /url/,
    "本地进程不能被当成远程服务而提示缺少 url",
  );
});

test("系统生成的 stdio 模板（command 为空）解析后仍是 stdio，不会被还原成远程服务", () => {
  const template = formToJsonDraft(EMPTY_FORM);

  assert.equal(jsonDraftToForm(template, EMPTY_FORM).type, "stdio");

  const result = parseMcpJsonDraft(template, EMPTY_FORM);
  assert.equal(result.form, null);
  assert.equal(result.error?.code, "missingStdioCommand");
  assert.match(formatIssue("zh-CN", result.error!), /command/);
  assert.doesNotMatch(formatIssue("zh-CN", result.error!), /url/);
});

test("结构不合法与缺少服务器名按原因返回，英文界面不显示中文", () => {
  const invalid = parseMcpJsonDraft(JSON.stringify(["alpha"]), EMPTY_FORM);
  assert.equal(invalid.error?.code, "invalidServerConfig");
  assert.doesNotMatch(formatIssue("en-US", invalid.error!), /[\u4e00-\u9fff]/);

  const missingName = parseMcpJsonDraft(JSON.stringify({ command: "node" }), {
    ...EMPTY_FORM,
    name: "",
  });
  assert.equal(missingName.error?.code, "missingServerName");
  assert.doesNotMatch(formatIssue("en-US", missingName.error!), /[\u4e00-\u9fff]/);
  assert.match(formatIssue("zh-CN", missingName.error!), /server 名称/);
});

test("单个有效服务器解析成表单且没有错误", () => {
  const result = parseMcpJsonDraft(
    JSON.stringify({ mcpServers: { alpha: { command: "node", args: ["a.js"] } } }),
    EMPTY_FORM,
  );

  assert.equal(result.error, null);
  assert.equal(result.form?.name, "alpha");
  assert.equal(result.form?.type, "stdio");
  assert.equal(result.form?.command, "node");
});

function makeServer(config: McpServerConfig): TCodeMcpServer {
  return {
    id: "alpha",
    name: "alpha",
    config,
    enabled: true,
    source: "tcodeagentmcp",
    scope: "user",
  };
}

test("同项目共用进程默认关闭，配置中不写入 isolation 字段", () => {
  assert.equal(EMPTY_FORM.isolation, "");

  const config = formToConfig({ ...EMPTY_FORM, name: "alpha", command: "node" });
  assert.equal("isolation" in config, false);

  const restored = jsonDraftToForm(formToJsonDraft({ ...EMPTY_FORM, name: "alpha" }), EMPTY_FORM);
  assert.equal(restored.isolation, "");
});

test("共用进程开关在 stdio 与 HTTP 配置间双向同步", () => {
  const stdioForm = serverToForm(
    makeServer({ type: "stdio", command: "node", isolation: "workspace" }),
  );
  assert.equal(stdioForm.isolation, "workspace");
  assert.equal(formToConfig(stdioForm).isolation, "workspace");

  const httpForm = {
    ...EMPTY_FORM,
    type: "http" as const,
    url: "http://127.0.0.1:9000/mcp",
    isolation: "workspace" as const,
  };
  assert.equal(formToConfig(httpForm).isolation, "workspace");
});

test("session 与非法 isolation 归一为关闭，JSON 草稿保留 workspace", () => {
  assert.equal(serverToForm(makeServer({ command: "node", isolation: "session" })).isolation, "");
  assert.equal(
    serverToForm(makeServer({ command: "node", isolation: "unexpected" })).isolation,
    "",
  );

  const draft = JSON.stringify({
    mcpServers: {
      alpha: {
        type: "stdio",
        command: "node",
        isolation: "workspace",
      },
    },
  });
  const parsed = parseMcpJsonDraft(draft, EMPTY_FORM);
  assert.equal(parsed.error, null);
  assert.equal(parsed.form?.isolation, "workspace");
  assert.equal(JSON.parse(formToJsonDraft(parsed.form!)).alpha.isolation, "workspace");
});

test("MCP 表单显示共用进程开关并反映已保存状态", () => {
  const renderForm = (initial?: TCodeMcpServer) =>
    renderToStaticMarkup(
      createElement(
        TCodeIntlProvider,
        { initialLocale: "zh-CN" },
        createElement(McpServerForm, {
          initial,
          editorMode: "form",
          onEditorModeChange: () => {},
          onSave: () => {},
          onCancel: () => {},
          scopeKey: "user",
          workspaceTabs: [],
          onScopeKeyChange: () => {},
        }),
      ),
    );

  const defaultMarkup = renderForm();
  assert.match(defaultMarkup, new RegExp(TID_MCP_FORM_ISOLATION_SWITCH, "u"));
  assert.match(defaultMarkup, /aria-checked="false"/u);
  assert.match(defaultMarkup, /同项目会话共用进程/u);
  assert.match(defaultMarkup, /有状态的服务可能在会话间共享状态/u);

  const workspaceMarkup = renderForm(
    makeServer({ type: "stdio", command: "node", isolation: "workspace" }),
  );
  assert.match(workspaceMarkup, /aria-checked="true"/u);
});

test("JSON 草稿编辑后切换作用域不丢失草稿，保存目标跟随新作用域", () => {
  const editedDraft = JSON.stringify(
    {
      "docs-server": {
        type: "http",
        url: "http://127.0.0.1:9000/mcp",
        timeoutMs: 45000,
      },
    },
    null,
    2,
  );
  const state = {
    editorMode: "json" as const,
    form: { ...EMPTY_FORM, name: "old-server", storageLevel: "user" as const },
    jsonDraft: editedDraft,
  };

  const switchedUser = applyMcpFormPatch(state, { storageLevel: "workspace" });
  assert.equal(switchedUser.jsonDraft, editedDraft);
  assert.equal(switchedUser.form.storageLevel, "workspace");
  const saved = jsonDraftToForm(switchedUser.jsonDraft, switchedUser.form);
  assert.equal(saved.name, "docs-server");
  assert.equal(saved.storageLevel, "workspace");
  assert.equal(saved.timeoutMs, "45000");

  const switchedWorkspace = applyMcpFormPatch(
    { ...switchedUser, form: { ...switchedUser.form, storageLevel: "workspace" } },
    { storageLevel: "user" },
  );
  assert.equal(switchedWorkspace.jsonDraft, editedDraft);
  assert.equal(switchedWorkspace.form.storageLevel, "user");

  // 表单模式不维护 JSON 草稿，切换回 JSON 页签时由组件重新生成。
  const formMode = applyMcpFormPatch(
    { editorMode: "form", form: EMPTY_FORM, jsonDraft: "" },
    { name: "plain-server", type: "http", url: "http://127.0.0.1:7000/mcp" },
  );
  assert.equal(formMode.jsonDraft, "");
  assert.equal(formMode.form.name, "plain-server");
});
