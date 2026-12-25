import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import test from "node:test";
import { SSHBackend } from "../src/remote/ssh-backend.js";

type WriteMode = "hang" | "ok" | "error";

interface FakeWriteStream extends Writable {
  readonly chunks: Buffer[];
  readonly waitForFirstChunk: () => Promise<void>;
}

function createFakeWriteStream(mode: WriteMode): FakeWriteStream {
  const chunks: Buffer[] = [];
  let notifyFirstChunk: (() => void) | undefined;
  const firstChunk = new Promise<void>((resolve) => {
    notifyFirstChunk = resolve;
  });
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      notifyFirstChunk?.();
      notifyFirstChunk = undefined;
      if (mode === "hang") {
        return;
      }
      if (mode === "error") {
        callback(new Error("simulated write failure"));
        return;
      }
      callback();
    },
  }) as FakeWriteStream;
  Object.defineProperty(stream, "chunks", { value: chunks });
  Object.defineProperty(stream, "waitForFirstChunk", { value: () => firstChunk });
  return stream;
}

class FakeSftp extends EventEmitter {
  readonly writeStream: FakeWriteStream;
  endCalls = 0;
  createWriteStreamCalls = 0;

  constructor(mode: WriteMode) {
    super();
    this.writeStream = createFakeWriteStream(mode);
  }

  createWriteStream(): Writable {
    this.createWriteStreamCalls += 1;
    return this.writeStream;
  }

  end(): void {
    this.endCalls += 1;
  }
}

interface FakeClient extends EventEmitter {
  sftpCalls: number;
  sftpError?: Error;
  sftp?: FakeSftp;
  sftp(callback: (error: Error | undefined, sftp?: FakeSftp) => void): void;
}

function createFakeClient(mode: WriteMode): FakeClient {
  const client = new EventEmitter() as FakeClient;
  client.sftpCalls = 0;
  client.sftp = (callback) => {
    client.sftpCalls += 1;
    if (client.sftpError) {
      callback(client.sftpError);
      return;
    }
    callback(undefined, client.sftpInstance);
  };
  return client;
}

type FakeClientWithInstance = FakeClient & { sftpInstance: FakeSftp };

function createFakeClientWithSftp(mode: WriteMode): FakeClientWithInstance {
  const client = createFakeClient(mode) as FakeClientWithInstance;
  client.sftpInstance = new FakeSftp(mode);
  return client;
}

interface InternalBackend {
  client: FakeClient;
  connected: boolean;
  execUploadOnly: boolean;
  uploadViaSftp(
    localPath: string,
    resolvedRemotePath: string,
    options?: {
      signal?: AbortSignal;
      onProgress?: (progress: { uploadedBytes: number; totalBytes: number }) => void;
    },
  ): Promise<void>;
  upload(
    localPath: string,
    remotePath: string,
    options?: {
      signal?: AbortSignal;
      onProgress?: (progress: { uploadedBytes: number; totalBytes: number }) => void;
    },
  ): Promise<void>;
}

function asInternal(backend: SSHBackend): InternalBackend {
  return backend as unknown as InternalBackend;
}

