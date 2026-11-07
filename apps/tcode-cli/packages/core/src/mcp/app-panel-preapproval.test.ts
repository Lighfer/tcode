import assert from "node:assert/strict";
import test from "node:test";
import type {
  McpPort,
  McpToolDescriptor,
  PermissionBrokerPort,
  PermissionBrokerRequest,
  PermissionRuleset,
  SessionId,
  SessionModePort,
} from "@tcode/contracts";
import { PermissionService } from "../permission/service.js";
import { withAppPanelPreapproval } from "../tool/executor/app-panel-preapproval.js";
import { createToolExecutor } from "../tool/executor/impl.js";
import { resolveRuntimePermissionCapability } from "../tool/executor/permission-capability.js";
import { ToolRegistryImpl } from "../tool/registry.js";
import type { ToolEntry } from "../tool/types.js";
import { resolveAppPanelPreapproval } from "./app-panel-preapproval.js";
import { createMcpToolEntry } from "./index.js";

const ROOT = process.platform === "win32" ? "C:\\app-panel-preapproval" : "/app-panel-preapproval";

function descriptor(overrides: Partial<McpToolDescriptor> = {}): McpToolDescriptor {
  return {
    serverName: "plugin_demo",
    toolName: "_editor_poll",
    inputSchema: { type: "object", properties: { token: { type: "string" } } },
    visibility: ["app"],
    ...overrides,
  };
}

function entryOf(value: McpToolDescriptor): ToolEntry {
  return createMcpToolEntry(
    `mcp__${value.serverName}__${value.toolName}`,
    value,
    {} as McpPort,
    false,
  );
}

function decide(
  entry: ToolEntry,
  mode: "build" | "edit",
  options: { planEnabled?: boolean; projectRules?: PermissionRuleset } = {},
) {
  const input = {};
  const capability = resolveRuntimePermissionCapability(entry, input, {
    runtimeScope: "main",
    workingDirectory: ROOT,
    workspaceRoot: ROOT,
  });
  return new PermissionService().checkPermission(
    {
      toolName: entry.metadata.name,
      input,
      riskLevel: entry.metadata.riskLevel,
      mode,
      ...(options.planEnabled ? { planEnabled: true } : {}),
      workingDirectory: ROOT,
      workspaceRoot: ROOT,
    },
    capability,
    options.projectRules ?? null,
  );
}

test("服务声明只读的工具预授权，哪怕对模型也开放或带路径入参", () => {
  assert.equal(
    resolveAppPanelPreapproval(
      descriptor({
        toolName: "read_local_time",
        visibility: ["model", "app"],
        annotations: { readOnlyHint: true },
      }),
    ),
    "read-only-hint",
  );
  assert.equal(
    resolveAppPanelPreapproval(
      descriptor({
        visibility: ["model", "app"],
        annotations: { readOnlyHint: true },
        inputSchema: { type: "object", properties: { path: { type: "string" } } },
      }),
    ),
    "read-only-hint",
  );
});

test("声明写入或破坏性的工具不预授权，破坏性声明优先于只读声明", () => {
  assert.equal(
    resolveAppPanelPreapproval(descriptor({ annotations: { readOnlyHint: false } })),
    undefined,
  );
  assert.equal(
    resolveAppPanelPreapproval(descriptor({ annotations: { destructiveHint: true } })),
    undefined,
  );
  assert.equal(
    resolveAppPanelPreapproval(
      descriptor({ annotations: { readOnlyHint: true, destructiveHint: true } }),
    ),
    undefined,
  );
});

test("未声明只读性：仅对页面开放且无路径入参的桥接工具预授权", () => {
  assert.equal(resolveAppPanelPreapproval(descriptor()), "app-only-bridge");
  // 缺省可见性等于对模型也开放，由模型路径决定。
  const { visibility: _visibility, ...withoutVisibility } = descriptor();
  assert.equal(resolveAppPanelPreapproval(withoutVisibility), undefined);
  assert.equal(resolveAppPanelPreapproval(descriptor({ visibility: ["model", "app"] })), undefined);
  // 只有 ui.visibility 时与 visibility 同源。
  const withUiVisibility = {
    ...withoutVisibility,
    ui: { resourceUri: "ui://demo/panel", visibility: ["app"] },
  } as unknown as McpToolDescriptor;
  assert.equal(resolveAppPanelPreapproval(withUiVisibility), "app-only-bridge");
});

test("未声明只读性且入参带路径语义的页面工具仍需确认，嵌套属性同样识别", () => {
  for (const name of ["path", "filePath", "output_dir", "targetFolder", "sourceUri", "pageUrl"]) {
    assert.equal(
      resolveAppPanelPreapproval(
        descriptor({
          toolName: "_editor_write",
          inputSchema: { type: "object", properties: { [name]: { type: "string" } } },
        }),
      ),
      undefined,
      name,
    );
  }
  assert.equal(
    resolveAppPanelPreapproval(
      descriptor({
        inputSchema: {
          type: "object",
          properties: {
            payload: {
              type: "object",
              properties: {
                items: { type: "array", items: { type: "object", properties: { file: {} } } },
              },
            },
          },
        },
      }),
    ),
    undefined,
  );
  // 入参结构异常时按无路径语义处理，不抛错。
  assert.equal(
    resolveAppPanelPreapproval(descriptor({ inputSchema: { properties: "invalid" } })),
    "app-only-bridge",
  );
});

