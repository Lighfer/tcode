import { get } from "node:https";
import { isIP } from "node:net";

const DIRECTORY_URL = "https://192.168.9.3/api/public/users/current-ips";
const MAX_DIRECTORY_BYTES = 1024 * 1024;
export interface IpUsersView {
  available: boolean;
  users: Record<string, string[]>;
}

export function parseIpUsers(value: unknown): Record<string, string[]> {
  if (!Array.isArray(value)) throw new Error("人员接口返回格式不正确");
  const users: Record<string, string[]> = Object.create(null);
  for (const row of value) {
    if (!row || typeof row !== "object" || typeof row.name !== "string") continue;
    const name = row.name.trim().slice(0, 200);
    if (!name) continue;
    const addresses = Array.isArray(row.ip) ? row.ip : [row.ip];
    for (const candidate of addresses) {
      if (typeof candidate !== "string") continue;
      for (const raw of candidate.split(/[\s,;，；]+/u)) {
        const ip = raw.replace(/^::ffff:/iu, "").trim();
        if (!isIP(ip)) continue;
        const names = users[ip] ?? (users[ip] = []);
        if (!names.includes(name)) names.push(name);
      }
    }
  }
  return users;
}

/** 每次读取直达固定内网接口；此处不保存映射，也不使用全局 TLS 开关。 */
export async function readCurrentIpUsers(): Promise<IpUsersView> {
  try {
    const body = await new Promise<unknown>((resolve, reject) => {
      // 项目所有者明确允许此固定内网私有证书；独立连接的例外不传播到其他请求。
      const request = get(
        DIRECTORY_URL,
        {
          agent: false,
          rejectUnauthorized: false,
          headers: { "Cache-Control": "no-cache, no-store", Accept: "application/json" },
        },
        (response) => {
          if (response.statusCode !== 200) {
            response.resume();
            reject(new Error("人员接口不可用"));
            return;
          }
          const chunks: Buffer[] = [];
          let bytes = 0;
          response.on("data", (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > MAX_DIRECTORY_BYTES) request.destroy(new Error("人员接口响应超过限制"));
            else chunks.push(chunk);
          });
          response.on("error", reject);
          response.on("end", () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch {
              reject(new Error("人员接口返回格式不正确"));
            }
          });
        },
      );
      const deadline = setTimeout(() => request.destroy(new Error("人员接口查询超时")), 4000);
      request.once("close", () => clearTimeout(deadline));
      request.once("error", reject);
    });
    return { available: true, users: parseIpUsers(body) };
  } catch {
    return { available: false, users: {} };
  }
}
