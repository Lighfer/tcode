import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { SettingsStore } from "../store/settings.js";
import {
  hubSkillIdSchema,
  hubSkillListingSchema,
  type HubSkillListing,
} from "@tcode/shared/hub-skills";
import { decodeHubSkillPackage, skillDigest } from "@tcode/shared/hub-skills-node";
import { prepareSkillSource, SKILL_SOURCES } from "./skillSources.js";

interface Preparation {
  id: string;
  status: "preparing" | "ready" | "failed";
  stage: string;
  error?: string;
  sha256?: string;
}
export class SkillMarket {
  readonly sources = SKILL_SOURCES;
  readonly jobs = new Map<string, Preparation>();
  constructor(
    private readonly settings: SettingsStore,
    private readonly root: string,
  ) {}
  list(): HubSkillListing[] {
    return this.settings
      .getJson<unknown[]>("skills.published", [])
      .map((item) => hubSkillListingSchema.parse(item));
  }
  drafts(): HubSkillListing[] {
    const published = new Set(this.list().map((item) => item.sha256));
    // 发布后保留准备记录供下架后的重新发布使用，但不能再作为待发布版本展示。
    return this.prepared().filter((item) => !published.has(item.sha256));
  }
  private prepared(): HubSkillListing[] {
    return this.settings
      .getJson<unknown[]>("skills.drafts", [])
      .map((item) => hubSkillListingSchema.parse(item));
  }
  async prepare(id: string): Promise<Preparation> {
    hubSkillIdSchema.parse(id);
    if (!SKILL_SOURCES.some((source) => source.id === id)) throw new Error("未知技能来源");
    if (this.jobs.get(id)?.status === "preparing") return this.jobs.get(id)!;
    const job: Preparation = { id, status: "preparing", stage: "等待准备" };
    this.jobs.set(id, job);
    void prepareSkillSource(id, (stage) => {
      job.stage = stage;
    })
      .then(async (bytes) => {
        const draft = await this.stage(bytes);
        job.sha256 = draft.sha256;
        job.status = "ready";
        job.stage = "离线包已准备，确认验证后发布";
      })
      .catch((error) => {
        job.status = "failed";
        job.error = error instanceof Error ? error.message : "技能准备失败";
        job.stage = "准备失败，已发布版本保持可用";
      });
    return job;
  }
  async stage(bytes: Buffer): Promise<HubSkillListing> {
    const pack = await decodeHubSkillPackage(bytes);
    if (pack.manifest.platform !== "win32-x64") throw new Error("首批仅接受 Windows x64 技能包");
    const sha256 = skillDigest(bytes);
    await mkdir(this.root, { recursive: true });
    const temp = join(this.root, `${randomUUID()}.part`);
    await writeFile(temp, bytes, { flag: "wx" });
    await rename(temp, join(this.root, `${sha256}.tcode-skill`));
    const entry = { ...pack.manifest, sha256, size: bytes.length, publishedAt: Date.now() };
    this.settings.setJson("skills.drafts", [
      ...this.prepared().filter((item) => item.id !== entry.id),
      entry,
    ]);
    return entry;
  }
  publish(id: string, sha256: string, verified: boolean): HubSkillListing {
    const draft = this.prepared().find((item) => item.id === id && item.sha256 === sha256);
    if (!draft || !verified) throw new Error("请选择已准备的版本并确认离线运行验证");
    const current = this.list().find((item) => item.id === id && item.sha256 === sha256);
    if (current) return current;
    const entry = { ...draft, publishedAt: Date.now() };
    this.settings.setJson("skills.published", [
      ...this.list().filter((item) => item.id !== id),
      entry,
    ]);
    return entry;
  }
  remove(id: string) {
    this.settings.setJson(
      "skills.published",
      this.list().filter((item) => item.id !== id),
    );
  }
  async bytes(id: string, sha256: string, draft = false): Promise<Buffer> {
    if (
      !/^[a-f0-9]{64}$/u.test(sha256) ||
      !(draft ? this.drafts() : this.list()).some(
        (item) => item.id === id && item.sha256 === sha256,
      )
    )
      throw new Error("技能版本不存在或已下架");
    return readFile(join(this.root, `${sha256}.tcode-skill`));
  }
}
