import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import { importRepoModule } from "./repoModules.js";
import { buildTar } from "./tarFixtures.js";

interface TarEntry {
  name: string;
  size: number;
  type: string;
  dataOffset: number;
}
interface TarSink {
  write(chunk: Buffer): void;
  end(): void;
}
interface TarWalkerModule {
  walkTar(
    source: AsyncIterable<Buffer>,
    onEntry: (entry: TarEntry) => TarSink | undefined,
  ): Promise<void>;
}

const { walkTar } = await importRepoModule<TarWalkerModule>(
  "apps/tcode-hub/scripts/image-package/tarWalker.mjs",
);

function chunked(buffer: Buffer, chunkSize: number): Readable {
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    chunks.push(buffer.subarray(offset, offset + chunkSize));
  }
  return Readable.from(chunks);
}

async function collect(
  source: Readable,
  wantBody: (entry: TarEntry) => boolean = (entry) => entry.type === "0",
): Promise<{ entries: TarEntry[]; bodies: Map<string, Buffer> }> {
  const entries: TarEntry[] = [];
  const bodies = new Map<string, Buffer>();
  await walkTar(source, (entry) => {
    entries.push(entry);
    if (!wantBody(entry)) return undefined;
    const parts: Buffer[] = [];
    return {
      write: (chunk) => parts.push(Buffer.from(chunk)),
      end: () => bodies.set(entry.name, Buffer.concat(parts)),
    };
  });
  return { entries, bodies };
}

const PATTERNED = Buffer.from(Array.from({ length: 1500 }, (_, index) => index % 251));

describe("tar 顺序遍历", () => {
  const archive = buildTar([
    { name: "app/", type: "5" },
    { name: "app/a.txt", data: "hello" },
    { name: "app/big.bin", data: PATTERNED },
  ]);

  it("按顺序给出条目与偏移，并把正文完整喂给 sink（含跨块边界）", async () => {
    for (const chunkSize of [1, 7, 512, 100_000]) {
      const { entries, bodies } = await collect(chunked(archive, chunkSize));
      assert.deepEqual(
        entries.map(({ name, size, type, dataOffset }) => ({ name, size, type, dataOffset })),
        [
          { name: "app/", size: 0, type: "5", dataOffset: 512 },
          { name: "app/a.txt", size: 5, type: "0", dataOffset: 1024 },
          { name: "app/big.bin", size: 1500, type: "0", dataOffset: 2048 },
        ],
        `块大小 ${chunkSize}`,
      );
      assert.equal(bodies.get("app/a.txt")?.toString(), "hello", `块大小 ${chunkSize}`);
      assert.deepEqual(bodies.get("app/big.bin"), PATTERNED, `块大小 ${chunkSize}`);
    }
  });

  it("未返回 sink 的条目被跳过，后续条目不受影响", async () => {
    const { entries, bodies } = await collect(
      chunked(archive, 300),
      (entry) => entry.name === "app/a.txt",
    );
    assert.equal(entries.length, 3);
    assert.deepEqual([...bodies.keys()], ["app/a.txt"]);
    assert.equal(bodies.get("app/a.txt")?.toString(), "hello");
  });

  it("只有结束块的空档案不产生条目", async () => {
    const { entries } = await collect(chunked(buildTar([]), 512));
    assert.deepEqual(entries, []);
  });
});

describe("tar 长文件名", () => {
  const longName = `app/web/assets/${"segment-".repeat(16)}end.js`;
  assert.ok(Buffer.byteLength(longName) > 100);

  for (const nameStyle of ["pax", "gnu"] as const) {
    it(`支持 ${nameStyle === "pax" ? "PAX" : "GNU"} 长文件名`, async () => {
      const archive = buildTar([
        { name: longName, data: "long", nameStyle },
        { name: "app/next.txt", data: "next" },
      ]);
      const { entries, bodies } = await collect(chunked(archive, 200));
      assert.deepEqual(
        entries.map((entry) => entry.name),
        [longName, "app/next.txt"],
      );
      assert.equal(bodies.get(longName)?.toString(), "long");
      assert.equal(bodies.get("app/next.txt")?.toString(), "next");
    });
  }

  it("支持 ustar 前缀字段拼接完整路径", async () => {
    const prefixed = `${"dir/".repeat(20)}file.txt`;
    const { entries } = await collect(
      chunked(buildTar([{ name: prefixed, data: "x", nameStyle: "ustar-prefix" }]), 512),
    );
    assert.equal(entries[0]?.name, prefixed);
  });
});

describe("tar 损坏检测", () => {
  it("正文中途截断时报告流意外结束", async () => {
    const archive = buildTar([{ name: "app/big.bin", data: PATTERNED }]);
    await assert.rejects(collect(chunked(archive.subarray(0, 700), 512)), /tar 流意外结束/);
  });

  it("头校验和不匹配时报告损坏，而不是继续按错位数据解析", async () => {
    const archive = Buffer.from(buildTar([{ name: "app/a.txt", data: "hello" }]));
    archive[10] = 0x41;
    await assert.rejects(collect(chunked(archive, 512)), /校验和/);
  });
});
