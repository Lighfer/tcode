import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyAgentProcessExitCause,
  parseAgentProcessExitDiagnostic,
  WINDOWS_NATIVE_OUT_OF_MEMORY_EXIT_CODE,
} from "./agent-crash-diagnostic/index.js";
import {
  classifyConversationShareError,
  CONVERSATION_SHARE_MANAGE_PAGE_SIZE,
  conversationShareManagedItemSchema,
  conversationShareManagedListSchema,
  conversationShareManagedUpdateRequestSchema,
  conversationShareTtlChoices,
  resolveConversationShareTtlOptions,
} from "./conversation-share.js";
import { EXTENSION_API_VERSION, extensionManifestSchema } from "./extension-host/manifest.js";
import {
  DISABLED_LOCALES,
  ENABLED_LOCALES,
  isEnabledLocale,
  resolveLocaleFromLanguageTag,
  sanitizeLocale,
  toPersistedSettingsLocaleFields,
  toZhOrEnLocale,
} from "./locale.js";
import { SUPPORTED_LOCALES } from "./protocol.js";
import {
  commandEnvelopeSchema,
  commandPayloadSchemas,
  conversationInputIntentSchema,
  displayConversationRowSchema,
  isWireConversationRow,
  queueItemSchema,
  userInputRowSchema,
} from "./tcode-protocol-v4/index.js";
import { appSettingsPatchSchema, appSettingsSchema } from "./validationAppSettings.js";

test("十语种代码保留但日文已屏蔽，其余九语种解析与降级字段往返保留", () => {
  assert.deepEqual(SUPPORTED_LOCALES, [
    "zh-CN",
    "en-US",
    "ja-JP",
    "ko-KR",
    "es-ES",
    "pt-BR",
    "ru-RU",
    "id-ID",
    "hi-IN",
    "tr-TR",
  ]);
  assert.deepEqual(DISABLED_LOCALES, ["ja-JP"]);
  assert.deepEqual(ENABLED_LOCALES, [
    "zh-CN",
    "en-US",
    "ko-KR",
    "es-ES",
    "pt-BR",
    "ru-RU",
    "id-ID",
    "hi-IN",
    "tr-TR",
  ]);
  assert.equal(isEnabledLocale("ja-JP"), false);
  assert.equal(isEnabledLocale("ru-RU"), true);
  assert.equal(sanitizeLocale("ja-JP"), "en-US");
  assert.equal(resolveLocaleFromLanguageTag("ja-JP"), "en-US");
  assert.equal(resolveLocaleFromLanguageTag("ko"), "ko-KR");
  assert.equal(resolveLocaleFromLanguageTag("ru_RU"), "ru-RU");
  assert.equal(resolveLocaleFromLanguageTag("es-MX"), "es-ES");
  assert.equal(resolveLocaleFromLanguageTag("pt-BR"), "pt-BR");
  assert.equal(resolveLocaleFromLanguageTag("pt-PT"), "en-US");
  assert.equal(resolveLocaleFromLanguageTag("in-ID"), "id-ID");
  assert.equal(resolveLocaleFromLanguageTag("hi-IN"), "hi-IN");
  assert.equal(resolveLocaleFromLanguageTag("tr-TR"), "tr-TR");
  assert.equal(resolveLocaleFromLanguageTag("fr-FR"), "en-US");
  assert.equal(toZhOrEnLocale("ja-JP"), "en-US");

  const ruPersisted = toPersistedSettingsLocaleFields({
    locale: "ru-RU",
    localePreference: "ru-RU",
  });
  assert.equal(ruPersisted.locale, "en-US");
  assert.equal(ruPersisted.localePreference, "en-US");
  assert.equal(ruPersisted.uiLocale, "ru-RU");
  assert.equal(ruPersisted.uiLocalePreference, "ru-RU");

  const ruParsed = appSettingsSchema.parse(ruPersisted);
  assert.equal(ruParsed.locale, "ru-RU");
  assert.equal(ruParsed.localePreference, "ru-RU");

  const jaPersisted = toPersistedSettingsLocaleFields({
    locale: "ja-JP",
    localePreference: "ja-JP",
  });
  assert.equal(jaPersisted.locale, "en-US");
  assert.equal(jaPersisted.localePreference, "en-US");
  assert.equal(jaPersisted.uiLocale, "en-US");
  assert.equal(jaPersisted.uiLocalePreference, "en-US");

  const legacyJaParsed = appSettingsSchema.parse({
    recentProjects: ["/tmp/demo"],
    locale: "en-US",
    localePreference: "en-US",
    uiLocale: "ja-JP",
    uiLocalePreference: "ja-JP",
  });
  assert.deepEqual(legacyJaParsed.recentProjects, ["/tmp/demo"]);
  assert.equal(legacyJaParsed.locale, "en-US");
  assert.equal(legacyJaParsed.localePreference, "en-US");

  const jaPatch = appSettingsPatchSchema.parse({
    locale: "ja-JP",
    localePreference: "ja-JP",
    fileTreeHtmlClickOpensBrowser: true,
    pluginAutoRecommendationEnabled: false,
  });
  assert.equal(jaPatch.locale, "en-US");
  assert.equal(jaPatch.localePreference, "en-US");
  assert.equal(jaPatch.fileTreeHtmlClickOpensBrowser, true);
  assert.equal(jaPatch.pluginAutoRecommendationEnabled, false);
  assert.equal(legacyJaParsed.memoryEnabled, true);
  assert.equal(legacyJaParsed.windowsExplorerContextMenuEnabled, false);
  assert.equal(legacyJaParsed.webFetchPrivateNetworkEnabled, false);
});

