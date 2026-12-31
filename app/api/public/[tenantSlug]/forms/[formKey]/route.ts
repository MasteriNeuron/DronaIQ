import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlugin } from "@/lib/entitlements";
import { entitlementErrorResponse } from "@/lib/entitlements/guard";
import { isSameOriginWrite } from "@/lib/api/errors";
import { hashIp } from "@/lib/audit/log";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { findServablePublicTenant } from "@/lib/public-site/tenant";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
import { publicSubmission } from "@/lib/modules/site-forms/schemas";
import { derivedIdempotencyKey, receiveSubmission } from "@/lib/modules/site-forms/intake";

export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 20, windowMs: 10 * 60_000 });
const json = (body: unknown, status: number, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
const KEY = /^[a-z][a-z0-9_]{2,40}$/;

/** The published version of a form (fields and consent wording) so a page can draw it. Nothing here is personal. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ tenantSlug: string; formKey: string }> }) {
  const { tenantSlug, formKey } = await ctx.params;
  if (!KEY.test(formKey)) return json({ error: "not_found" }, 404);
  const tenant = await findServablePublicTenant(tenantSlug, req.headers.get("host"));
  if (!tenant) return json({ error: "not_found" }, 404);
  const form = await createSiteFormsService(createAdminClient() as unknown as Rpc).publicForm(tenant.id, formKey).catch(() => null);
  return form ? json({ form }, 200) : json({ error: "not_found" }, 404);
}

/** Post to a published form of one school (identified by the URL, never the body). The database validates, records consent and attribution, and queues the CRM hand-off. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantSlug: string; formKey: string }> }) {
  if (!isSameOriginWrite(req.headers)) return json({ error: "forbidden" }, 403);
  const { tenantSlug, formKey } = await ctx.params;
  if (!KEY.test(formKey)) return json({ error: "not_found" }, 404);
  const tenant = await findServablePublicTenant(tenantSlug, req.headers.get("host"));
  if (!tenant) return json({ error: "not_found" }, 404);
  const ip = getClientIp(req.headers);
  const rl = limiter.check(`public-form:${tenant.id}:${ip}`);
  if (!rl.allowed) return json({ error: "rate_limited" }, 429, rateLimitHeaders(rl));
  try { await requirePlugin(tenant.id, "admission_crm"); }
  catch (e) { const r = entitlementErrorResponse(e); if (r) return r as NextResponse; throw e; }

  const parsed = publicSubmission.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalid_request", message: "Please check the form and try again." }, 400);
  const header = req.headers.get("idempotency-key");
  const idem = header && header.length >= 8 && header.length <= 120 ? header : derivedIdempotencyKey(tenant.id, formKey, parsed.data.fields);
  let referrerHost: string | null = null;
  try { const r = req.headers.get("referer"); referrerHost = r ? new URL(r).host : null; } catch { referrerHost = null; }
  const secret = process.env.AUDIT_IP_HASH_SECRET;

  const out = await receiveSubmission(createAdminClient(), { tenantId: tenant.id, formKey, idempotencyKey: idem, submission: parsed.data, referrerHost, ipHash: secret ? hashIp(ip, secret) : null });
  switch (out.kind) {
    case "accepted": return json({ ok: true, reference: out.submissionId, message: "Thank you. Your enquiry has been received and the school will contact you." }, out.replayed ? 200 : 201);
    case "rejected": return out.reason === "rate_limited" || out.reason === "flood" ? json({ error: "rate_limited" }, 429) : json({ ok: true, message: "Thank you. Your enquiry has been received." }, 200);
    case "invalid": return json({ error: "invalid_request", message: out.message }, 400);
    case "not_found": return json({ error: "not_found" }, 404);
    default: return json({ error: "unavailable", message: "We could not record this right now. Please try again or call the school office." }, 502);
  }
}
