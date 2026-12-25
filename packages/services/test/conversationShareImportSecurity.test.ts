import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { ConversationShareHttpClient } from "../src/conversation-share/conversationShareHttpClient.js";
import {
  ConversationShareServiceError,
  type PublishTextConversationInput,
} from "../src/conversation-share/conversationShare.js";
import {
  ConversationShareService,
  importedArtifactContentMatches,
  markImportedArtifactFromInternet,
  resolveImportableArtifactFormat,
} from "../src/conversation-share/conversationShareService.js";
import type { ServiceLogger } from "../src/logger/serviceLogger.js";

type ServiceOptions = ConstructorParameters<typeof ConversationShareService>[0];

function createLogger(): { logger: ServiceLogger; warns: Array<Record<string, unknown>> } {
  const warns: Array<Record<string, unknown>> = [];
  return {
    warns,
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: (_context, message, payload) => {
        warns.push(payload ? { message, ...payload } : { message });
      },
      error: () => undefined,
    } as ServiceLogger,
  };
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

interface MockArtifact {
  artifact_id: string;
  display_name: string;
  artifact_type: string;
  extension: string;
  mime_type: string;
  bytes: Uint8Array;
  download_url?: string;
  size_bytes?: number;
  sha256?: string;
}

function continuationArtifact(artifact: MockArtifact) {
  return {
    artifact_id: artifact.artifact_id,
    logical_artifact_key: artifact.artifact_id,
    producer_product_turn_id: "pt-1",
    artifact_version: 1,
    state: "current",
    ref: `tcode-artifact://share/${artifact.artifact_id}`,
    artifact_type: artifact.artifact_type,
    display_name: artifact.display_name,
    extension: artifact.extension,
    mime_type: artifact.mime_type,
    size_bytes: artifact.size_bytes ?? artifact.bytes.byteLength,
    sha256: artifact.sha256 ?? sha256Hex(artifact.bytes),
    download_url: artifact.download_url ?? `http://hub.test/download/${artifact.artifact_id}`,
    download_url_expires_at: Date.now() + 60 * 60 * 1000,
  };
}

function createContinuation(
  shareId: string,
  artifacts: MockArtifact[],
  rows: Array<Record<string, unknown>> = [],
) {
  return {
    schema_version: 1,
    import_grant_id: "grant-1",
    import_grant_expires_at: Date.now() + 60 * 60 * 1000,
    share: { share_id: shareId, title: `分享 ${shareId}` },
    rows,
    rawRows: rows,
    artifacts: artifacts.map(continuationArtifact),
    integrity: { projection_sha256: "p".repeat(64), artifact_set_sha256: "a".repeat(64) },
  };
}

