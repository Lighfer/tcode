import { Emitter } from "@tcode/rpc";
/** 无监听者时只保留最近的终端字符，避免 RPC 订阅晚于首个提示符导致空白。 */
const TERMINAL_UNSUBSCRIBED_OUTPUT_MAX_CHARS = 1_048_576;

export function createBufferedTerminalOutputEmitter(): {
  emitter: Emitter<string>;
  push: (data: string) => void;
} {
  const pending: string[] = [];
  let pendingChars = 0;
  let hasListener = false;
  let replaying = false;
  let disposed = false;
  const emitter = new Emitter<string>({
    // 事件器先登记监听者再调用此钩子，缓存可立即交付；重入输出追加在旧缓存之后。
    onWillAddFirstListener: () => {
      hasListener = true;
      replaying = true;
      try {
        while (hasListener && !disposed && pending.length > 0) {
          const chunk = pending.shift()!;
          pendingChars -= chunk.length;
          emitter.fire(chunk);
        }
      } finally {
        replaying = false;
      }
    },
    onDidRemoveLastListener: () => {
      hasListener = false;
    },
  });
  const disposeEmitter = emitter.dispose.bind(emitter);
  // PTY 退出与主动关闭都沿原 dispose 路径释放缓存，迟到数据不能重新积累。
  emitter.dispose = () => {
    disposed = true;
    pending.length = 0;
    pendingChars = 0;
    disposeEmitter();
  };
  return {
    emitter,
    push: (data) => {
      if (disposed || !data) return;
      if (hasListener && !replaying) {
        emitter.fire(data);
        return;
      }
      pending.push(data);
      pendingChars += data.length;
      // 按字符裁剪最早的数据块，单块超过上限时也只留下最后一段。
      while (pendingChars > TERMINAL_UNSUBSCRIBED_OUTPUT_MAX_CHARS) {
        const excess = pendingChars - TERMINAL_UNSUBSCRIBED_OUTPUT_MAX_CHARS;
        const first = pending[0]!;
        if (first.length <= excess) {
          pending.shift();
          pendingChars -= first.length;
        } else {
          pending[0] = first.slice(excess);
          pendingChars -= excess;
        }
      }
    },
  };
}
