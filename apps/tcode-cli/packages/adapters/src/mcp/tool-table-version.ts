/**
 * MCP 工具表版本。
 *
 * 会话运行时在每次模型请求前比较端口的 `toolListRevision()`，版本变化才重新读取工具并重新登记。
 * 版本必须覆盖三类变化：适配器收到 tools/list_changed、服务器首次或重新连接成功、租约内服务器
 * 集合变化。规则与取舍见 pool-lifecycle.spec.md「工具表版本」。
 */

let latestVersion = 0;

/**
 * 取一个比进程内此前任何版本都大的新值。
 *
 * 适配器在创建、连接成功、收到 tools/list_changed 时各取一个；租约在服务器集合变化时取一个。
 * 版本只用于比较是否变化，数值本身没有含义。
 */
export function nextToolTableVersion(): number {
  latestVersion += 1;
  return latestVersion;
}

/**
 * 租约级的工具表版本合成器。
 *
 * 只由所属租约在同一事件循环内调用，不跨线程共享。返回值只增不减：
 * - 连接键集合变化时取新的进程内版本，覆盖新增、释放和换连接键；
 * - 适配器被同键新实例替换时，新实例的版本戳更大，随最大值体现；
 * - 连接被维护或空闲回收（版本回落为 0）而连接键保留时，由已报告的最大值兜住，不推进也不下降，
 *   登记表里的工具保持不变，由调用时的恢复路径重连。
 */
export interface LeaseToolTableVersion {
  /**
   * 读取当前版本。
   *
   * @param keys 租约当前持有的全部连接键；重复的键按一个处理。
   * @param versionOf 返回连接键当前适配器的版本；适配器已被回收或未实现版本时返回 0。
   */
  read(keys: Iterable<string>, versionOf: (key: string) => number): number;
}

export function createLeaseToolTableVersion(): LeaseToolTableVersion {
  let membership = JSON.stringify([]);
  let membershipVersion = nextToolTableVersion();
  let reported = 0;

  return {
    read(keys, versionOf) {
      const uniqueKeys = Array.from(new Set(keys)).sort();
      // 用 JSON 序列化排序后的键数组做集合签名，键内含任意字符都不会让不同集合碰撞。
      const signature = JSON.stringify(uniqueKeys);
      if (signature !== membership) {
        membership = signature;
        membershipVersion = nextToolTableVersion();
      }

      let latest = membershipVersion;
      for (const key of uniqueKeys) {
        latest = Math.max(latest, versionOf(key));
      }
      reported = Math.max(reported, latest);

      return reported;
    },
  };
}
