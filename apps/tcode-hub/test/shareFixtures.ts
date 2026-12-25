import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fetchApiClient, importRepoModule } from "./repoModules.js";

export type AccessMode = "private" | "public_readonly" | "public_importable";

export interface Descriptor {
  artifact_id: string;
  logical_artifact_key: string;
  producer_product_turn_id: string;
  artifact_version: number;
  state: "current";
  ref: string;
  artifact_type: string;
  display_name: string;
  extension: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
}

export interface ShareRecord {
  share_code: string;
  share_url: string;
  access_mode: AccessMode;
  expires_at: number;
}

export interface Preparation {
  preparation_id: string;
  status: "preparing" | "confirmed";
  access_mode: AccessMode;
  expires_at: number;
  share?: ShareRecord;
}

interface PreviewArtifact extends Descriptor {
  url: string;
  url_expires_at: number;
}

interface ContinuationArtifact extends Descriptor {
  download_url: string;
  download_url_expires_at: number;
}

export interface ShareHttpClient {
  getCapabilities(): Promise<{
    access_modes: AccessMode[];
    allowed_artifacts: Array<{ type: string }>;
    ttl_ms: number;
  }>;
  createPreparation(input: {
    client_request_id: string;
    title: string;
    schema_version: 1;
    access_mode: AccessMode;
    payload_sha256: string;
    artifact_count: number;
  }): Promise<Preparation>;
  uploadArtifact(
    preparationId: string,
    descriptor: Descriptor,
    file: Blob,
  ): Promise<{ artifact_id: string }>;
  confirm(preparationId: string, request: ConfirmRequest): Promise<ShareRecord>;
  getPreview(code: string): Promise<{
    share: { title: string; access_mode: AccessMode };
    rows: unknown[];
    artifacts: PreviewArtifact[];
    unsupportedRowCount: number;
  }>;
  getContinuation(
    code: string,
    input: { schema_version: 1; client_request_id: string },
  ): Promise<{
    import_grant_id: string;
    import_grant_expires_at: number;
    share: { share_id: string };
    rows: unknown[];
    artifacts: ContinuationArtifact[];
  }>;
}

export interface ConfirmRequest {
  selected_product_turn_ids: string[];
  projection: { rows: unknown[] };
  integrity: { projection_sha256: string; artifact_set_sha256: string };
  disclosure_confirmation: {
    version: 1;
    accepted_at: number;
    acknowledged_no_secret_detection: true;
  };
}

interface ClientModule {
  ConversationShareHttpClient: new (options: {
    apiClient: typeof fetchApiClient;
    baseUrl: string;
    tokenProvider: () => Promise<string | null>;
  }) => ShareHttpClient;
}

/** 断言客户端抛出的分享错误分类与业务码，验证 Hub 的错误信封能被真实客户端正确归类。 */
export async function expectShareError(
  promise: Promise<unknown>,
  expected: { kind: string; code?: number; status?: number },
): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    const actual = error as { kind?: string; code?: number; status?: number };
    assert.equal(actual.kind, expected.kind);
    if (expected.code !== undefined) assert.equal(actual.code, expected.code);
    if (expected.status !== undefined) assert.equal(actual.status, expected.status);
    return true;
  });
}

interface IntegrityModule {
  buildConversationShareConfirmRequest(input: {
    selected_product_turn_ids: string[];
    projection: { rows: unknown[] };
    artifacts: Descriptor[];
    disclosure_confirmation: ConfirmRequest["disclosure_confirmation"];
  }): ConfirmRequest;
  sha256ConversationShareJson(value: unknown): string;
}

export interface SharedModule {
  localizeConversationShareUrl(shareUrl: string, locale: "zh-CN" | "en-US"): string;
}

export interface ShareModules {
  client: ClientModule;
  integrity: IntegrityModule;
  shared: SharedModule;
}

export async function loadShareModules(): Promise<ShareModules> {
  const [client, integrity, shared] = await Promise.all([
    importRepoModule<ClientModule>(
      "packages/services/src/conversation-share/conversationShareHttpClient.ts",
    ),
    importRepoModule<IntegrityModule>(
      "packages/services/src/conversation-share/conversationShareIntegrity.ts",
    ),
    importRepoModule<SharedModule>("packages/shared/src/conversation-share.ts"),
  ]);
  return { client, integrity, shared };
}

