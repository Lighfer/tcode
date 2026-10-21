import type { ICredentialService } from "@tcode/services";
import type { RemoteWorkspaceSessionEntry } from "@tcode/shared";
import {
  buildRemoteWorkspaceSessionMutation,
  upsertRemoteWorkspaceSessionEntries,
} from "@/lib/remoteWorkspaceHistory.js";

/** 凭据只按历史中的真实引用保留，不从目录或连接中的明文配置推测。 */
function credentialKeys(entries: readonly RemoteWorkspaceSessionEntry[]): Set<string> {
  return new Set(
    entries.flatMap((entry) =>
      entry.target.kind === "ssh"
        ? [
            entry.target.passwordCredentialKey,
            entry.target.privateKeyPassphraseCredentialKey,
          ].filter((key): key is string => Boolean(key))
        : [],
    ),
  );
}

/**
 * 由根层现有历史写入队列调用，所有权和串行顺序仍归该队列。
 * 保存凭据是异步操作，关闭可能发生在保存期间；未提交且未被历史引用的写入必须在离开队列前回收。
 */
export async function commitRemoteWorkspaceHistory(
  mutation: ReturnType<typeof buildRemoteWorkspaceSessionMutation>,
  ports: {
    entries(): RemoteWorkspaceSessionEntry[];
    credentials: ICredentialService;
    persist(entries: RemoteWorkspaceSessionEntry[]): Promise<void>;
    cleanupFailed(error: unknown): void;
  },
): Promise<RemoteWorkspaceSessionEntry> {
  const isCurrent = mutation.isCurrent ?? (() => true);
  if (!isCurrent()) return mutation.entry;
  const next = upsertRemoteWorkspaceSessionEntries(ports.entries(), mutation.entry);
  const written = new Set<string>();
  let committed = false;
  try {
    for (const credential of mutation.credentialsToSave) {
      if (!isCurrent()) return mutation.entry;
      // 先登记意图，即使底层写入后抛错，也能清理本次无归属的凭据。
      written.add(credential.key);
      await ports.credentials.save(credential.key, credential.value);
    }
    if (!isCurrent()) return mutation.entry;
    await ports.persist(next);
    committed = true;
    // 切换认证方式或淘汰历史时，旧凭据仍可能被磁盘上的历史引用。
    // 只有新历史保存成功后才能回收，并以队列当前的引用为准，避免保存失败破坏旧连接。
    for (const key of mutation.credentialKeysToDelete) {
      if (credentialKeys(ports.entries()).has(key)) continue;
      try {
        await ports.credentials.delete(key);
      } catch (error) {
        ports.cleanupFailed(error);
      }
    }
    return mutation.entry;
  } finally {
    if (!committed) {
      const stillReferenced = credentialKeys(ports.entries());
      for (const key of written) {
        if (stillReferenced.has(key)) continue;
        try {
          await ports.credentials.delete(key);
        } catch (error) {
          ports.cleanupFailed(error);
        }
      }
    }
  }
}
