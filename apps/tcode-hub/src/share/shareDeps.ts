import type { z } from "zod";
import type { ShareLimits } from "../config.js";
import type { ShareRecord, ShareStore } from "../store/shares.js";
import type { ArtifactUrlSigner } from "./artifactUrlSigner.js";
import { shareErrors } from "./shareErrors.js";
import type { ShareFiles } from "./shareFiles.js";

/** 发布与访问两条链路共用的依赖；now 可注入，便于在测试中推进时间。 */
export interface ShareDeps {
  limits: ShareLimits;
  store: ShareStore;
  files: ShareFiles;
  signer: ArtifactUrlSigner;
  now(): number;
}

/** 落地页按中文站路径签发，客户端会按界面语言改写前缀。 */
function shareUrlOf(origin: string, code: string): string {
  return `${origin}/cn/share/${code}`;
}

export function shareRecordData(share: ShareRecord, origin: string) {
  return {
    share_code: share.code,
    share_url: shareUrlOf(origin, share.code),
    access_mode: share.accessMode,
    expires_at: share.expiresAt,
  };
}

/** 校验请求体；失败统一转成 3203，只说明是哪一部分不符合约定。 */
export function parseRequest<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw shareErrors.invalidRequest(`${label}不符合约定`);
  return result.data;
}
