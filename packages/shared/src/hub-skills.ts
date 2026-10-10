import { z } from "zod";

export const hubSkillIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
export const hubSkillPathSchema = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (value) =>
      !value.includes("\\") &&
      !/[\p{Cc}<>:"|?*]/u.test(value) &&
      value
        .split("/")
        .every(
          (part) =>
            part &&
            part !== "." &&
            part !== ".." &&
            !/[. ]$/u.test(part) &&
            !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),
        ),
    "离线包路径无效",
  );
export const hubSkillManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: hubSkillIdSchema,
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().min(1).max(2000),
    version: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/),
    source: z
      .object({
        repository: z.url().refine((value) => value.startsWith("https://github.com/")),
        commit: z.string().regex(/^[a-f0-9]{40}$/),
      })
      .strict(),
    platform: z.enum([
      "win32-x64",
      "win32-arm64",
      "darwin-x64",
      "darwin-arm64",
      "linux-x64",
      "linux-arm64",
    ]),
    skillRoot: hubSkillPathSchema,
    pluginRoot: hubSkillPathSchema,
    runtimes: z
      .object({ node: hubSkillPathSchema.optional(), python: hubSkillPathSchema.optional() })
      .strict(),
    dependencies: z
      .array(
        z
          .object({
            name: z.string().min(1).max(200),
            version: z.string().min(1).max(100),
            kind: z.enum(["node", "python", "asset"]),
            path: hubSkillPathSchema,
          })
          .strict(),
      )
      .max(2000),
    disableArchifyUpdate: z.boolean().default(false),
    offlineVerified: z.literal(true),
  })
  .strict();
export type HubSkillManifest = z.infer<typeof hubSkillManifestSchema>;
export interface HubSkillListing extends HubSkillManifest {
  sha256: string;
  size: number;
  publishedAt: number;
}
export const hubSkillListingSchema = hubSkillManifestSchema.extend({
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  size: z.number().int().positive(),
  publishedAt: z.number().int().nonnegative(),
});
export interface HubSkillInstalled {
  id: string;
  version: string;
  sha256: string;
  endpointOrigin: string;
}
export interface HubSkillMarketView {
  skills: HubSkillListing[];
  installed: HubSkillInstalled[];
  platform: string;
  unavailable?: boolean;
}
export const HUB_SKILL_MAX_ARCHIVE_BYTES = 192 * 1024 * 1024;
export const HUB_SKILL_MAX_CONTENT_BYTES = 384 * 1024 * 1024;