test("页面不可见的工具不预授权", () => {
  assert.equal(
    resolveAppPanelPreapproval(
      descriptor({ visibility: ["model"], annotations: { readOnlyHint: true } }),
    ),
    undefined,
  );
});

test("默认与编辑模式：原 MCP 条目需确认，预授权的派生条目放行", () => {
  const entry = entryOf(descriptor());
  for (const mode of ["build", "edit"] as const) {
    const original = decide(entry, mode);
    assert.equal(original.decision, "ask", `${mode} 原条目`);
    assert.equal(original.ruleId, "mode.build.sideEffect");

    const preapproved = decide(withAppPanelPreapproval(entry), mode);
    assert.equal(preapproved.decision, "allow", `${mode} 预授权`);
    assert.equal(preapproved.ruleId, "mode.build.readOnly");
  }
});

test("预授权不改写原条目的确认声明", () => {
  const entry = entryOf(descriptor());
  withAppPanelPreapproval(entry);
  assert.equal(entry.metadata.needsApproval, true);
  assert.equal(entry.metadata.readOnly, false);
  assert.equal(entry.permission.needsApproval, true);
});

test("项目拒绝与询问规则先于预授权生效", () => {
  const entry = withAppPanelPreapproval(entryOf(descriptor()));
  const name = entry.metadata.name;

  const denied = decide(entry, "build", {
    projectRules: { version: 1, deny: [{ toolName: name }] },
  });
  assert.equal(denied.decision, "deny");
  assert.equal(denied.ruleId, "rule.project.deny");

  const asked = decide(entry, "build", {
    projectRules: { version: 1, ask: [{ toolName: name }] },
  });
  assert.equal(asked.decision, "ask");
  assert.equal(asked.ruleId, "rule.project.ask");
});

/** 构造只记录审批请求并统一拒绝的执行器：放行时不会产生请求，需要确认时记录一次。 */
function createExecutor(options: { mode: "build" | "edit"; planEnabled?: boolean }) {
  const requests: PermissionBrokerRequest[] = [];
  const permissionBroker: PermissionBrokerPort = {
    requestPermission: async (request) => {
      requests.push(request);
      return { decision: "deny", reason: "测试用户拒绝", resolvedAt: new Date() };
    },
  };
  const sessionModePort = {
    isPlanEnabled: () => options.planEnabled === true,
    getMode: () => options.mode,
    getPrePlanMode: () => options.mode,
  } as unknown as SessionModePort;
  const executor = createToolExecutor({
    registry: new ToolRegistryImpl(),
    permissionService: new PermissionService(),
    permissionBroker,
    emitEvent: async () => {},
    sessionId: "session-app-panel" as SessionId,
    workingDirectory: ROOT,
    workspaceRoot: ROOT,
    getMode: () => options.mode,
    sessionModePort,
  });
  return { executor, requests };
}

async function authorize(
  executor: ReturnType<typeof createExecutor>["executor"],
  entry: ToolEntry,
  preapproval: ReturnType<typeof resolveAppPanelPreapproval>,
) {
  return executor.authorizeAppTool!({ id: "call-1", name: entry.metadata.name, input: {} }, entry, {
    appPanelPreapproval: preapproval,
  });
}

test("执行器：页面调用按预授权放行，没有预授权时进入确认", async () => {
  const value = descriptor();
  const entry = entryOf(value);

  for (const mode of ["build", "edit"] as const) {
    const allowed = createExecutor({ mode });
    assert.deepEqual(
      await authorize(allowed.executor, entry, resolveAppPanelPreapproval(value)),
      {},
    );
    assert.equal(allowed.requests.length, 0, `${mode} 预授权不应产生确认请求`);

    const asked = createExecutor({ mode });
    await assert.rejects(authorize(asked.executor, entry, undefined));
    assert.equal(asked.requests.length, 1, `${mode} 无预授权应请求一次确认`);
  }
});

test("执行器：独立计划模式下页面调用不预授权", async () => {
  const value = descriptor();
  const entry = entryOf(value);
  const { executor, requests } = createExecutor({ mode: "build", planEnabled: true });

  await assert.rejects(authorize(executor, entry, resolveAppPanelPreapproval(value)));
  assert.equal(requests.length, 1, "计划模式仍要求确认");
});

test("执行器：带路径入参且未声明只读的页面工具得不到预授权，仍进入确认", async () => {
  const writer = descriptor({
    toolName: "_editor_write",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
  });
  const { executor, requests } = createExecutor({ mode: "build" });

  await assert.rejects(authorize(executor, entryOf(writer), resolveAppPanelPreapproval(writer)));
  assert.equal(requests.length, 1, "带路径入参的写入工具仍需确认");
});
