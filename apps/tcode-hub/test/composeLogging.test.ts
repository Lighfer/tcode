import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const HUB_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("compose.yaml 容器日志", () => {
  it("使用 json-file 驱动轮转：单文件 20 MB、保留 5 个文件，日志不会无限增长", async () => {
    const compose = await readFile(join(HUB_ROOT, "compose.yaml"), "utf8");
    const logging = /^ {4}logging:\n((?: {6,}.*\n?)+)/mu.exec(compose)?.[1];

    assert.ok(logging, "tcode-hub 服务缺少 logging 配置");
    assert.match(logging, /^ {6}driver: json-file$/mu);
    assert.match(logging, /^ {8}max-size: "20m"$/mu);
    assert.match(logging, /^ {8}max-file: "5"$/mu);
  });
});
