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
import { hashIp } from "@/lib/audit/log";
import { derivedIdempotencyKey, receiveSubmission } from "@/lib/modules/site-forms/intake";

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
  const fields: Record<string, string> = { parent_name: d.guardianName, phone: `+91${phone}`, child_name: d.studentName, class_applying: d.targetClass, ...(d.email ? { email: d.email } : {}), ...(d.message ? { message: d.message } : {}) };
  // The durable path shared with every other public form: validation, receipt, consent record, attribution, abuse control and the CRM event in one transaction.
  const secret = process.env.AUDIT_IP_HASH_SECRET;
  let referrerHost: string | null = null;
  try { const r = req.headers.get("referer"); referrerHost = r ? new URL(r).host : null; } catch { referrerHost = null; }
  const out = await receiveSubmission(createAdminClient(), {
    tenantId: tenant.id, formKey: "admission_enquiry", idempotencyKey: derivedIdempotencyKey(tenant.id, "admission_enquiry", { phone, child: d.studentName.toLowerCase() }), referrerHost, ipHash: secret ? hashIp(getClientIp(req.headers), secret) : null,
    submission: { fields, consents: [{ kind: "data_processing", granted: false }], utm: {}, attribution: {}, page: "admissions" },
  });
  if (out.kind === "invalid") return json({ error: "invalid_request", message: out.message }, 400);
  if (out.kind === "rejected" && (out.reason === "rate_limited" || out.reason === "flood")) return json({ error: "rate_limited" }, 429);
  if (out.kind !== "accepted" && out.kind !== "rejected") return json({ error: "unavailable", message: "We could not record the inquiry right now. Please try again or call the school office." }, 502);
  return json({ ok: true, message: "Your admission inquiry has been received. The admissions office will contact you shortly." }, 200);
}
