/**
 * When a visitor stops replying: ask "Do you want to close the chat?" after IDLE_ASK_MS, and close it IDLE_CLOSE_MS later.
 * A closed chat is never restored; the next visit starts a new one. A chat saved in the tab is also dropped when its
 * last activity is older than ask + close, so a visitor who comes back later never lands in an old conversation.
 */
export const IDLE_ASK_MS = 3 * 60_000;
export const IDLE_CLOSE_MS = 2 * 60_000;
export const STALE_CHAT_MS = IDLE_ASK_MS + IDLE_CLOSE_MS;

export type IdleStep = "none" | "ask" | "close";

/** lastActivity: the visitor's last message or typing, or the assistant's last answer. askedAt: when we asked, or null. */
export function idleStep(now: number, lastActivity: number, askedAt: number | null, hasChat: boolean, busy = false): IdleStep {
  if (!hasChat || busy) return "none";
  if (askedAt !== null) return now - askedAt >= IDLE_CLOSE_MS ? "close" : "none";
  return now - lastActivity >= IDLE_ASK_MS ? "ask" : "none";
}

export const isStale = (savedAt: number | undefined, now: number) => !savedAt || now - savedAt >= STALE_CHAT_MS;