async function createHarness(
  t: TestContext,
  options: {
    shareId?: string;
    artifacts?: MockArtifact[];
    rows?: Array<Record<string, unknown>>;
    platform?: NodeJS.Platform;
    markImportedArtifact?: (path: string, platform: NodeJS.Platform) => Promise<void>;
    logger?: ServiceLogger;
    download?: ServiceOptions["download"];
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "tcode-share-import-security-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspace = join(root, "workspace");
  await mkdir(workspace, { recursive: true });
  const artifacts = options.artifacts ?? [];
  const rows = options.rows ?? [];
  const byUrl = new Map(
    artifacts.map((artifact) => [
      artifact.download_url ?? `http://hub.test/download/${artifact.artifact_id}`,
      artifact,
    ]),
  );
  const client = {
    async getContinuation() {
      return createContinuation(options.shareId ?? "share-secure", artifacts, rows);
    },
  } as unknown as ConversationShareHttpClient;
  const createdSessions: Array<Record<string, unknown>> = [];
  const tcodeSessionService = {
    async createSession(input: Record<string, unknown>) {
      createdSessions.push(input);
      return { session: { sessionId: input.sessionId as string } };
    },
    async listSessions() {
      return [];
    },
  } as unknown as NonNullable<ServiceOptions["tcodeSessionService"]>;
  const download: ServiceOptions["download"] =
    options.download ??
    (async (url) => {
      const artifact = byUrl.get(url);
      if (!artifact) return new Response("not found", { status: 404 });
      return new Response(artifact.bytes, {
        status: 200,
        headers: { "content-type": artifact.mime_type },
      });
    });
  const service = new ConversationShareService({
    tcodeAgentService: {} as ServiceOptions["tcodeAgentService"],
    client,
    artifactSource: {} as ServiceOptions["artifactSource"],
    tcodeSessionService,
    conversationWorkspaceRoot: join(root, "conversations"),
    shareWebUrl: "http://hub.test/cn/share",
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.markImportedArtifact ? { markImportedArtifact: options.markImportedArtifact } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
    download,
  });
  return { root, workspace, service, createdSessions };
}

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
const ZIP_BYTES = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_BYTES = new TextEncoder().encode("GIF89a\x01\x00\x01\x00");
const WEBP_BYTES = new TextEncoder().encode("RIFF\x10\x00\x00\x00WEBPVP8 ");

test("导入白名单要求类型、扩展名与 MIME 同时命中，拒绝可执行/脚本/SVG/未知类型", () => {
  const valid = [
    ["pdf", "pdf", "application/pdf", "pdf"],
    [
      "pptx",
      "PPTX",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "pptx",
    ],
    [
      "docx",
      "docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "docx",
    ],
    ["xlsx", "XLSX", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"],
    ["image", ".PNG", "image/png", "png"],
    ["image", "jpeg", "image/jpeg", "jpeg"],
    ["html", "htm", "text/html; charset=utf-8", "htm"],
    ["md", "md", "text/markdown", "md"],
    ["text", "txt", "text/plain", "txt"],
  ] as const;
  for (const [artifactType, extension, mimeType, expectedExtension] of valid) {
    assert.equal(
      resolveImportableArtifactFormat({
        artifact_type: artifactType,
        extension,
        mime_type: mimeType,
      })?.extension,
      expectedExtension,
      `${artifactType}/${extension}/${mimeType}`,
    );
  }

  const rejected = [
    { artifact_type: "text", extension: "terminal", mime_type: "text/plain" },
    { artifact_type: "text", extension: "txt", mime_type: "text/markdown" },
    { artifact_type: "image", extension: "png", mime_type: "image/jpeg" },
    { artifact_type: "image", extension: "jpg", mime_type: "image/png" },
    { artifact_type: "image", extension: "svg", mime_type: "image/svg+xml" },
    { artifact_type: "exe", extension: "exe", mime_type: "application/octet-stream" },
    { artifact_type: "script", extension: "ps1", mime_type: "text/plain" },
    { artifact_type: "md", extension: "js", mime_type: "text/javascript" },
    { artifact_type: "text", extension: "sh", mime_type: "text/plain" },
  ];
  for (const artifact of rejected) {
    assert.equal(resolveImportableArtifactFormat(artifact), undefined, JSON.stringify(artifact));
  }
});

test("导入内容签名：PDF/Office/图片/UTF-8 文本按声明类型复核", () => {
  assert.equal(importedArtifactContentMatches("pdf", "pdf", PDF_BYTES), true);
  assert.equal(
    importedArtifactContentMatches("pdf", "pdf", new TextEncoder().encode("not pdf")),
    false,
  );
  for (const type of ["pptx", "docx", "xlsx"]) {
    assert.equal(importedArtifactContentMatches(type, type, ZIP_BYTES), true);
    assert.equal(importedArtifactContentMatches(type, type, PDF_BYTES), false);
  }
  assert.equal(importedArtifactContentMatches("image", "png", PNG_BYTES), true);
  assert.equal(importedArtifactContentMatches("image", "jpg", JPEG_BYTES), true);
  assert.equal(importedArtifactContentMatches("image", "jpeg", JPEG_BYTES), true);
  assert.equal(importedArtifactContentMatches("image", "gif", GIF_BYTES), true);
  assert.equal(importedArtifactContentMatches("image", "webp", WEBP_BYTES), true);
  assert.equal(importedArtifactContentMatches("image", "png", JPEG_BYTES), false);
  assert.equal(
    importedArtifactContentMatches("image", "webp", new TextEncoder().encode("RIFFxxxxWAVE")),
    false,
  );

  for (const type of ["html", "md", "text"]) {
    assert.equal(
      importedArtifactContentMatches(
        type,
        type === "text" ? "txt" : type,
        new TextEncoder().encode("你好，世界\n"),
      ),
      true,
    );
    assert.equal(
      importedArtifactContentMatches(
        type,
        type === "text" ? "txt" : type,
        Uint8Array.from([0xff, 0xfe, 0xfd]),
      ),
      false,
    );
  }
});

test("下载来源标记：Windows 写 Zone.Identifier，macOS 写 quarantine，Linux 不写", async () => {
  const zoneWrites: Array<{ path: string; content: string }> = [];
  await markImportedArtifactFromInternet("C:/tmp/doc.txt", {
    platform: "win32",
    writeZoneIdentifier: async (path, content) => {
      zoneWrites.push({ path, content });
    },
  });
  assert.deepEqual(zoneWrites, [
    { path: "C:/tmp/doc.txt", content: "[ZoneTransfer]\r\nZoneId=3\r\n" },
  ]);

  const quarantineWrites: Array<{ path: string; value: string }> = [];
  await markImportedArtifactFromInternet("/tmp/doc.txt", {
    platform: "darwin",
    now: () => 1_700_000_000_000,
    writeQuarantine: async (path, value) => {
      quarantineWrites.push({ path, value });
    },
  });
  assert.equal(quarantineWrites.length, 1);
  assert.equal(quarantineWrites[0]!.path, "/tmp/doc.txt");
  assert.match(
    quarantineWrites[0]!.value,
    /^0081;(?:[0-9a-f]+);TCode;[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/u,
  );
  assert.equal(
    quarantineWrites[0]!.value.split(";")[1],
    Math.floor(1_700_000_000_000 / 1000).toString(16),
  );

  let linuxCalled = false;
  await markImportedArtifactFromInternet("/tmp/doc.txt", {
    platform: "linux",
    writeZoneIdentifier: async () => {
      linuxCalled = true;
    },
    writeQuarantine: async () => {
      linuxCalled = true;
    },
  });
  assert.equal(linuxCalled, false);

  if (process.platform === "win32") {
    const dir = await mkdtemp(join(tmpdir(), "tcode-share-motw-"));
    try {
      const filePath = join(dir, "doc.txt");
      await import("node:fs/promises").then((fs) => fs.writeFile(filePath, "hello", "utf8"));
      await markImportedArtifactFromInternet(filePath, { platform: "win32" });
      assert.equal(
        await readFile(`${filePath}:Zone.Identifier`, "utf8"),
        "[ZoneTransfer]\r\nZoneId=3\r\n",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test("导入保存：清洗路径与设备保留名、重名消歧、写来源标记，拒绝未知类型并清理半成品", async (t) => {
  const marked: Array<{ path: string; platform: NodeJS.Platform }> = [];
  const artifacts: MockArtifact[] = [
    {
      artifact_id: "art-txt",
      display_name: "../../proof.terminal",
      artifact_type: "text",
      extension: "txt",
      mime_type: "text/plain",
      bytes: new TextEncoder().encode("正文"),
    },
    {
      artifact_id: "art-reserved",
      display_name: "CON.txt",
      artifact_type: "text",
      extension: "txt",
      mime_type: "text/plain",
      bytes: new TextEncoder().encode("保留名"),
    },
    {
      artifact_id: "art-dup-a",
      display_name: "doc.md",
      artifact_type: "md",
      extension: "md",
      mime_type: "text/markdown",
      bytes: new TextEncoder().encode("# A"),
    },
    {
      artifact_id: "art-dup-b",
      display_name: "doc.md",
      artifact_type: "md",
      extension: "md",
      mime_type: "text/markdown",
      bytes: new TextEncoder().encode("# B"),
    },
    {
      artifact_id: "art-pdf",
      display_name: "报告.PDF",
      artifact_type: "pdf",
      extension: "pdf",
      mime_type: "application/pdf",
      bytes: PDF_BYTES,
    },
    {
      artifact_id: "art-png",
      display_name: "~/pictures/shot.png",
      artifact_type: "image",
      extension: "png",
      mime_type: "image/png",
      bytes: PNG_BYTES,
    },
  ];
  const { logger } = createLogger();
  const { workspace, service } = await createHarness(t, {
    shareId: "../../escape",
    artifacts,
    platform: "win32",
    markImportedArtifact: async (path, platform) => {
      marked.push({ path, platform });
    },
    logger,
  });

  const result = await service.importShare(
    { shareCode: "code-1", clientRequestId: "req-1", targetWorkspacePath: workspace },
    "op-1",
  );
  assert.equal(result.reused, false);
  const shareRoot = join(workspace, ".tcode-share");
  assert.deepEqual(await readdir(shareRoot).then((names) => names.sort()), [
    ".gitignore",
    "escape",
  ]);
  const artifactsDir = join(shareRoot, "escape", "shared-artifacts");
  const names = (await readdir(artifactsDir)).sort();
  assert.ok(names.includes("proof.terminal.txt"));
  assert.ok(names.includes("_CON.txt"));
  assert.ok(names.includes("doc.md"));
  assert.ok(names.some((name) => name.startsWith("doc-")) && names.includes("doc.md"));
  assert.ok(names.includes("报告.pdf"));
  assert.ok(names.includes("shot.png"));
  assert.equal(await readFile(join(artifactsDir, "proof.terminal.txt"), "utf8"), "正文");
  assert.equal(marked.length, artifacts.length);
  assert.ok(marked.every((item) => item.platform === "win32"));
  assert.ok(
    marked.every((item) =>
      item.path.startsWith(join(shareRoot, "escape", ".share-import-staging")),
    ),
  );
  assert.equal(existsSync(join(shareRoot, "escape", ".share-import-staging")), false);
  assert.equal(existsSync(join(shareRoot, "escape", ".tcode-share-import.json")), false);
  assert.equal(existsSync(join(shareRoot, "escape", "shared-conversation.json")), true);

  // 标记失败只记 warn，不阻断导入。
  const failureLogger = createLogger();
  const failureHarness = await createHarness(t, {
    shareId: "share-mark-fail",
    artifacts: [artifacts[0]!],
    markImportedArtifact: async () => {
      throw Object.assign(new Error("marker unavailable"), { code: "EPERM" });
    },
    logger: failureLogger.logger,
  });
  const markedResult = await failureHarness.service.importShare(
    {
      shareCode: "code-mark",
      clientRequestId: "req-mark",
      targetWorkspacePath: failureHarness.workspace,
    },
    "op-mark",
  );
  assert.equal(markedResult.reused, false);
  assert.ok(
    failureLogger.warns.some(
      (warning) =>
        warning.message === "conversation share artifact download mark failed" &&
        warning.errno === "EPERM",
    ),
  );
});

test("项目范围导入：附件相对路径包含项目后缀，落盘文件与记录及上下文引用一致", async (t) => {
  const artifact: MockArtifact = {
    artifact_id: "art-project-md",
    display_name: "notes.md",
    artifact_type: "md",
    extension: "md",
    mime_type: "text/markdown",
    bytes: new TextEncoder().encode("# 项目分享\n"),
  };
  const rows = [
    {
      rowId: 1,
      turnId: "turn-1",
      productTurnId: "pt-1",
      createdAt: 1,
      createdAtSeq: 1,
      kind: "userInput",
      origin: "realUser",
      text: "请查看附件",
      attachments: [{ ref: `tcode-artifact://share/${artifact.artifact_id}` }],
    },
  ];
  const { workspace, service, createdSessions } = await createHarness(t, {
    shareId: "share-project-import",
    artifacts: [artifact],
    rows,
  });
  const projectId = "project-1";
  const projectSuffix = `-project-${createHash("sha256").update(projectId).digest("hex")}`;
  const expectedRelativePath = `.tcode-share/share-project-import${projectSuffix}/shared-artifacts/notes.md`;

  const result = await service.importShare(
    {
      shareCode: "code-project",
      clientRequestId: "req-project",
      targetWorkspacePath: workspace,
      targetProjectId: projectId,
    },
    "op-project",
  );
  assert.equal(result.reused, false);
  assert.equal(result.projectId, projectId);

  const absolutePath = join(workspace, expectedRelativePath);
  assert.equal(existsSync(absolutePath), true);
  assert.equal(await readFile(absolutePath, "utf8"), "# 项目分享\n");

  const imported = JSON.parse(
    await readFile(
      join(workspace, `.tcode-share/share-project-import${projectSuffix}/shared-conversation.json`),
      "utf8",
    ),
  ) as { artifacts: Array<{ workspaceRelativePath?: string }> };
  assert.equal(imported.artifacts[0]?.workspaceRelativePath, expectedRelativePath);

  const sessionInput = createdSessions[0] as
    | {
        importedHistory?: {
          markdown?: string;
          provenance?: {
            installedArtifacts?: Array<{ workspaceRelativePath?: string }>;
          };
        };
      }
    | undefined;
  const installedArtifacts = sessionInput?.importedHistory?.provenance?.installedArtifacts ?? [];
  assert.equal(installedArtifacts[0]?.workspaceRelativePath, expectedRelativePath);
  assert.equal(existsSync(join(workspace, installedArtifacts[0]!.workspaceRelativePath!)), true);
  assert.ok(
    sessionInput?.importedHistory?.markdown?.includes(`- Path: ${expectedRelativePath}`) ?? false,
  );
  assert.equal(existsSync(join(workspace, ".tcode-share", "escape", "shared-artifacts")), false);
});

test("分享导入拒绝预存在的 .tcode-share 目录链接", async (t) => {
  const { workspace, service } = await createHarness(t, {
    shareId: "share-link",
    artifacts: [
      {
        artifact_id: "art-link",
        display_name: "note.txt",
        artifact_type: "text",
        extension: "txt",
        mime_type: "text/plain",
        bytes: new TextEncoder().encode("链接目标"),
      },
    ],
  });
  const outside = join(workspace, "outside-target");
  await mkdir(outside, { recursive: true });
  await symlink(
    outside,
    join(workspace, ".tcode-share"),
    process.platform === "win32" ? "junction" : "dir",
  );

  await assert.rejects(
    service.importShare(
      { shareCode: "code-link", clientRequestId: "req-link", targetWorkspacePath: workspace },
      "op-link",
    ),
    (error: unknown) => {
      assert.ok(error instanceof ConversationShareServiceError);
      assert.equal(error.message, "Conversation share directory is not a regular directory");
      return true;
    },
  );
  assert.equal(existsSync(join(outside, "share-link")), false);
  assert.equal(existsSync(join(outside, ".gitignore")), false);
});

test("导入失败：拒绝不可执行/未知类型与内容不匹配，且清理整个半成品目录", async (t) => {
  const { workspace, service } = await createHarness(t, {
    shareId: "share-bad-type",
    artifacts: [
      {
        artifact_id: "art-bad",
        display_name: "tool.terminal",
        artifact_type: "text",
        extension: "terminal",
        mime_type: "text/plain",
        bytes: new TextEncoder().encode("rm -rf /"),
      },
    ],
  });
  await assert.rejects(
    service.importShare(
      { shareCode: "code-bad-type", clientRequestId: "req-1", targetWorkspacePath: workspace },
      "op-bad-type",
    ),
    (error: unknown) => {
      assert.ok(error instanceof ConversationShareServiceError);
      assert.equal(error.issues?.[0]?.code, "artifact_type_rejected");
      return true;
    },
  );
  assert.equal(existsSync(join(workspace, ".tcode-share", "share-bad-type")), false);

  const mismatch = await createHarness(t, {
    shareId: "share-bad-content",
    artifacts: [
      {
        artifact_id: "art-valid",
        display_name: "first.txt",
        artifact_type: "text",
        extension: "txt",
        mime_type: "text/plain",
        bytes: new TextEncoder().encode("first"),
      },
      {
        artifact_id: "art-mismatch",
        display_name: "fake.pdf",
        artifact_type: "pdf",
        extension: "pdf",
        mime_type: "application/pdf",
        bytes: new TextEncoder().encode("not a pdf"),
      },
    ],
  });
  await assert.rejects(
    mismatch.service.importShare(
      {
        shareCode: "code-bad-content",
        clientRequestId: "req-1",
        targetWorkspacePath: mismatch.workspace,
      },
      "op-bad-content",
    ),
    (error: unknown) => {
      assert.ok(error instanceof ConversationShareServiceError);
      assert.equal(error.issues?.[0]?.code, "artifact_format_mismatch");
      return true;
    },
  );
  assert.equal(existsSync(join(mismatch.workspace, ".tcode-share", "share-bad-content")), false);
});

test("进度订阅：无订阅和提前退订不残留 Emitter，操作结算回收 Map 项", async (t) => {
  const artifacts: MockArtifact[] = [
    {
      artifact_id: "art-progress",
      display_name: "progress.txt",
      artifact_type: "text",
      extension: "txt",
      mime_type: "text/plain",
      bytes: new TextEncoder().encode("进度"),
    },
  ];
  const { root, workspace, service } = await createHarness(t, {
    shareId: "share-progress",
    artifacts,
    logger: createLogger().logger,
  });
  const internals = service as unknown as {
    progressEmitters: Map<string, unknown>;
    importProgressEmitters: Map<string, unknown>;
  };
  const emitterCounts = () => ({
    publish: internals.progressEmitters.size,
    import: internals.importProgressEmitters.size,
  });

  service.onDynamicPublishProgress("op-publish-unused");
  service.onDynamicImportProgress("op-import-unused");
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });

  let earlyPublishEvents = 0;
  const earlyPublishSubscription = service.onDynamicPublishProgress("op-publish-early")(() => {
    earlyPublishEvents += 1;
  });
  assert.deepEqual(emitterCounts(), { publish: 1, import: 0 });
  earlyPublishSubscription.dispose();
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });

  const invalidPublish: PublishTextConversationInput = {
    workspacePath: workspace,
    sessionId: "session-progress",
    title: "",
    accessMode: "private",
    selection: { kind: "all" },
    clientRequestId: "request-publish-early",
    disclosureAcceptedAt: 1,
    locale: "zh-CN",
  };
  await assert.rejects(service.publish(invalidPublish, "op-publish-early"), (error: unknown) => {
    assert.ok(error instanceof ConversationShareServiceError);
    assert.equal(error.message, "Share title and request identity are required");
    return true;
  });
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });
  assert.equal(earlyPublishEvents, 0);

  const publishPhases: string[] = [];
  const publishSubscription = service.onDynamicPublishProgress("op-publish-active")((progress) => {
    publishPhases.push(progress.phase);
  });
  await assert.rejects(
    service.publish(
      { ...invalidPublish, clientRequestId: "request-publish-active" },
      "op-publish-active",
    ),
    (error: unknown) => {
      assert.ok(error instanceof ConversationShareServiceError);
      assert.equal(error.message, "Share title and request identity are required");
      return true;
    },
  );
  assert.deepEqual(publishPhases, ["collecting"]);
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });
  publishSubscription.dispose();
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });

  const settledSubscription = service.onDynamicPublishProgress("op-publish-reused")(
    () => undefined,
  );
  await assert.rejects(
    service.publish(
      { ...invalidPublish, clientRequestId: "request-publish-reused-1" },
      "op-publish-reused",
    ),
    ConversationShareServiceError,
  );
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });
  const replacementSubscription = service.onDynamicPublishProgress("op-publish-reused")(
    () => undefined,
  );
  settledSubscription.dispose();
  assert.deepEqual(emitterCounts(), { publish: 1, import: 0 });
  replacementSubscription.dispose();
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });

  const importPhases: string[] = [];
  const importSubscription = service.onDynamicImportProgress("op-import-active")((progress) => {
    importPhases.push(progress.phase);
  });
  assert.deepEqual(emitterCounts(), { publish: 0, import: 1 });
  const imported = await service.importShare(
    {
      shareCode: "code-progress",
      clientRequestId: "request-import-active",
      targetWorkspacePath: workspace,
    },
    "op-import-active",
  );
  assert.equal(imported.reused, false);
  assert.deepEqual(importPhases, [
    "downloading",
    "downloading",
    "installing",
    "committing",
    "complete",
  ]);
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });
  importSubscription.dispose();
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });

  const quietWorkspace = join(root, "quiet-workspace");
  await mkdir(quietWorkspace);
  const quietImport = await service.importShare(
    {
      shareCode: "code-progress-quiet",
      clientRequestId: "request-import-quiet",
      targetWorkspacePath: quietWorkspace,
    },
    "op-import-quiet",
  );
  assert.equal(quietImport.reused, false);
  assert.deepEqual(emitterCounts(), { publish: 0, import: 0 });
});