export function sha256Hex(value: Uint8Array | string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** 由标签得到稳定的 64 位十六进制设备令牌，模拟不同设备。 */
export function deviceToken(label: string): string {
  return sha256Hex(`device:${label}`);
}

export function createShareClient(
  modules: ShareModules,
  origin: string,
  token: string | null,
): ShareHttpClient {
  return new modules.client.ConversationShareHttpClient({
    apiClient: fetchApiClient,
    baseUrl: `${origin}/api/v1`,
    tokenProvider: async () => token,
  });
}

export const SAMPLE_ROWS = [
  {
    rowId: 1,
    turnId: "turn-1",
    productTurnId: "pt-1",
    createdAt: 1,
    createdAtSeq: 1,
    kind: "userInput",
    origin: "realUser",
    text: "你好，Hub",
  },
  {
    rowId: 2,
    turnId: "turn-1",
    productTurnId: "pt-1",
    createdAt: 2,
    createdAtSeq: 2,
    kind: "assistantText",
    state: "complete",
    text: "分享内容",
  },
];

export interface SampleArtifact {
  descriptor: Descriptor;
  bytes: Buffer;
}

export function markdownArtifact(name: string, content: string): SampleArtifact {
  const bytes = Buffer.from(content, "utf8");
  return {
    bytes,
    descriptor: {
      artifact_id: `art-${name}`,
      logical_artifact_key: name,
      producer_product_turn_id: "pt-1",
      artifact_version: 1,
      state: "current",
      ref: `tcode-artifact://share/art-${name}`,
      artifact_type: "md",
      display_name: `${name}.md`,
      extension: "md",
      mime_type: "text/markdown",
      size_bytes: bytes.length,
      sha256: sha256Hex(bytes),
    },
  };
}

export function disclosure(): ConfirmRequest["disclosure_confirmation"] {
  return { version: 1, accepted_at: Date.now(), acknowledged_no_secret_detection: true };
}

export interface PreparedShare {
  confirmRequest: ConfirmRequest;
  artifacts: SampleArtifact[];
  preparation: {
    client_request_id: string;
    title: string;
    schema_version: 1;
    access_mode: AccessMode;
    payload_sha256: string;
    artifact_count: number;
  };
}

/** 复用客户端的真实摘要计算，构造一份自洽的发布请求。 */
export function prepareShare(
  modules: ShareModules,
  options: {
    accessMode: AccessMode;
    artifacts?: SampleArtifact[];
    clientRequestId?: string;
    title?: string;
  },
): PreparedShare {
  const artifacts = options.artifacts ?? [];
  const confirmRequest = modules.integrity.buildConversationShareConfirmRequest({
    selected_product_turn_ids: ["pt-1"],
    projection: { rows: SAMPLE_ROWS },
    artifacts: artifacts.map((artifact) => artifact.descriptor),
    disclosure_confirmation: disclosure(),
  });
  return {
    confirmRequest,
    artifacts,
    preparation: {
      client_request_id: options.clientRequestId ?? `req-${Math.random().toString(36).slice(2)}`,
      title: options.title ?? "Hub 分享测试",
      schema_version: 1,
      access_mode: options.accessMode,
      payload_sha256: modules.integrity.sha256ConversationShareJson(confirmRequest),
      artifact_count: artifacts.length,
    },
  };
}

/** 走完整发布链路：准备 → 上传全部附件 → 确认。 */
export async function publishPrepared(
  client: ShareHttpClient,
  prepared: PreparedShare,
): Promise<ShareRecord> {
  const preparation = await client.createPreparation(prepared.preparation);
  for (const artifact of prepared.artifacts) {
    await client.uploadArtifact(
      preparation.preparation_id,
      artifact.descriptor,
      new Blob([new Uint8Array(artifact.bytes)], { type: artifact.descriptor.mime_type }),
    );
  }
  return client.confirm(preparation.preparation_id, prepared.confirmRequest);
}

export interface RawResult {
  status: number;
  headers: Headers;
  body: { code: number; success: boolean; msg: string; logid?: string; data?: unknown };
}

/** 绕过客户端直接调用分享接口，用于构造客户端不会发出的非法请求。 */
export async function rawShareRequest(
  origin: string,
  path: string,
  options: {
    method?: string;
    token?: string | null;
    json?: unknown;
    form?: FormData;
    rawBody?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<RawResult> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.json !== undefined || options.rawBody !== undefined)
    headers["content-type"] = "application/json";
  const response = await fetch(`${origin}/api/v1${path}`, {
    method:
      options.method ??
      (options.json === undefined && !options.form && !options.rawBody ? "GET" : "POST"),
    headers,
    body:
      options.form ??
      options.rawBody ??
      (options.json === undefined ? undefined : JSON.stringify(options.json)),
  });
  return {
    status: response.status,
    headers: response.headers,
    body: (await response.json()) as RawResult["body"],
  };
}

export function artifactForm(
  descriptor: unknown,
  bytes: Uint8Array,
  mimeType = "text/markdown",
): FormData {
  const form = new FormData();
  form.set("descriptor", JSON.stringify(descriptor));
  form.set("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), "artifact.bin");
  return form;
}
