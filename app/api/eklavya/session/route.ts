import { NextResponse } from "next/server";
import { CATEGORY_LABEL, CONTEXT_LABEL, EKLAVYA_NAME, LIMITS, contextForPath, isCategory, isRole, type EklavyaContext } from "@/lib/eklavya/config";
import { suggestedFaqs } from "@/lib/eklavya/faq";
import { LOCKED_REPLY } from "@/lib/eklavya/abuse";
import { clearSessionCookie, clientIp, guardPost, isSecure, json, limit, openConversation, readJson, setSessionCookie, tooMany, unavailable } from "@/lib/eklavya/http";
import { contactHash, newSession } from "@/lib/eklavya/session";
import { getStore, type Conversation } from "@/lib/eklavya/store";
import { cleanName, cleanPhone, firstName, maskEmail } from "@/lib/eklavya/validate";
import { checkEmailServer } from "@/lib/forms/email-domain.server";
import { checkSchoolName } from "@/lib/forms/name";

/**
 * Eklavya's session. GET resumes the conversation the cookie opens (contact details come back masked). POST starts one
 * after the details pass validation. DELETE ends it. The context is derived on the server from the page path.
 */
const view = (c: Conversation, context: EklavyaContext) => ({
  active: true,
  visitor: { firstName: firstName(c.name), email: maskEmail(c.email) },
  context,
  messages: c.messages.slice(-40),
  locked: Boolean(c.lockedAt),
  faqs: suggestedFaqs(context).map((f) => ({ id: f.id, q: f.q })),
});

export async function GET(request: Request) {
  const store = getStore();
  if (!store) return json({ active: false, available: false });
  const context = contextForPath(new URL(request.url).searchParams.get("path"));
  const conv = await openConversation(store).catch(() => null);
  if (!conv) return json({ active: false, available: true });
  return json(view(conv, context));
}

export async function POST(request: Request) {
  const bad = guardPost(request);
  if (bad) return bad;
  const rl = limit(`eklavya:start:${clientIp(request)}`, LIMITS.startsPerHourIp, 3_600_000);
  if (!rl.allowed) return tooMany(rl.retryAfterSeconds);

  const b = await readJson(request);
  if (!b) return json({ error: "Please check the details and try again." }, 400);
  const name = cleanName(b.name);
  if (!name.ok) return json({ error: name.error, field: "name" }, 400);
  const email = await checkEmailServer(b.email);
  if (!email.ok) return json({ error: email.error, field: "email" }, 400);
  const phone = cleanPhone(b.phone, b.phoneCountry);
  if (!phone.ok) return json({ error: phone.error, field: "phone" }, 400);
  const schoolCheck = checkSchoolName(b.school, { optional: true });
  if (!schoolCheck.ok) return json({ error: schoolCheck.error, field: "school" }, 400);
  const school = schoolCheck.value || null;
  const role = isRole(b.role) ? b.role : "other";
  const topic = isCategory(b.topic) ? b.topic : null;
  const context = contextForPath(b.path);

  const store = getStore();
  if (!store) return unavailable();
  if (await store.isBlocked([contactHash("email", email.value), contactHash("phone", phone.value)]).catch(() => false)) return json({ error: LOCKED_REPLY, blocked: true }, 403);

  const s = newSession();
  const first = firstName(name.value);
  const greeting =
    topic === "feedback" ? `Namaste ${first}! I'm ${EKLAVYA_NAME}. Thank you for sharing your thoughts on DronaIQ. Tell me what you liked or what could be better, and I'll pass it to the team.`
    : topic === "demo" ? `Namaste ${first}! I'm ${EKLAVYA_NAME}. I'd be glad to set up a demo. Tell me a little about your school (how many students, which board) and what you most want to see.`
    : topic && topic !== "general" ? `Namaste ${first}! I'm ${EKLAVYA_NAME}. I'll help with **${CATEGORY_LABEL[topic].toLowerCase()}**. Ask me anything, or tap a question below.`
    : `Namaste ${first}! I'm ${EKLAVYA_NAME}, your DronaIQ support assistant. How can I help you on ${CONTEXT_LABEL[context]} today? Ask me anything, or tap a question below.`;
  const conv = {
    id: s.id, secretHash: s.hash, name: name.value, email: email.value, phone: phone.value, school, role, topic,
    messages: [{ role: "assistant" as const, text: greeting, at: Date.now() }],
  };
  if (!(await store.createConversation(conv).catch(() => false))) return unavailable();
  const res = NextResponse.json(view({ ...conv, dayKey: "", dayCount: 0, strikes: 0, lockedAt: null, liveCode: null, liveAt: null }, context), { headers: { "Cache-Control": "no-store" } });
  setSessionCookie(res, s.cookie, isSecure(request));
  return res;
}

export async function DELETE(request: Request) {
  const bad = guardPost(request);
  if (bad) return bad;
  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  clearSessionCookie(res, isSecure(request));
  return res;
}