test("会话分享 TTL 选项与 Hub 0.3.2 管理列表契约不接受 null 可选字符串", () => {
  const ttl = resolveConversationShareTtlOptions({
    ttl_ms: 7 * 24 * 60 * 60 * 1000,
    min_ttl_ms: 60 * 60 * 1000,
    max_ttl_ms: 30 * 24 * 60 * 60 * 1000,
  });
  assert.ok(ttl);
  assert.equal(conversationShareTtlChoices(ttl).length, 4);
  assert.equal(resolveConversationShareTtlOptions({ ttl_ms: 60_000 }), undefined);
  assert.equal(CONVERSATION_SHARE_MANAGE_PAGE_SIZE, 20);
  assert.equal(classifyConversationShareError(410, 3218), "revoked");

  const baseItem = {
    share_id: "shr_1",
    share_code: "code_1",
    share_url: "http://192.168.9.164:51234/share/code_1",
    title: "示例分享",
    access_mode: "public_readonly",
    status: "active",
    created_at: 1000,
    expires_at: 2000,
  };
  assert.equal(conversationShareManagedItemSchema.parse(baseItem).source_session_id, undefined);
  assert.equal(
    conversationShareManagedItemSchema.safeParse({ ...baseItem, source_session_id: null }).success,
    false,
  );
  assert.equal(
    conversationShareManagedListSchema.safeParse({ items: [baseItem], next_cursor: null }).success,
    false,
  );
  assert.equal(
    conversationShareManagedUpdateRequestSchema.parse({ ttl_ms: 3_600_000 }).ttl_ms,
    3_600_000,
  );
});

test("Agent OOM 退出码诊断与未知行降级为 unreadable", () => {
  assert.equal(
    classifyAgentProcessExitCause(WINDOWS_NATIVE_OUT_OF_MEMORY_EXIT_CODE),
    "native_out_of_memory",
  );
  const diagnostic = parseAgentProcessExitDiagnostic({
    exitCode: WINDOWS_NATIVE_OUT_OF_MEMORY_EXIT_CODE,
    signal: null,
    workspacePath: "C:/repo",
  });
  assert.equal(diagnostic.errorName, "AgentOutOfMemory");
  assert.equal(diagnostic.errorCode, "ERR_OUT_OF_MEMORY");
  assert.equal(diagnostic.diagnosticClass, "oom");

  const row = displayConversationRowSchema.parse({
    rowId: 7,
    turnId: "turn-1",
    createdAt: 1700000000000,
    createdAtSeq: 1,
    kind: "futureRowKind",
  });
  assert.equal(row.kind, "unreadable");
  assert.equal(isWireConversationRow(row), false);
  if (row.kind === "unreadable") {
    assert.equal(row.sourceKind, "futureRowKind");
  }
});

