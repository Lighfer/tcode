import {
  mkdir,
  readFile,
  readdir,
  realpath,
  lstat,
  symlink,
  unlink,
  writeFile,
  rm,
} from "node:fs/promises";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { resolveRuntimeTCodeEndpointOrigin } from "@tcode/shared";
import { withFileLock, renameWithRetry, atomicWritePrivateTextFile } from "@tcode/shared/node";
import {
  hubSkillIdSchema,
  hubSkillManifestSchema,
  hubSkillListingSchema,
  type HubSkillListing,
  type HubSkillMarketView,
  type HubSkillInstalled,
} from "@tcode/shared/hub-skills";
import {
  decodeHubSkillPackage,
  readHubSkillResponse,
  skillDigest,
} from "@tcode/shared/hub-skills-node";
import { createServiceLogger, type ServiceLogger } from "../logger/serviceLogger.js";

interface Receipt extends HubSkillInstalled {
  manifest: ReturnType<typeof hubSkillManifestSchema.parse>;
}

function within(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path !== "" && !path.startsWith("..") && !isAbsolute(path);
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    },
  );
}

/** 版本目录名为 `<技能 id>-<UUID>`；UUID 固定 36 位，与安装事务记录里的 token 一致。 */
const VERSION_DIRECTORY_TOKEN_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

