import { join } from "node:path";
import { open, stat } from "node:fs/promises";
import type { SettingsStore } from "../store/settings.js";
import { inspectPluginArchive } from "./pluginArchive.js";
import { downloadMirrorFile, readMirrorJson } from "./officialMirrorDownload.js";
import {
  OFFICIAL_MARKETPLACE_URL,
  buildOfficialMirrorEntry,
  officialAssetId,
  parseOfficialMarketplace,
  type OfficialMirrorManifestEntry,
  type OfficialMirrorPlugin,
  type OfficialMirrorStatus,
} from "./officialMirrorCatalog.js";

const SETTINGS_KEY = "hub.plugin-mirror";
interface MirrorState {
  enabled: boolean;
  refreshedAt: number | null;
  plugins: OfficialMirrorPlugin[];
  hiddenNames: string[];
  cachedArchives: { name: string; sha256: string }[];
  cachedAssets: string[];
}
const emptyState = (): MirrorState => ({
  enabled: false,
  refreshedAt: null,
  plugins: [],
  hiddenNames: [],
  cachedArchives: [],
  cachedAssets: [],
});

function contentType(id: string): string {
  return id.endsWith(".png")
    ? "image/png"
    : id.endsWith(".webp")
      ? "image/webp"
      : id.endsWith(".ico")
        ? "image/x-icon"
        : "image/jpeg";
}

async function validateImage(file: string, id: string): Promise<void> {
  const handle = await open(file, "r");
  try {
    const bytes = Buffer.alloc(12);
    await handle.read(bytes, 0, 12, 0);
    const valid = id.endsWith(".png")
      ? bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : id.endsWith(".webp")
        ? bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
        : id.endsWith(".ico")
          ? bytes.readUInt32LE(0) === 0x00010000
          : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (!valid) throw new Error("官方媒体不是允许的图片格式");
  } finally {
    await handle.close();
  }
}

/** 单进程镜像所有者：开关与目录在 SQLite，校验后的制品在私有缓存，不执行插件。 */
export class OfficialPluginMirror {
  readonly #settings: SettingsStore;
  readonly #root: string;
  readonly #request: typeof fetch;
  readonly #controllers = new Set<AbortController>();
  readonly #downloads = new Map<string, Promise<void>>();
  readonly #waiters: (() => void)[] = [];
  #activeDownloads = 0;
  #generation = 0;
  #disposed = false;
  #refreshing: Promise<void> | null = null;
  #state: MirrorState;

  constructor(options: { settings: SettingsStore; root: string; request?: typeof fetch }) {
    this.#settings = options.settings;
    this.#root = options.root;
    this.#request = options.request ?? globalThis.fetch;
    this.#state = options.settings.getJson(SETTINGS_KEY, emptyState());
  }

