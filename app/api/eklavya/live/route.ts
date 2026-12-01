import { after } from "next/server";
import { LOCKED_REPLY } from "@/lib/eklavya/abuse";
import { LIVE_REUSE_MS, liveAlert, newLiveCode, telegramLink, whatsappLink } from "@/lib/eklavya/alerts";
import { CONTEXT_LABEL, LIMITS, contextForPath } from "@/lib/eklavya/config";
import { clientIp, guardPost, json, limit, openConversation, readJson, tooMany, unavailable } from "@/lib/eklavya/http";
import { getStore } from "@/lib/eklavya/store";
import { sendTelegram } from "@/lib/eklavya/telegram";

/**
 * POST /api/eklavya/live: "Talk to a person". Issues a short reference code, alerts the team on Telegram (who, how to
 * reach them, what they asked), and returns WhatsApp and Telegram links that carry the code. Asking again while a
 * request is fresh returns the SAME code with no second alert.
 */
export async function POST(request: Request) {
  const bad = guardPost(request);
  if (bad) return bad;
  const ipLimit = limit(`eklavya:liveip:${clientIp(request)}`, LIMITS.liveRequestsPerHourIp, 3_600_000);
  if (!ipLimit.allowed) return tooMany(ipLimit.retryAfterSeconds);
  const store = getStore();
  if (!store) return unavailable();
  const conv = await openConversation(store).catch(() => null);
  if (!conv) return json({ error: "Your chat has ended. Please start a new one.", ended: true }, 401);
  if (conv.lockedAt) return json({ error: LOCKED_REPLY, locked: true }, 403);

  const links = (code: string) => ({ code, whatsapp: whatsappLink(code), telegram: telegramLink(code) });
  if (conv.liveCode && conv.liveAt && Date.now() - Date.parse(conv.liveAt) < LIVE_REUSE_MS) return json({ ...links(conv.liveCode), reused: true });
  const convLimit = limit(`eklavya:live:${conv.id}`, LIMITS.liveRequestsPerHourConversation, 3_600_000);
  if (!convLimit.allowed) return tooMany(convLimit.retryAfterSeconds);

  const b = (await readJson(request)) ?? {};
  const code = newLiveCode();
  if (!(await store.setLive(conv.id, code).catch(() => false))) return unavailable();
  const text = liveAlert(conv, code, CONTEXT_LABEL[contextForPath(b.path)]);
  after(async () => void (await sendTelegram(text).catch(() => undefined)));
  return json({ ...links(code), reused: false });
}
