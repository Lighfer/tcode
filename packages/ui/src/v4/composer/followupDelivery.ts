/** 用户意图与当前可执行行为分开；服务端仍按准入时的真实状态裁决。 */
export function resolveComposerFollowup(options: {
  preference: "queue" | "guide";
  processing: boolean;
  hasAttachments?: boolean;
  routingReason?: string;
}) {
  const reasonCode =
    !options.processing || options.preference !== "guide"
      ? null
      : options.hasAttachments
        ? "guide.attachmentsUnsupported"
        : options.routingReason === "compactingAcceptsFutureInput"
          ? "guide.compacting"
          : options.routingReason === "goalVerifierAcceptsFutureInput"
            ? "guide.verifying"
            : null;
  return {
    requestedDelivery: options.preference,
    delivery: reasonCode ? ("queue" as const) : options.preference,
    reasonCode,
  };
}

export function followupFallbackMessageKey(reason: string): string {
  const suffix =
    reason === "guide.attachmentsUnsupported"
      ? "attachments"
      : reason === "guide.compacting"
        ? "compacting"
        : reason === "guide.verifying"
          ? "verifying"
          : reason === "guide.turnInterrupted"
            ? "interrupted"
            : "boundary";
  return `chat.followup.fallback.${suffix}`;
}
