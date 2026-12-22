import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlugin } from "@/lib/entitlements";
import { entitlementErrorResponse } from "@/lib/entitlements/guard";
import { isSameOriginWrite } from "@/lib/api/errors";
import { publicEnquiryInput } from "@/lib/public-site/data";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { findServablePublicTenant } from "@/lib/public-site/tenant";
import { checkEmailServer } from "@/lib/forms/email-domain.server";
import { checkPersonName } from "@/lib/forms/name";
import { checkPhone } from "@/lib/forms/phone";

const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
const json = (body: unknown, status: number, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/**
 * Public admissions inquiry for one school, identified by the URL slug (never by the body). Same-origin only, rate limited per school and address,
 * honeypot-protected, and idempotent for a repeat of the same inquiry on the same day.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantSlug: string }> }) {
  if (!isSameOriginWrite(req.headers)) return json({ error: "forbidden" }, 403);
  const { tenantSlug } = await ctx.params;
  const tenant = await findServablePublicTenant(tenantSlug, req.headers.get("host"));
  if (!tenant) return json({ error: "not_found" }, 404);

  const rl = limiter.check(`public-enquiry:${tenant.id}:${getClientIp(req.headers)}`);
  if (!rl.allowed) return json({ error: "rate_limited" }, 429, rateLimitHeaders(rl));
  try { await requirePlugin(tenant.id, "admission_crm"); }
  catch (e) { const r = entitlementErrorResponse(e); if (r) return r as NextResponse; throw e; }

  const parsed = publicEnquiryInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalid_request", message: "Please check the student name, guardian name, class and 10-digit mobile number." }, 400);
  const d = parsed.data;
  // Beyond the format: real names, a mobile number someone can own, an email whose domain takes mail.
  const student = checkPersonName(d.studentName), guardian = checkPersonName(d.guardianName), mobile = checkPhone(d.phone, "IN");
  if (!student.ok) return json({ error: "invalid_request", field: "studentName", message: `Student's name: ${student.error}` }, 400);
  if (!guardian.ok) return json({ error: "invalid_request", field: "guardianName", message: `Parent or guardian's name: ${guardian.error}` }, 400);
  if (!mobile.ok) return json({ error: "invalid_request", field: "phone", message: mobile.error }, 400);
  if (d.email) {
    const em = await checkEmailServer(d.email);
    if (!em.ok) return json({ error: "invalid_request", field: "email", message: `${em.error} Or leave the email blank.` }, 400);
  }
  const phone = d.phone.replace(/^(\+91|91|0)/, "");
  const key = `admission.lead:${createHash("sha256").update(`${phone}|${d.studentName.toLowerCase()}|${new Date().toISOString().slice(0, 10)}`).digest("hex").slice(0, 40)}`;
  const { error } = await createAdminClient().rpc("emit_domain_event", {
    p_tenant_id: tenant.id, p_event_type: "admission.lead.created", p_idempotency_key: key,
    p_payload: { parent_name: d.guardianName, phone: `+91${phone}`, child_name: d.studentName, class_applying: d.targetClass, source: "website", ...(d.email ? { email: d.email } : {}), ...(d.message ? { note: d.message } : {}) },
  });
  if (error) return json({ error: "unavailable", message: "We could not record the inquiry right now. Please try again or call the school office." }, 502);
  return json({ ok: true, message: "Your admission inquiry has been received. The admissions office will contact you shortly." }, 200);
}