  status(): OfficialMirrorStatus {
    return {
      enabled: this.#state.enabled,
      refreshedAt: this.#state.refreshedAt,
      plugins: this.#state.plugins.map((plugin) => ({
        name: plugin.name,
        version: plugin.version,
        sha256: plugin.sha256,
        hidden: this.#state.hiddenNames.includes(plugin.name),
        cached: this.#state.cachedArchives.some(
          (cached) => cached.name === plugin.name && cached.sha256 === plugin.sha256,
        ),
      })),
    };
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.#state.enabled) return;
    this.#generation++;
    this.#save({ ...this.#state, enabled });
    for (const controller of this.#controllers) controller.abort();
  }

  setHidden(name: string, hidden: boolean): void {
    if (!this.#state.plugins.some((plugin) => plugin.name === name))
      throw new Error("官方插件未登记");
    const hiddenNames = this.#state.hiddenNames.filter((item) => item !== name);
    if (hidden) hiddenNames.push(name);
    this.#save({ ...this.#state, hiddenNames });
  }

  entries(origin: string): OfficialMirrorManifestEntry[] {
    return this.#state.enabled
      ? this.#state.plugins
          .filter((plugin) => !this.#state.hiddenNames.includes(plugin.name))
          .map((plugin) => buildOfficialMirrorEntry(plugin, origin))
      : [];
  }

  refresh(): Promise<void> {
    if (!this.#state.enabled || this.#disposed)
      return Promise.reject(new Error("请先启用官方插件镜像"));
    if (this.#refreshing) return this.#refreshing;
    const generation = this.#generation;
    const pending = this.#withRequest(10_000, async (signal) => {
      const plugins = parseOfficialMarketplace(
        await readMirrorJson(this.#request, OFFICIAL_MARKETPLACE_URL, signal),
      );
      if (!this.#canCommit(generation) || signal.aborted)
        throw new Error("镜像配置已改变，取消目录发布");
      this.#save({ ...this.#state, plugins, refreshedAt: Date.now() });
    }).finally(() => {
      if (this.#refreshing === pending) this.#refreshing = null;
    });
    this.#refreshing = pending;
    return pending;
  }

  async archive(name: string, sha256: string): Promise<string | null> {
    if (!/^[a-f0-9]{64}$/u.test(sha256)) return null;
    const target = join(this.#root, "archives", `${sha256}.zip`);
    if (
      this.#state.cachedArchives.some(
        (cached) => cached.name === name && cached.sha256 === sha256,
      ) &&
      (await this.#exists(target))
    )
      return target;
    const plugin = this.#state.plugins.find((item) => item.name === name && item.sha256 === sha256);
    if (!plugin || !this.#state.enabled || this.#state.hiddenNames.includes(name) || this.#disposed)
      return null;
    const generation = this.#generation;
    await this.#download(`archive:${sha256}`, () =>
      this.#withRequest(60_000, async (signal) => {
        await downloadMirrorFile({
          request: this.#request,
          url: plugin.sourceUrl,
          signal,
          target,
          limit: 100 * 1024 * 1024,
          expectedSha256: sha256,
          canCommit: () => this.#canCommit(generation),
          validate: async (file) => {
            const info = await inspectPluginArchive(file, { path: plugin.archivePath });
            if (info.name !== name || info.version !== plugin.version)
              throw new Error("官方包清单与目录名称或版本不符");
          },
        });
        this.#save({
          ...this.#state,
          cachedArchives: [
            ...this.#state.cachedArchives.filter((item) => item.sha256 !== sha256),
            { name, sha256 },
          ],
        });
      }),
    );
    return target;
  }

  async asset(id: string): Promise<{ path: string; contentType: string } | null> {
    if (!/^[a-f0-9]{64}\.(?:png|jpg|jpeg|webp|ico)$/u.test(id)) return null;
    const target = join(this.#root, "assets", id);
    if (this.#state.cachedAssets.includes(id) && (await this.#exists(target)))
      return { path: target, contentType: contentType(id) };
    const source = this.#state.plugins
      .flatMap((plugin) => Object.values(plugin.media))
      .find((url) => officialAssetId(url) === id);
    if (!source || !this.#state.enabled || this.#disposed) return null;
    const generation = this.#generation;
    await this.#download(`asset:${id}`, () =>
      this.#withRequest(10_000, async (signal) => {
        await downloadMirrorFile({
          request: this.#request,
          url: source,
          signal,
          target,
          limit: 5 * 1024 * 1024,
          canCommit: () => this.#canCommit(generation),
          validate: (file) => validateImage(file, id),
        });
        this.#save({
          ...this.#state,
          cachedAssets: [...this.#state.cachedAssets.filter((item) => item !== id), id],
        });
      }),
    );
    return { path: target, contentType: contentType(id) };
  }

  dispose(): void {
    this.#disposed = true;
    this.#generation++;
    for (const controller of this.#controllers) controller.abort();
  }

  #canCommit(generation: number): boolean {
    return !this.#disposed && this.#state.enabled && generation === this.#generation;
  }
  #save(state: MirrorState): void {
    this.#settings.setJson(SETTINGS_KEY, state);
    this.#state = state;
  }
  async #exists(file: string): Promise<boolean> {
    return stat(file).then(
      (info) => info.isFile(),
      () => false,
    );
  }
  async #withRequest<T>(timeout: number, action: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    this.#controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), timeout);
    timer.unref();
    try {
      return await action(controller.signal);
    } finally {
      clearTimeout(timer);
      this.#controllers.delete(controller);
    }
  }
  #download(key: string, action: () => Promise<void>): Promise<void> {
    const existing = this.#downloads.get(key);
    if (existing) return existing;
    const pending = (async () => {
      if (this.#activeDownloads >= 2)
        await new Promise<void>((resolve) => this.#waiters.push(resolve));
      else this.#activeDownloads++;
      try {
        if (!this.#state.enabled || this.#disposed) throw new Error("官方插件镜像已关闭");
        await action();
      } finally {
        const next = this.#waiters.shift();
        if (next) next();
        else this.#activeDownloads--;
      }
    })().finally(() => this.#downloads.delete(key));
    this.#downloads.set(key, pending);
    return pending;
  }
}