test("导入重试遇到无 marker 或损坏 marker 的占用目录时保留原目录并改用独立目录", async (t) => {
  const artifacts: MockArtifact[] = [
    {
      artifact_id: "art-retry",
      display_name: "retry.txt",
      artifact_type: "text",
      extension: "txt",
      mime_type: "text/plain",
      bytes: new TextEncoder().encode("重试内容"),
    },
  ];
  for (const markerContent of [undefined, '{"shareCode":'] as const) {
    const { workspace, service, createdSessions } = await createHarness(t, {
      shareId: "share-retry",
      artifacts,
    });
    const shareRoot = join(workspace, ".tcode-share");
    const occupiedRoot = join(shareRoot, "share-retry");
    await mkdir(occupiedRoot, { recursive: true });
    const userFilePath = join(occupiedRoot, "user-notes.txt");
    await writeFile(userFilePath, "用户文件", "utf8");
    if (markerContent !== undefined) {
      await writeFile(join(occupiedRoot, ".tcode-share-import.json"), markerContent, "utf8");
    }

    const result = await service.importShare(
      {
        shareCode: "code-retry",
        clientRequestId: "request-retry",
        targetWorkspacePath: workspace,
      },
      "op-retry",
    );

    assert.equal(result.reused, false);
    const importedDirectory = (await readdir(shareRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name !== "share-retry")
      .map((entry) => entry.name)[0];
    assert.ok(importedDirectory, "应创建独立导入目录");
    assert.equal(await readFile(userFilePath, "utf8"), "用户文件");
    if (markerContent !== undefined) {
      assert.equal(
        await readFile(join(occupiedRoot, ".tcode-share-import.json"), "utf8"),
        markerContent,
      );
    } else {
      assert.equal(existsSync(join(occupiedRoot, ".tcode-share-import.json")), false);
    }
    const relativeArtifactPath = `.tcode-share/${importedDirectory}/shared-artifacts/retry.txt`;
    assert.equal(await readFile(join(workspace, relativeArtifactPath), "utf8"), "重试内容");
    const imported = JSON.parse(
      await readFile(join(shareRoot, importedDirectory, "shared-conversation.json"), "utf8"),
    ) as { artifacts: Array<{ workspaceRelativePath?: string }> };
    assert.equal(imported.artifacts[0]?.workspaceRelativePath, relativeArtifactPath);
    const sessionInput = createdSessions[0] as
      | {
          importedHistory?: {
            provenance?: {
              installedArtifacts?: Array<{ workspaceRelativePath?: string }>;
            };
          };
        }
      | undefined;
    assert.equal(
      sessionInput?.importedHistory?.provenance?.installedArtifacts?.[0]?.workspaceRelativePath,
      relativeArtifactPath,
    );
  }
});

test("导入重试不删除带匹配旧 marker 的目录，也不跟随分享目录链接", async (t) => {
  const artifacts: MockArtifact[] = [
    {
      artifact_id: "art-protected",
      display_name: "protected.txt",
      artifact_type: "text",
      extension: "txt",
      mime_type: "text/plain",
      bytes: new TextEncoder().encode("受保护内容"),
    },
  ];

  const stale = await createHarness(t, {
    shareId: "share-stale-marker",
    artifacts,
  });
  const staleShareRoot = join(stale.workspace, ".tcode-share");
  const staleImportRoot = join(staleShareRoot, "share-stale-marker");
  await mkdir(staleImportRoot, { recursive: true });
  const staleMarker = JSON.stringify({
    importId: "import-stale",
    shareCode: "code-stale-marker",
    clientRequestId: "request-stale-marker",
    sessionId: "share-import-stale",
    shareId: "share-stale-marker",
    contextId: "shared-context-stale",
    shareUrl: "http://hub.test/cn/share/code-stale-marker",
    workspaceKey: stale.workspace,
    phase: "installing",
    createdAt: 1,
  });
  await writeFile(join(staleImportRoot, ".tcode-share-import.json"), staleMarker, "utf8");
  await writeFile(join(staleImportRoot, "user-notes.txt"), "旧目录用户文件", "utf8");

  const staleResult = await stale.service.importShare(
    {
      shareCode: "code-stale-marker",
      clientRequestId: "request-stale-marker-retry",
      targetWorkspacePath: stale.workspace,
    },
    "op-stale-marker",
  );
  assert.equal(staleResult.reused, false);
  assert.equal(await readFile(join(staleImportRoot, "user-notes.txt"), "utf8"), "旧目录用户文件");
  assert.equal(
    await readFile(join(staleImportRoot, ".tcode-share-import.json"), "utf8"),
    staleMarker,
  );
  const staleImportedDirectory = (await readdir(staleShareRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name !== "share-stale-marker")
    .map((entry) => entry.name)[0];
  assert.ok(staleImportedDirectory, "旧目录占用时应创建独立导入目录");

  const linked = await createHarness(t, {
    shareId: "share-linked-import",
    artifacts,
  });
  const linkedShareRoot = join(linked.workspace, ".tcode-share");
  await mkdir(linkedShareRoot, { recursive: true });
  const outside = join(linked.root, "outside-linked-target");
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "outside.txt"), "链接目标用户文件", "utf8");
  const linkedImportRoot = join(linkedShareRoot, "share-linked-import");
  await symlink(outside, linkedImportRoot, process.platform === "win32" ? "junction" : "dir");

  const linkedResult = await linked.service.importShare(
    {
      shareCode: "code-linked-import",
      clientRequestId: "request-linked-import",
      targetWorkspacePath: linked.workspace,
    },
    "op-linked-import",
  );
  assert.equal(linkedResult.reused, false);
  assert.equal((await lstat(linkedImportRoot)).isSymbolicLink(), true);
  assert.equal(await readFile(join(outside, "outside.txt"), "utf8"), "链接目标用户文件");
  assert.equal(existsSync(join(outside, "shared-artifacts")), false);
  const linkedImportedDirectory = (await readdir(linkedShareRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name !== "share-linked-import")
    .map((entry) => entry.name)[0];
  assert.ok(linkedImportedDirectory, "目录链接占用时应创建独立导入目录");
  assert.equal(
    existsSync(join(linkedShareRoot, linkedImportedDirectory, "shared-artifacts", "protected.txt")),
    true,
  );
});
