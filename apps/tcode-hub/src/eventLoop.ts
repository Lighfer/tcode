/**
 * 让出一轮事件循环，使已排队的心跳、用量上报与管理请求在两批同步数据库工作之间得到处理。
 * 分批删除终端、按保留期清理用量明细都在批间调用它。
 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