function isVersionDirectoryName(name: string): boolean {
  const separator = name.length - 37;
  return (
    separator > 0 &&
    name[separator] === "-" &&
    VERSION_DIRECTORY_TOKEN_PATTERN.test(name.slice(separator + 1)) &&
    hubSkillIdSchema.safeParse(name.slice(0, separator)).success
  );
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 用户技能唯一安装所有者；版本目录不可变，目录链接的原子替换是激活点。
 * 没有任何技能入口引用的版本目录（卸载、升级及历史遗留）在写操作后回收，规则见 hubSkillInstaller.spec.md。
 */
export class HubSkillInstaller {
  readonly home: string;
  readonly root: string;
  readonly skills: string;
  private readonly logger: ServiceLogger;
  constructor(
    private readonly options: {
      home?: string;
      endpoint?: () => string;
      request?: typeof fetch;
      platform?: string;
      logger?: ServiceLogger;
    } = {},
  ) {
    this.home =
      options.home ?? process.env.HOME?.trim() ?? process.env.USERPROFILE?.trim() ?? homedir();
    this.root = join(this.home, ".tcode", "hub-skills");
    this.skills = join(this.home, ".tcode", "skills");
    this.logger = options.logger ?? createServiceLogger("hub-skill-installer");
  }
  private endpoint() {
    return new URL(this.options.endpoint?.() ?? resolveRuntimeTCodeEndpointOrigin()).origin;
  }
  private platform() {
    return this.options.platform ?? `${process.platform}-${process.arch}`;
  }
  private paths(id: string, token: string) {
    return {
      target: join(this.skills, id),
      stage: join(this.root, "versions", `${id}-${token}`),
      pending: join(this.skills, `.install-${id}-${token}`),
      backup: join(this.skills, `.previous-${id}-${token}`),
    };
  }
  private async recover(): Promise<void> {
    const journal = join(this.root, "transaction.json");
    if (!(await exists(journal))) return;
    const record = JSON.parse(await readFile(journal, "utf8")) as { id: string; token: string };
    hubSkillIdSchema.parse(record.id);
    if (!/^[a-f0-9-]{36}$/u.test(record.token)) throw new Error("技能安装恢复记录无效");
    const paths = this.paths(record.id, record.token);
    const current = await realpath(paths.target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    // 链接已经指向新目录表示提交成功；否则恢复旧链接，避免重启后技能消失。
    const committed = current !== null && within(paths.stage, current);
    if (await exists(paths.backup)) {
      if (committed) await unlink(paths.backup);
      else if (!(await exists(paths.target))) await renameWithRetry(paths.backup, paths.target);
      else throw new Error("技能入口发生变化，已保留安装恢复记录，请检查同名技能");
    }
    if (await exists(paths.pending)) await unlink(paths.pending);
    if (!committed) await rm(paths.stage, { recursive: true, force: true });
    await unlink(journal);
  }
  private async request(path: string, limit?: number) {
    const response = await (this.options.request ?? fetch)(this.endpoint() + path, {
      redirect: "error",
      signal: AbortSignal.timeout(limit ? 15000 : 300000),
    });
    return readHubSkillResponse(response, limit);
  }
  private async receipt(id: string): Promise<Receipt | null> {
    hubSkillIdSchema.parse(id);
    const target = join(this.skills, id);
    try {
      if (!(await lstat(target)).isSymbolicLink()) return null;
      const current = await realpath(target);
      const prefix = resolve(this.root, "versions");
      if (!within(prefix, current)) return null;
      let parent = dirname(current);
      while (within(prefix, parent)) {
        try {
          const value = JSON.parse(
            await readFile(join(parent, ".tcode-offline-skill.json"), "utf8"),
          ) as Receipt;
          value.manifest = hubSkillManifestSchema.parse(value.manifest);
          if (value.id !== id || resolve(parent, value.manifest.skillRoot) !== current) return null;
          return value;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        parent = dirname(parent);
      }
      return null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async installed(): Promise<HubSkillInstalled[]> {
    return withFileLock(join(this.root, "installation"), async () => {
      await this.recover();
      return this.readInstalled();
    });
  }
  private async readInstalled(): Promise<HubSkillInstalled[]> {
    const names = await readdir(this.skills).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const records = await Promise.all(
      names.filter((id) => hubSkillIdSchema.safeParse(id).success).map((id) => this.receipt(id)),
    );
    return records
      .filter((value): value is Receipt => value !== null)
      .map(({ id, version, sha256, endpointOrigin }) => ({ id, version, sha256, endpointOrigin }));
  }
  async list(): Promise<HubSkillMarketView> {
    const installed = await this.installed();
    try {
      const bytes = await this.request("/api/v1/client/skills", 2 * 1024 * 1024);
      const body = JSON.parse(bytes.toString("utf8")) as { data?: { skills?: HubSkillListing[] } };
      if (!Array.isArray(body.data?.skills)) throw new Error("Hub 技能市场响应无效");
      const skills = body.data.skills.map((item) => hubSkillListingSchema.parse(item));
      return { skills, installed, platform: this.platform() };
    } catch {
      return { skills: [], installed, platform: this.platform(), unavailable: true };
    }
  }
  async install(id: string, expectedSha256: string): Promise<void> {
    hubSkillIdSchema.parse(id);
    if (!/^[a-f0-9]{64}$/u.test(expectedSha256)) throw new Error("技能摘要无效");
    await withFileLock(
      join(this.root, "installation"),
      async () => {
        await this.recover();
        const endpointOrigin = this.endpoint();
        const previous = await this.receipt(id);
        const target = join(this.skills, id);
        if (
          await lstat(target).then(
            () => true,
            (error) => {
              if (error.code === "ENOENT") return false;
              throw error;
            },
          )
        ) {
          if (!previous) throw new Error("存在同名个人技能，请先改名或移除，市场不会覆盖它");
          if (previous.endpointOrigin !== endpointOrigin)
            throw new Error("该技能来自其他 Hub，请先卸载再安装");
        }
        if (previous?.sha256 === expectedSha256) return;
        const bytes = await this.request(`/api/v1/client/skills/${id}/packages/${expectedSha256}`);
        if (skillDigest(bytes) !== expectedSha256)
          throw new Error("技能下载摘要不一致，请刷新市场后重试");
        const pack = await decodeHubSkillPackage(bytes);
        if (pack.manifest.id !== id || pack.manifest.platform !== this.platform())
          throw new Error("技能不适用于当前终端");
        const token = randomUUID();
        const { stage, pending, backup } = this.paths(id, token);
        await atomicWritePrivateTextFile(
          join(this.root, "transaction.json"),
          JSON.stringify({ id, token }),
        );
        try {
          await mkdir(stage, { recursive: true });
          for (const file of pack.files) {
            const path = join(stage, file.path);
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, Buffer.from(file.data, "base64"), { flag: "wx", mode: 0o600 });
          }
          const receipt: Receipt = {
            id,
            version: pack.manifest.version,
            sha256: expectedSha256,
            endpointOrigin,
            manifest: pack.manifest,
          };
          await writeFile(join(stage, ".tcode-offline-skill.json"), JSON.stringify(receipt), {
            flag: "wx",
            mode: 0o600,
          });
          await mkdir(this.skills, { recursive: true });
          await symlink(
            join(stage, pack.manifest.skillRoot),
            pending,
            process.platform === "win32" ? "junction" : "dir",
          );
          if (previous) {
            await renameWithRetry(target, backup);
          }
          await renameWithRetry(pending, target);
        } finally {
          await this.recover();
        }
        // 只有 try 正常结束（已提交）才会走到这里；安装失败回滚时旧版本目录必须保留。
        await this.pruneVersions();
      },
      { lockMaxWaitMs: 360000 },
    );
  }
  async remove(id: string): Promise<void> {
    hubSkillIdSchema.parse(id);
    await withFileLock(join(this.root, "installation"), async () => {
      await this.recover();
      if (!(await this.receipt(id))) throw new Error("该技能不由 Hub 市场管理");
      await unlink(join(this.skills, id));
      await this.pruneVersions();
    });
  }

  /**
   * 回收没有任何技能入口引用的版本目录。调用方必须持有安装锁且已完成 recover()，
   * 此时不存在进行中的安装事务，未被引用的版本目录一定是卸载、升级或旧版本遗留的残留。
   * 回收是尽力而为：无法确认引用关系时一个目录都不删；单个目录删除失败（例如旧版本进程仍占用文件）
   * 只记告警，不让已成功的安装或卸载失败，下一次写操作时重试。
   */
  private async pruneVersions(): Promise<void> {
    const versionsRoot = join(this.root, "versions");
    try {
      const candidates = (await readdir(versionsRoot)).filter(isVersionDirectoryName);
      if (candidates.length === 0) return;
      const referenced = await this.referencedVersionDirectories(versionsRoot);
      for (const name of candidates) {
        if (referenced.has(name.toLowerCase())) continue;
        const path = join(versionsRoot, name);
        try {
          // 链接和同名文件不是版本目录，不能当作残留删除。
          if (!(await lstat(path)).isDirectory()) continue;
          await rm(path, { recursive: true, force: true });
          this.logger.info(undefined, "hub skill stale version directory removed", { path });
        } catch (error) {
          this.logger.warn(undefined, "hub skill stale version directory removal failed", {
            path,
            error: describeError(error),
          });
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      this.logger.warn(undefined, "hub skill version directory prune skipped", {
        versionsRoot,
        error: describeError(error),
      });
    }
  }

  /**
   * 返回被 `~/.tcode/skills` 下目录链接引用的版本目录名（小写）。
   * 用 versions 目录的真实路径比较链接目标，避免用户目录本身位于链接或短路径别名之下时误判为“无人引用”；
   * 任何链接无法解析（悬空链接除外）都向上抛出，由调用方放弃本次回收。
   */
  private async referencedVersionDirectories(versionsRoot: string): Promise<Set<string>> {
    const realVersionsRoot = await realpath(versionsRoot);
    const entries = await readdir(this.skills).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const referenced = new Set<string>();
    for (const entry of entries) {
      const entryPath = join(this.skills, entry);
      if (!(await lstat(entryPath)).isSymbolicLink()) continue;
      const target = await realpath(entryPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (target === null || !within(realVersionsRoot, target)) continue;

      // 链接指向 versions 下的某个版本目录；指向 versions 根目录本身时没有版本名，不引用任何版本目录。
      const versionName = relative(realVersionsRoot, target).split(/[\\/]/u)[0];
      if (!versionName) continue;
      referenced.add(versionName.toLowerCase());
    }
    return referenced;
  }
}
