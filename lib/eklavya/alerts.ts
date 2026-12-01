import { randomInt } from "node:crypto";
import { CATEGORY_LABEL, ROLE_LABEL, type EklavyaCategory, type EklavyaPriority, type VisitorRole } from "./config";
import type { AbuseResult } from "./abuse";
import type { Conversation, Ticket } from "./store";
import { escapeHtml } from "./validate";

/** Texts for the team's Telegram alerts, and the live hand-off code. Pure: no network. Every visitor value is HTML-escaped. */
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const who = (c: { name: string; email: string; phone: string; school: string | null; role: VisitorRole }) => [
  `<b>Name:</b> ${escapeHtml(c.name)} (${escapeHtml(ROLE_LABEL[c.role])})`,
  c.school ? `<b>School:</b> ${escapeHtml(c.school)}` : "",
  `<b>Email:</b> ${escapeHtml(c.email)}`,
  `<b>Phone:</b> ${escapeHtml(c.phone)}`,
];

export function ticketAlert(t: Pick<Ticket, "number" | "name" | "email" | "phone" | "school" | "category" | "priority" | "subject" | "description">, role: VisitorRole): string {
  const tag = t.category === "demo" ? "📅 DEMO REQUEST" : t.category === "billing" ? "💳 BILLING" : t.category === "pricing" ? "💼 SALES LEAD" : t.category === "feedback" ? "💡 FEEDBACK" : t.priority === "urgent" ? "🚨 URGENT" : "🎫 New ticket";
  return [
    `<b>${tag}</b> · <code>${escapeHtml(t.number)}</code> · DronaIQ / Eklavya`,
    `<b>Priority:</b> ${escapeHtml(t.priority)}   <b>Topic:</b> ${escapeHtml(CATEGORY_LABEL[t.category as EklavyaCategory])}`,
    ...who({ ...t, role }),
    `<b>Subject:</b> ${escapeHtml(cut(t.subject, 120))}`,
    `<b>Details:</b> ${escapeHtml(cut(t.description, 420))}`,
  ].filter(Boolean).join("\n");
}

// no 0/O/1/I/L so a code can be read out or typed from a screenshot
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newLiveCode(rand: (n: number) => number = randomInt): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += ALPHABET[rand(ALPHABET.length)];
  return `EK-${s}`;
}
export const LIVE_CODE_RE = /^EK-[A-HJ-KM-NP-Z2-9]{6}$/;
/** A request is reused (same code, no second alert) while it is this fresh. */
export const LIVE_REUSE_MS = 30 * 60_000;

export const telegramBot = () => (process.env.EKLAVYA_TELEGRAM_BOT || "").replace(/^@/, "").replace(/[^A-Za-z0-9_]/g, "");
/** Telegram deep link that opens the team's bot and sends "/start EK-XXXXXX"; null when no bot is configured. */
export function telegramLink(code: string, bot: string = telegramBot()): string | null {
  return bot ? `https://t.me/${bot}?start=${encodeURIComponent(code)}` : null;
}
/** WhatsApp link to the DronaIQ team with the reference code already typed. */
export function whatsappLink(code: string, digits: string = (process.env.NEXT_PUBLIC_MARKETING_WHATSAPP ?? "").replace(/\D/g, "").slice(0, 15)): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(`Hello DronaIQ team, I was chatting with Eklavya. My reference is ${code}.`)}`;
}

export function liveAlert(c: Pick<Conversation, "name" | "email" | "phone" | "school" | "role" | "messages">, code: string, where: string): string {
  const said = c.messages.filter((m) => m.role === "user").slice(-3).map((m) => `• ${escapeHtml(cut(m.text, 160))}`);
  return [
    `<b>🙋 LIVE CHAT REQUEST</b> · <code>${escapeHtml(code)}</code> · DronaIQ / Eklavya`,
    `<b>Where:</b> ${escapeHtml(where)}`,
    ...who(c),
    said.length ? `<b>They asked:</b>\n${said.join("\n")}` : "",
    `They will message you on Telegram or WhatsApp with the reference <code>${escapeHtml(code)}</code>.`,
  ].filter(Boolean).join("\n");
}

export function abuseAlert(c: Pick<Conversation, "name" | "email" | "phone" | "school" | "role" | "messages">, ab: AbuseResult, strikes: number): string {
  const last = [...c.messages].reverse().find((m) => m.role === "user");
  return [
    `<b>🚫 ABUSIVE CHAT CLOSED</b> (${ab.level}, ${strikes} strike${strikes === 1 ? "" : "s"}) · DronaIQ / Eklavya`,
    ...who(c),
    `<b>Matched:</b> ${escapeHtml(ab.hits.join(", "))}`,
    last ? `<b>Last message:</b> ${escapeHtml(cut(last.text, 200))}` : "",
    "Their email and phone are on Eklavya's block list. The details were typed by the visitor and are not verified.",
  ].filter(Boolean).join("\n");
}

export function ticketTitle(category: EklavyaCategory, priority: EklavyaPriority, subject: string): string {
  return `[${CATEGORY_LABEL[category]}${priority === "high" || priority === "urgent" ? `, ${priority}` : ""}] ${subject}`.slice(0, 200);
}
