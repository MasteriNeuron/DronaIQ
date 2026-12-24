import { createHmac } from "node:crypto";
import { z } from "zod";

export const beacon = z.object({
  event: z.enum(["page_view", "form_view", "form_submit", "cta_click", "download"]),
  page: z.string().max(120).default(""),
  referrer_host: z.string().max(120).default(""),
  utm_source: z.string().max(60).default(""), utm_medium: z.string().max(60).default(""), utm_campaign: z.string().max(80).default(""),
  consent: z.boolean().optional(),
}).strict();

export type DeviceClass = "mobile" | "tablet" | "desktop" | "bot" | "unknown";
/** The user agent is read once to pick a class and is never stored or logged. */
export function deviceClass(ua: string | null): DeviceClass {
  if (!ua) return "unknown";
  if (/bot|crawl|spider|slurp|headless|preview|monitor/i.test(ua)) return "bot";
  if (/ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "mobile";
  return "desktop";
}

/** Visitors asking not to be measured are not measured. */
export const optedOut = (h: Headers) => h.get("dnt") === "1" || h.get("sec-gpc") === "1";

/** One-way, per school and per day: yesterday's hash cannot be joined to today's, and nothing here is stored beyond the hash itself. */
export function visitorHash(secret: string | undefined, day: string, tenantId: string, ip: string, ua: string | null): string | null {
  if (!secret) return null;
  return createHmac("sha256", secret).update(`${day}|${tenantId}|${ip}|${ua ?? ""}`).digest("hex").slice(0, 32);
}