async function createLocalFile(content: Buffer | string): Promise<{
  directory: string;
  filePath: string;
  cleanup: () => Promise<void>;
}> {
  const directory = await mkdtemp(join(tmpdir(), "tcode-sftp-upload-"));
  const filePath = join(directory, "payload.bin");
  await writeFile(filePath, content);
  return {
    directory,
    filePath,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}

test("SFTP 通道上传中关闭：立即以 sftp-channel-closed 失败并停止两端流", async () => {
  const local = await createLocalFile(Buffer.alloc(2 * 1024 * 1024, 0x61));
  const originalLog = console.log;
  console.log = () => {};
  try {
    const fakeClient = createFakeClientWithSftp("hang");
    const backend = asInternal(new SSHBackend({ host: "example.test", username: "tester" }));
    backend.client = fakeClient;
    const sftp = fakeClient.sftpInstance;
    const progressEvents: number[] = [];

    const uploadPromise = backend.uploadViaSftp(local.filePath, "/remote/payload.bin", {
      onProgress: (progress) => progressEvents.push(progress.uploadedBytes),
    });
    await sftp.writeStream.waitForFirstChunk();
    sftp.emit("close");

    await assert.rejects(uploadPromise, (error: Error & { uploadFailureKind?: string }) => {
      assert.equal(error.uploadFailureKind, "sftp-channel-closed");
      assert.match(error.message, /SFTP channel closed before payload\.bin finished uploading/);
      return true;
    });
    assert.equal(sftp.writeStream.destroyed, true);
    assert.equal(sftp.endCalls, 1);

    const progressAtRejection = progressEvents.length;
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(progressEvents.length, progressAtRejection, "失败后本地读取不得继续上报进度");

    sftp.emit("close");
    sftp.writeStream.emit("error", new Error("late write error"));
    assert.equal(sftp.endCalls, 1, "重复事件不得再次结算或重复关闭 SFTP");
  } finally {
    console.log = originalLog;
    await local.cleanup();
  }
});

test("SFTP 写入错误：以 sftp-write 失败并清理流", async () => {
  const local = await createLocalFile(Buffer.alloc(64 * 1024, 0x62));
  const originalLog = console.log;
  console.log = () => {};
  try {
    const fakeClient = createFakeClientWithSftp("error");
    const backend = asInternal(new SSHBackend({ host: "example.test", username: "tester" }));
    backend.client = fakeClient;
    const sftp = fakeClient.sftpInstance;

    await assert.rejects(
      backend.uploadViaSftp(local.filePath, "/remote/error.bin"),
      (error: Error & { uploadFailureKind?: string }) => {
        assert.equal(error.uploadFailureKind, "sftp-write");
        return true;
      },
    );
    assert.equal(sftp.writeStream.destroyed, true);
    assert.equal(sftp.endCalls, 1);
  } finally {
    console.log = originalLog;
    await local.cleanup();
  }
});

test("SFTP 会话打开失败：以 sftp-session 失败且不创建写入流", async () => {
  const local = await createLocalFile("content");
  const originalLog = console.log;
  console.log = () => {};
  try {
    const fakeClient = createFakeClientWithSftp("ok");
    fakeClient.sftpError = new Error("sftp subsystem unavailable");
    const backend = asInternal(new SSHBackend({ host: "example.test", username: "tester" }));
    backend.client = fakeClient;

    await assert.rejects(
      backend.uploadViaSftp(local.filePath, "/remote/session.bin"),
      (error: Error & { uploadFailureKind?: string }) => {
        assert.equal(error.uploadFailureKind, "sftp-session");
        return true;
      },
    );
    assert.equal(fakeClient.sftpInstance.createWriteStreamCalls, 0);
  } finally {
    console.log = originalLog;
    await local.cleanup();
  }
});

test("SFTP 上传中取消优先结算为 aborted，并停止流", async () => {
  const local = await createLocalFile(Buffer.alloc(2 * 1024 * 1024, 0x63));
  const originalLog = console.log;
  console.log = () => {};
  try {
    const fakeClient = createFakeClientWithSftp("hang");
    const backend = asInternal(new SSHBackend({ host: "example.test", username: "tester" }));
    backend.client = fakeClient;
    const sftp = fakeClient.sftpInstance;
    const controller = new AbortController();

    const uploadPromise = backend.uploadViaSftp(local.filePath, "/remote/abort.bin", {
      signal: controller.signal,
    });
    await sftp.writeStream.waitForFirstChunk();
    controller.abort();

    await assert.rejects(uploadPromise, (error: Error & { uploadFailureKind?: string }) => {
      assert.equal(error.uploadFailureKind, "aborted");
      assert.equal(error.name, "AbortError");
      return true;
    });
    assert.equal(sftp.writeStream.destroyed, true);
    assert.equal(sftp.endCalls, 1);

    sftp.emit("close");
    assert.equal(sftp.endCalls, 1);
  } finally {
    console.log = originalLog;
    await local.cleanup();
  }
});

test("SFTP 上传开始前已取消：不建立 SFTP 会话", async () => {
  const local = await createLocalFile("content");
  try {
    const fakeClient = createFakeClientWithSftp("ok");
    const backend = asInternal(new SSHBackend({ host: "example.test", username: "tester" }));
    backend.client = fakeClient;
    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      backend.uploadViaSftp(local.filePath, "/remote/pre-abort.bin", {
        signal: controller.signal,
      }),
      (error: Error) => {
        assert.equal(error.name, "AbortError");
        return true;
      },
    );
    assert.equal(fakeClient.sftpCalls, 0);
  } finally {
    await local.cleanup();
  }
});