test("扩展清单继续兼容 engines.zcode 字段", () => {
  assert.equal(EXTENSION_API_VERSION, "1.4.0");
  const parsed = extensionManifestSchema.parse({
    engines: { zcode: "^1.4.0" },
    main: "dist/index.js",
  });
  assert.equal(parsed.engines.zcode, "^1.4.0");
});

test("v4 命令、排队意图与用户行保留 conversationQuotes、editUserQuery.modelSelection 与 inputOrigin", () => {
  const quotes = [{ text: "selected snippet", comment: "请补充单测" }];
  const modelSelection = { providerId: "openai", modelId: "gpt-5" };
  const envelope = commandEnvelopeSchema.parse({
    workspace: { workspacePath: "C:/repo", workspaceKey: "C:/repo" },
    commandId: "cmd-1",
    clientId: "client-1",
    sessionId: "sess-1",
    type: "sendText",
    inputOrigin: "desktop",
    payload: {},
    issuedAt: 1700000000000,
  });
  assert.equal(envelope.inputOrigin, "desktop");

  const sendText = commandPayloadSchemas.sendText.parse({
    text: "hello",
    inputOrigin: "mobile",
    conversationQuotes: quotes,
  });
  assert.equal(sendText.inputOrigin, "mobile");
  assert.deepEqual(sendText.conversationQuotes, quotes);

  const editUserQuery = commandPayloadSchemas.editUserQuery.parse({
    target: { rowId: 1, entityId: "row-1" },
    newText: "edited",
    conversationQuotes: quotes,
    modelSelection,
  });
  assert.deepEqual(editUserQuery.conversationQuotes, quotes);
  assert.deepEqual(editUserQuery.modelSelection, modelSelection);

  const editQueueItem = commandPayloadSchemas.editQueueItem.parse({
    queueItemId: "q-1",
    newText: "queued edited",
    conversationQuotes: quotes,
    modelSelection,
  });
  assert.deepEqual(editQueueItem.conversationQuotes, quotes);

  const intentPayload = {
    inputOrigin: "desktop" as const,
    conversationQuotes: quotes,
    sourceCommandId: "cmd-1",
    queueItemId: "q-1",
    clientId: "client-1",
    kind: "sendText" as const,
    text: "hello",
    delivery: { requested: "auto" as const, admitted: "queue" as const },
    order: { admissionSeq: 1, queuePosition: 0 },
    steer: { state: "notRequested" as const },
    dispatch: { state: "queued" as const },
    admittedAt: 1700000000000,
  };
  assert.deepEqual(conversationInputIntentSchema.parse(intentPayload).conversationQuotes, quotes);
  assert.deepEqual(queueItemSchema.parse(intentPayload).conversationQuotes, quotes);

  const userRow = userInputRowSchema.parse({
    rowId: 2,
    turnId: "turn-1",
    createdAt: 1700000000000,
    createdAtSeq: 1,
    kind: "userInput",
    inputOrigin: "desktop",
    conversationQuotes: quotes,
    modelSelection,
    text: "hello",
    origin: "realUser",
    attachments: [
      {
        ref: "att-1",
        fileName: "snippet.txt",
        mime: "text/plain",
        bytes: 12,
        sourceKind: "clipboard-text",
      },
    ],
  });
  assert.equal(userRow.inputOrigin, "desktop");
  assert.deepEqual(userRow.conversationQuotes, quotes);
  assert.equal(userRow.attachments?.[0]?.sourceKind, "clipboard-text");
});
