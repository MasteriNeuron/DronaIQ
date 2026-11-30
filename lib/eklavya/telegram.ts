
/**
 * Telegram alerts to the administrator. SERVER ONLY. The bot token and chat id come from TELEGRAM_BOT_TOKEN / TELEGRAM_ADMIN_CHAT_ID and never reach the
 * browser. A failed send is retried (with a short back-off, honouring Telegram's own "retry after") and then given up quietly: a ticket is saved BEFORE any
 * alert is attempted, so Telegram being down can never stop a ticket. Errors never include the token.
 */
export interface TelegramDeps {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  token?: string;
  chatId?: string;
}

export const telegramConfigured = () => Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_ADMIN_CHAT_ID);

export async function sendTelegram(text: string, deps: TelegramDeps = {}): Promise<{ ok: boolean; attempts: number; skipped?: boolean }> {
  const token = deps.token ?? process.env.TELEGRAM_BOT_TOKEN;
  const chat = deps.chatId ?? process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!token || !chat) return { ok: false, attempts: 0, skipped: true };
  const f = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const delays = [0, 600, 2000];
  let attempts = 0;
  for (const wait of delays) {
    if (wait) await sleep(wait);
    attempts++;
    try {
      const res = await f(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text: text.slice(0, 3900), parse_mode: "HTML", disable_web_page_preview: true }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { ok: true, attempts };
      if (res.status === 429) {
        const j = (await res.json().catch(() => null)) as { parameters?: { retry_after?: number } } | null;
        const after = Number(j?.parameters?.retry_after);
        if (Number.isFinite(after) && after > 0) await sleep(Math.min(after, 5) * 1000);
        continue;
      }
      if (res.status >= 400 && res.status < 500) break; // a configuration problem: more tries will not help
    } catch {
      /* network error: try again */
    }
  }
  return { ok: false, attempts };
}
