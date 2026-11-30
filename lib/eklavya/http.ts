import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { COOKIE_NAME, cookieOptions, parseCookie, secretMatches } from "./session";
import type { Conversation, EklavyaStore } from "./store";
import { LIMITS, SUPPORT_EMAIL } from "./config";
import { sameOrigin } from "./validate";

export const noStore = { "Cache-Control": "no-store" } as const;
export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(data, { status, headers: { ...noStore, ...headers } });
export const unavailable = () => json({ error: `Support chat is not available for a moment. Please email ${SUPPORT_EMAIL} and we will help.` }, 503);
export const tooMany = (seconds: number) => json({ error: "You are sending messages very fast. Please wait a moment and try again." }, 429, { "Retry-After": String(Math.max(1, seconds)) });

/** A state-changing call must come from this site (Origin check) and carry JSON, so a cross-site form post can never reach it. */
export function guardPost(request: Request): NextResponse | null {
  if (!sameOrigin(request.headers.get("origin"), request.headers.get("host"))) return json({ error: "Not allowed." }, 403);
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json({ error: "Not allowed." }, 415);
  return null;
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length") ?? 0) > 20_000) return null;
  const body = (await request.json().catch(() => null)) as unknown;
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export const clientIp = (request: Request) => getClientIp(request.headers);

const limiters = new Map<string, ReturnType<typeof createRateLimiter>>();
/** One in-memory limiter per (limit, window) pair. */
export function limit(key: string, max: number, windowMs: number) {
  const id = `${max}/${windowMs}`;
  let l = limiters.get(id);
  if (!l) limiters.set(id, (l = createRateLimiter({ limit: max, windowMs })));
  return l.check(key);
}

export const isSecure = (request: Request) => (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "")) === "https";
export function setSessionCookie(res: NextResponse, value: string, secure: boolean) {
  res.cookies.set(COOKIE_NAME, value, cookieOptions(secure, LIMITS.conversationDays * 86_400));
}
export function clearSessionCookie(res: NextResponse, secure: boolean) {
  res.cookies.set(COOKIE_NAME, "", cookieOptions(secure, 0));
}

/** The conversation this request's cookie opens, or null. The secret is compared with the stored hash in constant time. */
export async function openConversation(store: EklavyaStore): Promise<Conversation | null> {
  const parsed = parseCookie((await cookies()).get(COOKIE_NAME)?.value);
  if (!parsed) return null;
  const conv = await store.getConversation(parsed.id);
  return conv && secretMatches(parsed.secret, conv.secretHash) ? conv : null;
}

/** Today's date in India (the daily chat allowance resets at midnight IST). */
export const todayIst = (d = new Date()) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
