/**
 * CLI 会话常驻池的默认回收参数。
 *
 * CLI 的常驻池执行回收，资源管理器向用户展示同一组数字；两处共用这份常量，
 * 避免展示值与实际行为各写一份而逐渐不一致。
 */
export const SESSION_RESIDENT_POLICY = {
  /** 常驻会话数量超过高水位后，按最久未使用回收到该数量 */
  targetCount: 8,
  /** 常驻会话数量超过该值时触发按最久未使用回收 */
  highWaterCount: 16,
  /** 没有订阅、没有后台任务的会话空闲满该时长后，被回收并释放其 MCP 连接（毫秒） */
  idleTimeoutMs: 10 * 60 * 1_000,
} as const;
