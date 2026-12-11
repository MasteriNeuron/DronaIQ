import "server-only";
import { ApiError, isSameOriginWrite } from "@/lib/api/errors";
import type { TenantContext } from "@/lib/auth/rbac";
import { getClientIp } from "@/lib/security/rateLimiter";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { tenantById } from "@/lib/tenant/memo";
import { isVisitorId, newVisitorId, visitorKey, windowLimiter, type Who } from "./server";
import type { Viewer } from "./engine";

/**
 * Request plumbing for Aira routes. The school is always resolved on the server: from the site's slug for website
 * visitors (and only if the school has the Parent AI add-on), or from the signed-in membership for portal users.
 */
const perIp = windowLimiter(40, 60_000);
const MAX_BODY = 8_000;
const COOKIE = "aira_vid";

interface TenantLite { id: string; name: string; slug: string; status: string; entitlements: { pluginKey: string; enabled: boolean; validUntil: string | null }[] }
const bySlug = new Map<string, { t: TenantLite | null; at: number; p?: Promise<TenantLite | null> }>();
async function tenantForSlug(slug: string): Promise<TenantLite | null> {
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(slug)) return null;
  const hit = bySlug.get(slug);
  if (hit && Date.now() - hit.at < 60_000) return hit.p ?? hit.t;
  const p = (async () => {
    const t = await supabaseTenantStore.findTenantBySlug(slug);
    if (!t) return null;
    const ents = await supabaseTenantStore.listEntitlements(t.id);
    return { id: t.id, name: t.name, slug: t.slug, status: t.status, entitlements: ents.map((e) => ({ pluginKey: e.pluginKey, enabled: e.enabled, validUntil: e.validUntil })) };
  })();
  bySlug.set(slug, { t: null, at: Date.now(), p });
  try { const t = await p; bySlug.set(slug, { t, at: Date.now() }); if (bySlug.size > 5000) bySlug.delete(bySlug.keys().next().value as string); return t; }
  catch (e) { bySlug.delete(slug); throw e; }
}
const active = (t: TenantLite, key: string) => isEntitlementActive(t.entitlements.find((e) => e.pluginKey === key) as never, new Date());

export async function readBody(req: Request): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) throw new ApiError(413, "payload_too_large");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new ApiError(413, "payload_too_large");
  try { return JSON.parse(text); } catch { throw new ApiError(400, "invalid_json"); }
}

function cookieValue(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

/** A website visitor: per-IP limit, same-origin writes, the school from the slug, a random cookie id for this visitor. */
export async function publicWho(req: Request, slug: unknown): Promise<{ who: Who; setCookie: string | null; admissionsCrm: boolean }> {
  if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
  if (!perIp.check(getClientIp(req.headers)).allowed) throw new ApiError(429, "rate_limited");
  const t = typeof slug === "string" ? await tenantForSlug(slug) : null;
  if (!t || t.status === "suspended" || !active(t, "aira_assistant")) throw new ApiError(404, "not_found");
  let vid = cookieValue(req, COOKIE);
  let setCookie: string | null = null;
  if (!isVisitorId(vid)) {
    vid = newVisitorId();
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    setCookie = `${COOKIE}=${vid}; Path=/api/v1/aira; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`;
  }
  return {
    who: { tenantId: t.id, schoolName: t.name, viewer: "public", role: "public", userId: null, visitor: visitorKey(t.id, vid!), scope: "public_website" },
    setCookie, admissionsCrm: active(t, "admission_crm"),
  };
}

const VIEWER: Record<string, Viewer> = { parent: "parent", student: "student" };
/** A signed-in portal user, from tenantRoute's verified context (session + active membership). */
export async function portalWho(ctx: TenantContext): Promise<Who> {
  const t = await tenantById(ctx.tenantId);
  return { tenantId: ctx.tenantId, schoolName: t?.name ?? "School", viewer: VIEWER[ctx.role] ?? "staff", role: ctx.role, userId: ctx.userId, visitor: null, scope: "authenticated_portal" };
}

export const withCookie = (res: Response, cookie: string | null) => { if (cookie) res.headers.append("set-cookie", cookie); return res; };
