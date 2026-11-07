import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMPTY_FORM,
  formToJsonDraft,
  jsonDraftToForm,
  parseMcpJsonDraft,
} from "../src/settings/mcpSettingsShared.js";

test("一次粘贴多个服务器时说明数量和处理办法，而不是只让保存按钮变灰", () => {
  const draft = JSON.stringify({
    mcpServers: {
      alpha: { command: "node", args: ["a.js"] },
      beta: { type: "http", url: "http://127.0.0.1:9000/mcp" },
    },
  });

  const result = parseMcpJsonDraft(draft, EMPTY_FORM);

  assert.equal(result.form, null);
  assert.match(result.error ?? "", /一次只能保存一个/);
  assert.match(result.error ?? "", /2 个/);
});

test("没有 mcpServers 外层、直接并列多个服务器时同样说明数量，而不是提示缺少字段", () => {
  const draft = JSON.stringify({
    alpha: { command: "node", args: ["a.js"] },
    beta: { type: "http", url: "http://127.0.0.1:9000/mcp" },
  });

  const result = parseMcpJsonDraft(draft, EMPTY_FORM);

  assert.equal(result.form, null);
  assert.match(result.error ?? "", /一次只能保存一个/);
  assert.match(result.error ?? "", /2 个/);
  assert.doesNotMatch(result.error ?? "", /缺少/, "并列的服务器不能被当成一个缺字段的服务器");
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
  assert.match(result.error ?? "", /^JSON 格式错误：/);
});

test("远程服务缺少 url、本地进程缺少 command 时分别指出缺少的字段", () => {
  const remote = parseMcpJsonDraft(JSON.stringify({ alpha: { type: "http" } }), EMPTY_FORM);
  const local = parseMcpJsonDraft(JSON.stringify({ beta: { type: "stdio" } }), EMPTY_FORM);

  assert.equal(remote.form, null);
  assert.match(remote.error ?? "", /alpha.*url/);
  assert.equal(local.form, null);
  assert.match(local.error ?? "", /beta.*command/);
  assert.doesNotMatch(local.error ?? "", /url/, "本地进程不能被当成远程服务而提示缺少 url");
});

test("系统生成的 stdio 模板（command 为空）解析后仍是 stdio，不会被还原成远程服务", () => {
  const template = formToJsonDraft(EMPTY_FORM);

  assert.equal(jsonDraftToForm(template, EMPTY_FORM).type, "stdio");

  const result = parseMcpJsonDraft(template, EMPTY_FORM);
  assert.equal(result.form, null);
  assert.match(result.error ?? "", /command/);
  assert.doesNotMatch(result.error ?? "", /url/);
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
