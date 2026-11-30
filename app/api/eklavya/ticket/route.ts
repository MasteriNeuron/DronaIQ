import { after } from "next/server";
import { actionFor, checkAbuse, LOCKED_REPLY } from "@/lib/eklavya/abuse";
import { abuseAlert, ticketAlert } from "@/lib/eklavya/alerts";
import { LIMITS, SUPPORT_EMAIL, isCategory, isPriority, priorityFor } from "@/lib/eklavya/config";
import { clientIp, guardPost, json, limit, openConversation, readJson, todayIst, tooMany, unavailable } from "@/lib/eklavya/http";
import { contactHash, fingerprintOf } from "@/lib/eklavya/session";
import { getStore } from "@/lib/eklavya/store";
import { sendTelegram } from "@/lib/eklavya/telegram";
import { cleanText } from "@/lib/eklavya/validate";

/**
 * POST /api/eklavya/ticket. The visitor has confirmed the ticket on screen (confirm must be true). Who they are comes
 * from the conversation the cookie opens, never from the body. A double tap or retry returns the SAME ticket
 * (idempotency key, and the same issue from the same chat within ten minutes). The ticket is saved before any alert.
 */
export async function POST(request: Request) {
  const bad = guardPost(request);
  if (bad) return bad;
  const ipLimit = limit(`eklavya:tixip:${clientIp(request)}`, LIMITS.ticketsPerHourIp, 3_600_000);
  if (!ipLimit.allowed) return tooMany(ipLimit.retryAfterSeconds);
  const store = getStore();
  if (!store) return unavailable();
  const conv = await openConversation(store).catch(() => null);
  if (!conv) return json({ error: "Your chat has ended. Please start a new one.", ended: true }, 401);
  if (conv.lockedAt) return json({ error: LOCKED_REPLY, locked: true }, 403);

  const b = await readJson(request);
  if (!b) return json({ error: "Please check the details and try again." }, 400);
  if (b.confirm !== true) return json({ error: "Please confirm the ticket first." }, 400);
  if (typeof b.idemKey !== "string" || !/^[A-Za-z0-9-]{16,64}$/.test(b.idemKey)) return json({ error: "Please try again." }, 400);
  if (!isCategory(b.category)) return json({ error: "Please choose what your ticket is about." }, 400);
  const subject = cleanText(b.subject, 3, LIMITS.subject, "subject");
  if (!subject.ok) return json({ error: subject.error }, 400);
  const description = cleanText(b.description, 10, LIMITS.description, "description");
  if (!description.ok) return json({ error: description.error }, 400);

  const ab = checkAbuse(`${subject.value}\n${description.value}`);
  if (ab.level === "severe" || ab.level === "threat") {
    const strikes = await store.addStrike(conv.id, ab.level === "threat").catch(() => null);
    const action = strikes === null ? null : actionFor(strikes, ab.level);
    if (action?.action === "lock") {
      await store.block([contactHash("email", conv.email), contactHash("phone", conv.phone)], "abusive language").catch(() => undefined);
      const alert = abuseAlert(conv, ab, strikes!);
      after(async () => void (await sendTelegram(alert).catch(() => undefined)));
    }
    return json({ error: action?.text ?? "Please rewrite your ticket without abusive language.", locked: action?.action === "lock" }, 400);
  }

  const convLimit = limit(`eklavya:tix:${conv.id}`, LIMITS.ticketsPerHourConversation, 3_600_000);
  if (!convLimit.allowed) return tooMany(convLimit.retryAfterSeconds);

  let result;
  try {
    result = await store.createTicket({
      conversationId: conv.id, idemKey: b.idemKey, fingerprint: fingerprintOf(b.category, description.value),
      name: conv.name, email: conv.email, phone: conv.phone, school: conv.school, category: b.category,
      priority: priorityFor(b.category, isPriority(b.priority) ? b.priority : null),
      subject: subject.value, description: description.value, transcript: conv.messages.slice(-12),
    }, 10 * 60);
  } catch {
    return json({ error: `We couldn't save your ticket just now. Nothing was sent, so please try again, or email ${SUPPORT_EMAIL}.` }, 500);
  }

  const t = result.ticket;
  if (!result.duplicate) {
    after(async () => {
      const tg = await sendTelegram(ticketAlert(t, conv.role)).catch(() => ({ ok: false, attempts: 0, skipped: false }));
      await store.setNotify(t.id, { telegram: tg.skipped ? "off" : tg.ok ? "sent" : "failed", attempts: tg.attempts }).catch(() => undefined);
    });
    const note = `Your ticket **${t.number}** has been created. Our team will reply on **${conv.email}**.`;
    await store.appendTurn(conv.id, [{ role: "assistant", text: note, at: Date.now() }], todayIst(), false).catch(() => false);
  }
  return json({ number: t.number, duplicate: result.duplicate, status: t.status, email: conv.email });
}
