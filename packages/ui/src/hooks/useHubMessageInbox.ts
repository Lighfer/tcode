import { useCallback, useEffect, useRef, useState } from "react";
import type { HubMessageInboxEntry } from "@tcode/shared";
import { usePlatform } from "./usePlatform.js";

/** Renderer 只持有可丢弃投影与展开状态，接收、确认及已读事实仍由安装级所有者写入。 */
export function useHubMessageInbox() {
  const platform = usePlatform();
  const [messages, setMessages] = useState<readonly HubMessageInboxEntry[]>([]);
  // 判断“已过期”用的时刻：随每次读取收件箱刷新，渲染本身不读时钟。
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [canRead, setCanRead] = useState(
    () => document.visibilityState === "visible" && document.hasFocus(),
  );
  const generation = useRef(0);
  const reading = useRef(new Set<string>());
  const currentMessages = useRef<readonly HubMessageInboxEntry[]>([]);
  useEffect(() => {
    const update = () => setCanRead(document.visibilityState === "visible" && document.hasFocus());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    update();
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const next = (await platform.getHubMessageInbox?.()) ?? [];
      if (current === generation.current) {
        currentMessages.current = next;
        setMessages(next);
        setNow(Date.now());
      }
    } catch {
      /* 平台暂时不可读时保留现有投影，不把旁路故障显示为会话告警。 */
    }
  }, [platform]);
  const openInbox = useCallback(
    (id?: string) => {
      const initial =
        currentMessages.current.find((message) => message.readAt === null) ??
        currentMessages.current[0];
      setSelectedId(id ?? initial?.id ?? null);
      setOpen(true);
      void refresh();
    },
    [refresh],
  );
  useEffect(() => {
    void refresh();
    const changed = platform.onHubMessageInboxChanged?.(() => {
      void refresh();
    });
    const requested = platform.onOpenHubMessageInbox?.((id) => openInbox(id));
    return () => {
      generation.current += 1;
      changed?.();
      requested?.();
    };
  }, [platform, refresh, openInbox]);
  useEffect(() => {
    if (!open || selectedId !== null) return;
    const initial = messages.find((message) => message.readAt === null) ?? messages[0];
    if (initial) setSelectedId(initial.id);
  }, [open, selectedId, messages]);
  // 用固定身份选择正文；按未读列表每次推导会在回执更新后自动读完其它未查看消息。
  const selected = selectedId ? messages.find((message) => message.id === selectedId) : undefined;
  useEffect(() => {
    if (
      !open ||
      !canRead ||
      !selected ||
      selected.readAt !== null ||
      !platform.markHubMessageRead ||
      reading.current.has(selected.id)
    )
      return;
    const id = selected.id;
    reading.current.add(id);
    void platform
      .markHubMessageRead(id)
      .then(refresh)
      .catch(() => {})
      .finally(() => reading.current.delete(id));
  }, [open, canRead, selected, platform, refresh]);
  return {
    supported: Boolean(platform.getHubMessageInbox),
    messages,
    now,
    unreadCount: messages.filter((message) => message.readAt === null).length,
    open,
    setOpen,
    openInbox,
    selected,
    select: setSelectedId,
  };
}
