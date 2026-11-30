import { after } from "next/server";
import { LOCKED_REPLY, actionFor, checkAbuse } from "@/lib/eklavya/abuse";
import { abuseAlert } from "@/lib/eklavya/alerts";
import { LIMITS, SUPPORT_EMAIL, contextForPath } from "@/lib/eklavya/config";
import { faqById } from "@/lib/eklavya/faq";
import { clientIp, guardPost, json, limit, openConversation, readJson, todayIst, tooMany, unavailable } from "@/lib/eklavya/http";
import { buildSystemPrompt, fallbackAnswer, parseReply, type TicketOffer } from "@/lib/eklavya/knowledge";
import { askModel, modelConfigured } from "@/lib/eklavya/model";
import { contactHash } from "@/lib/eklavya/session";
import { getStore, type StoredMessage } from "@/lib/eklavya/store";
import { sendTelegram } from "@/lib/eklavya/telegram";
import { cleanMessage, firstName } from "@/lib/eklavya/validate";

/**
 * POST /api/eklavya/chat. Who the visitor is comes only from the conversation the httpOnly cookie opens. Order:
 * same-origin + JSON, per-address limit, session, per-conversation and daily limits, validation, abuse check (never
 * reaches the model), answer (an approved FAQ needs no model call; otherwise retrieval + model), then ONE write.
 */
export async function POST(request: Request) {
  const bad = guardPost(request);
  if (bad) return bad;
  const ipLimit = limit(`eklavya:ip:${clientIp(request)}`, LIMITS.perMinuteIp, 60_000);
  if (!ipLimit.allowed) return tooMany(ipLimit.retryAfterSeconds);

  const store = getStore();
  if (!store) return unavailable();
  const conv = await openConversation(store).catch(() => null);
  if (!conv) return json({ error: "Your chat has ended. Please start a new one.", ended: true }, 401);
  if (conv.lockedAt) return json({ error: LOCKED_REPLY, locked: true }, 403);

  const convLimit = limit(`eklavya:conv:${conv.id}`, LIMITS.perMinuteConversation, 60_000);
  if (!convLimit.allowed) return tooMany(convLimit.retryAfterSeconds);
  const today = todayIst();
  if (conv.dayKey === today && conv.dayCount >= LIMITS.perDayConversation) {
    return json({ error: `You've reached today's chat limit. You can still create a ticket, or email ${SUPPORT_EMAIL}, and our team will help.` }, 429);
  }

  const b = await readJson(request);
  if (!b) return json({ error: "Please try again." }, 400);
  const context = contextForPath(b.path);
  let userText: string;
  let reply: string;
  let offer: TicketOffer | null = null;

  const faq = faqById(b.faqId);
  if (faq) {
    userText = faq.q;
    reply = faq.a;
  } else {
    const msg = cleanMessage(b.message);
    if (!msg.ok) return json({ error: msg.error }, 400);
    userText = msg.value;

    const ab = checkAbuse(msg.value);
    if (ab.level === "severe" || ab.level === "threat") {
      const strikes = await store.addStrike(conv.id, ab.level === "threat").catch(() => null);
      if (strikes !== null) {
        const action = actionFor(strikes, ab.level);
        const t = Date.now();
        await store.appendTurn(conv.id, [{ role: "user", text: msg.value, at: t }, { role: "assistant", text: action.text, at: t + 1 }], today, false).catch(() => false);
        if (action.action === "lock") {
          await store.block([contactHash("email", conv.email), contactHash("phone", conv.phone)], "abusive language").catch(() => undefined);
          const alert = abuseAlert({ ...conv, messages: [...conv.messages, { role: "user", text: msg.value, at: t }] }, ab, strikes);
          after(async () => void (await sendTelegram(alert).catch(() => undefined)));
        }
        return json({ reply: action.text, at: t + 1, offer: null, abuse: action.action, locked: action.action === "lock" });
      }
    }

    const history = [...conv.messages, { role: "user" as const, text: userText, at: Date.now() }].slice(-LIMITS.context).map((m) => ({ role: m.role, content: m.text }));
    while (history.length && history[0]!.role !== "user") history.shift();
    const recent = conv.messages.filter((m) => m.role === "user").slice(-2).map((m) => m.text).join(" ");
    const out = modelConfigured()
      ? await askModel(buildSystemPrompt({ context, firstName: firstName(conv.name), role: conv.role, school: conv.school, question: userText, history: recent }), history)
      : ({ ok: false, reason: "not_configured" } as const);
    if (out.ok) {
      const parsed = parseReply(out.text);
      reply = parsed.reply || "I'm not sure I can answer that well. Would you like me to create a ticket so our team can help?";
      offer = parsed.offer;
    } else {
      const fb = fallbackAnswer(userText);
      if (!fb) return json({ error: "I couldn't answer that just now. Please try again, or create a ticket and our team will help." }, out.reason === "not_configured" ? 503 : 502);
      reply = fb;
    }
  }

  const now = Date.now();
  const turn: StoredMessage[] = [{ role: "user", text: userText, at: now }, { role: "assistant", text: reply, at: now + 1 }];
  await store.appendTurn(conv.id, turn, today, true).catch(() => false);
  return json({ reply, at: now + 1, offer });
}