test("SFTP 正常完成：resolve 一次、上报最终字节数并关闭会话", async () => {
  const content = Buffer.alloc(128 * 1024, 0x64);
  const local = await createLocalFile(content);
  const originalLog = console.log;
  console.log = () => {};
  try {
    const fakeClient = createFakeClientWithSftp("ok");
    const backend = asInternal(new SSHBackend({ host: "example.test", username: "tester" }));
    backend.client = fakeClient;
    const sftp = fakeClient.sftpInstance;
    const progressEvents: Array<{ uploadedBytes: number; totalBytes: number }> = [];

    await backend.uploadViaSftp(local.filePath, "/remote/ok.bin", {
      onProgress: (progress) => progressEvents.push(progress),
    });

    assert.equal(sftp.endCalls, 1);
    assert.equal(
      sftp.writeStream.chunks.reduce((total, chunk) => total + chunk.length, 0),
      content.length,
    );
    assert.equal(progressEvents.at(-1)?.uploadedBytes, content.length);
    assert.equal(progressEvents.at(-1)?.totalBytes, content.length);

    sftp.writeStream.emit("close");
    assert.equal(sftp.endCalls, 1);
  } finally {
    console.log = originalLog;
    await local.cleanup();
  }
});

test("upload 回退矩阵：仅 sftp-session/sftp-write 降级到 exec，断连与取消不降级", async () => {
  const local = await createLocalFile("content");
  const originalLog = console.log;
  const originalWarn = console.warn;
  console.log = () => {};
  console.warn = () => {};
  try {
    async function setup(sftpError: Error & { uploadFailureKind?: string }) {
      const backend = asInternal(new SSHBackend({ host: "example.test", username: "tester" }));
      backend.connected = true;
      const execCalls: string[] = [];
      const sftpCalls: string[] = [];
      const internal = backend as unknown as Record<string, unknown>;
      internal.resolveRemotePath = async (path: string) => `/remote${path}`;
      internal.execSimple = async () => "";
      internal.uploadViaSftp = async (_localPath: string, remotePath: string) => {
        sftpCalls.push(remotePath);
        throw sftpError;
      };
      internal.uploadViaExec = async (_localPath: string, remotePath: string) => {
        execCalls.push(remotePath);
      };
      return { backend, execCalls, sftpCalls };
    }

    const channelClosed = Object.assign(new Error("closed"), {
      uploadFailureKind: "sftp-channel-closed",
    });
    const closedCase = await setup(channelClosed);
    await assert.rejects(closedCase.backend.upload(local.filePath, "/a.bin"), channelClosed);
    assert.deepEqual(closedCase.execCalls, [], "通道断连不得 fallback 到 exec");

    const aborted = Object.assign(new Error("canceled"), { uploadFailureKind: "aborted" });
    const abortedCase = await setup(aborted);
    await assert.rejects(abortedCase.backend.upload(local.filePath, "/b.bin"), aborted);
    assert.deepEqual(abortedCase.execCalls, []);

    for (const kind of ["sftp-session", "sftp-write"] as const) {
      const failure = Object.assign(new Error("retryable"), { uploadFailureKind: kind });
      const fallbackCase = await setup(failure);
      await fallbackCase.backend.upload(local.filePath, "/c.bin");
      assert.deepEqual(fallbackCase.execCalls, ["/remote/c.bin"]);
      assert.equal(fallbackCase.backend.execUploadOnly, true);

      await fallbackCase.backend.upload(local.filePath, "/d.bin");
      assert.deepEqual(fallbackCase.execCalls, ["/remote/c.bin", "/remote/d.bin"]);
      assert.deepEqual(fallbackCase.sftpCalls, ["/remote/c.bin"], "降级后后续上传直接走 exec");
    }
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
    await local.cleanup();
  }
});
