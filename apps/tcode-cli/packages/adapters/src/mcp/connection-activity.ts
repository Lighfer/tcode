/** 同步登记真实未结算请求，维护检查复用连接现有计数，不能只保护工具而遗漏资源读取。 */
export async function withActiveMcpCall<T>(
  entry: { activeCalls: number },
  operation: () => Promise<T>,
): Promise<T> {
  entry.activeCalls++;
  try {
    return await operation();
  } finally {
    entry.activeCalls--;
  }
}
