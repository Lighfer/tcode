import { randomBytes, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { atomicWritePrivateTextFile, withFileLock } from "@tcode/shared/node";
import { createTCodeBuiltinEndpointKey } from "../tcode-builtin-cache-paths.js";
import type { HubManagedRelease } from "../hub-managed-release.js";
import { hubControlCacheSchema, type HubControlCache } from "./hubControlProtocol.js";

const identitySchema = z
  .object({ id: z.uuid(), credential: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
  .strict();

/** 安装级私有缓存；凭据从不进入公开的终端 View、消息 View 或日志。 */
export class HubClientControlStore {
  constructor(
    private readonly configRoot: string,
    private readonly managedFilePath: string,
  ) {}

  async identity(): Promise<z.infer<typeof identitySchema>> {
    const filePath = join(this.configRoot, "hub-control", "installation.json");
    return withFileLock(filePath, async () => {
      try {
        return identitySchema.parse(await readJson(filePath));
      } catch {
        const identity = { id: randomUUID(), credential: randomBytes(32).toString("base64url") };
        await atomicWritePrivateTextFile(filePath, JSON.stringify(identity));
        return identity;
      }
    });
  }

  async readEndpoint(endpointOrigin: string): Promise<HubControlCache> {
    try {
      const cache = hubControlCacheSchema.parse(await readJson(this.endpointPath(endpointOrigin)));
      if (
        cache.endpointOrigin !== endpointOrigin ||
        cache.messages.some((message) => message.endpointOrigin !== endpointOrigin)
      )
        throw new Error("Hub 缓存端点不一致");
      return cache;
    } catch {
      return { schemaVersion: 1, endpointOrigin, models: null, messages: [] };
    }
  }

  async writeEndpoint(cache: HubControlCache): Promise<void> {
    await atomicWritePrivateTextFile(
      this.endpointPath(cache.endpointOrigin),
      JSON.stringify(cache),
    );
  }

  async publishModels(endpointOrigin: string, models: HubManagedRelease | null): Promise<void> {
    await atomicWritePrivateTextFile(
      this.managedFilePath,
      JSON.stringify({ schemaVersion: 1, endpointOrigin, models }),
    );
  }

  private endpointPath(endpointOrigin: string): string {
    return join(
      this.configRoot,
      "hub-control",
      `${createTCodeBuiltinEndpointKey(endpointOrigin)}.json`,
    );
  }
}

async function readJson(filePath: string): Promise<unknown> {
  const info = await stat(filePath);
  if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new Error("Hub 私有缓存超过限制");
  const text = await readFile(filePath, "utf8");
  if (Buffer.byteLength(text) > 32 * 1024 * 1024) throw new Error("Hub 私有缓存超过限制");
  return JSON.parse(text);
}
