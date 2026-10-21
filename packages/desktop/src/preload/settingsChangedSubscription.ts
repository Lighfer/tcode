/**
 * 设置通知由多个界面组件消费，但底层 IPC 事件只需监听一次。
 * 这里仅持有订阅关系，不保存设置值，设置事实仍从原服务读取。
 */
export function createSettingsChangedSubscription(
  listen: (notify: () => void) => () => void,
): (callback: () => void) => () => void {
  const subscriptions = new Set<{ callback: () => void }>();
  let stopListening: (() => void) | undefined;
  const notify = () => {
    // 与原事件派发一致，本次接收者在开始时确定；期间的新增或释放只影响后续通知。
    const currentSubscriptions = Array.from(subscriptions);
    for (const subscription of currentSubscriptions) subscription.callback();
  };

  return (callback) => {
    if (!stopListening) stopListening = listen(notify);
    // 每次注册使用独立记录，同一个函数重复注册时仍各自收到通知并独立释放。
    const subscription = { callback };
    subscriptions.add(subscription);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      subscriptions.delete(subscription);
      if (subscriptions.size === 0) {
        const stop = stopListening;
        stopListening = undefined;
        stop?.();
      }
    };
  };
}
