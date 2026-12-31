import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlugin } from "@/lib/entitlements";
import { entitlementErrorResponse } from "@/lib/entitlements/guard";
import { ApiError, errorResponse, isSameOriginWrite } from "@/lib/api/errors";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { findServablePublicTenant } from "@/lib/public-site/tenant";
import type { Rpc } from "@/lib/db/rpc";
import { createAdmissionsCrmService } from "@/lib/modules/admissions-crm/service";
import { runtimePorts } from "@/lib/modules/admissions-crm/runtime";
import { applicantToken } from "@/lib/modules/admissions-crm/schemas";

export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 60, windowMs: 10 * 60_000 });
const failLimiter = createRateLimiter({ limit: 15, windowMs: 10 * 60_000 });
const out = (body: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", ...headers } });

/**
 * The family's own application, reached with a secret link token. The token travels in a header (never the URL, so it stays out of logs and
 * referrers), only its hash is stored, the school comes from the host and slug, and one token opens one application.
 */
async function gate(req: NextRequest, tenantSlug: string, write: boolean) {
  if (write && !isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
  const tenant = await findServablePublicTenant(tenantSlug, req.headers.get("host"));
  if (!tenant) throw new ApiError(404, "not_found");
  const ip = getClientIp(req.headers);
  const rl = limiter.check(`applicant:${tenant.id}:${ip}`);
  if (!rl.allowed) throw Object.assign(new ApiError(429, "rate_limited"), { headers: rateLimitHeaders(rl) });
  await requirePlugin(tenant.id, "admission_crm");
  const token = req.headers.get("x-applicant-token") ?? "";
  if (!applicantToken.safeParse(token).success) { failLimiter.check(`applicant-miss:${tenant.id}:${ip}`); throw new ApiError(404, "not_found"); }
  return { tenantId: tenant.id, token, miss: `applicant-miss:${tenant.id}:${ip}` };
}
const fail = (e: unknown, missKey?: string) => {
  const r = entitlementErrorResponse(e);
  if (r) return r as NextResponse;
  // every miss on a well-formed token counts against a tight budget, so guessing is cut off long before it could matter
  if (missKey && e instanceof ApiError && e.status === 404 && !failLimiter.check(missKey).allowed) return out({ error: "rate_limited" }, 429);
  if (e instanceof ApiError && (e as ApiError & { headers?: Record<string, string> }).headers) return out({ error: e.code }, e.status, (e as ApiError & { headers: Record<string, string> }).headers);
  return errorResponse(e);
};
const svc = () => createAdmissionsCrmService(createAdminClient() as unknown as Rpc, runtimePorts());
type Ctx = { params: Promise<{ tenantSlug: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  let miss: string | undefined;
  try { const g = await gate(req, (await ctx.params).tenantSlug, false); miss = g.miss; return out({ application: await svc().applicantGet(g.tenantId, g.token) }); } catch (e) { return fail(e, miss); }
}
/** Save the application; with `submit: true` it is submitted (and locked) in the same call. */
export async function PUT(req: NextRequest, ctx: Ctx) {
  let miss: string | undefined;
  try { const g = await gate(req, (await ctx.params).tenantSlug, true); miss = g.miss; return out(await svc().applicantSave(g.tenantId, g.token, await req.json().catch(() => null))); } catch (e) { return fail(e, miss); }
}
/** Accept or decline a seat offer. */
export async function POST(req: NextRequest, ctx: Ctx) {
  let miss: string | undefined;
  try { const g = await gate(req, (await ctx.params).tenantSlug, true); miss = g.miss; return out(await svc().applicantRespond(g.tenantId, g.token, await req.json().catch(() => null))); } catch (e) { return fail(e, miss); }
}
