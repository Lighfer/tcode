import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

export const TEST_CWD: string = mkdtempSync(join(tmpdir(), "dwf-test-cwd-"));

afterAll(async () => {
  await rm(TEST_CWD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
