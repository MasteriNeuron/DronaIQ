import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashIp } from "@/lib/audit/log";
import { PUBLIC_SLUG } from "@/lib/public-site/data";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { createCertificatesService } from "@/lib/modules/certificates/service";
import { TOKEN_FORMAT, checkCertificate, serviceAuthority } from "@/lib/modules/site-publishing/certificate-verification";

const perMinute = createRateLimiter({ limit: 20, windowMs: 60_000 });
const perTenMinutes = createRateLimiter({ limit: 100, windowMs: 600_000 });   // slows anyone trying many codes
// The limiters below live in this process's memory. They do NOT add up across several processes or servers (see docs/handoff/websites.md).
const NO_STORE = { "X-RateLimit-Scope": "process_local", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

/**
 * Public certificate check for one school's site. Module 25 decides the answer; this adapter only trims it. The token is never logged,
 * the answer is never cached, "valid" is returned only when Module 25 said so, and a school's site does not vouch for another school.
 */
export async function GET(req: Request, { params }: { params: Promise<{ tenantSlug: string; token: string }> }) {
  const { tenantSlug, token } = await params;
  const ip = getClientIp(req.headers);
  const a = perMinute.check(`cert:${ip}`); const b = perTenMinutes.check(`cert10:${ip}`);
  if (!a.allowed || !b.allowed) return NextResponse.json({ result: "rate_limited" }, { status: 429, headers: { ...NO_STORE, ...rateLimitHeaders(a.allowed ? b : a) } });
  if (!PUBLIC_SLUG.test(tenantSlug) || !TOKEN_FORMAT.test(token)) return NextResponse.json({ result: "invalid" }, { status: 404, headers: NO_STORE });
  const tenant = await supabaseTenantStore.findTenantBySlug(tenantSlug);
  if (!tenant || tenant.status === "suspended") return NextResponse.json({ result: "invalid" }, { status: 404, headers: NO_STORE });
  const db = createAdminClient();
  const { data: policy } = await db.from("site_publication_settings").select("public_certificate_details, certificate_issuer_ref").eq("tenant_id", tenant.id).maybeSingle();
  const secret = process.env.AUDIT_IP_HASH_SECRET;
  const out = await checkCertificate({
    authority: serviceAuthority((code, ipHash, ua) => createCertificatesService(db).verifyPublic(code, ipHash, ua)),
    token, expectedIssuerRef: (policy?.certificate_issuer_ref as string | null | undefined) ?? null, showRecipient: policy?.public_certificate_details === true,
    ipHash: secret ? hashIp(ip, secret) : null, userAgent: req.headers.get("user-agent"),
  });
  return NextResponse.json(out, { status: out.result === "unavailable" ? 503 : out.result === "invalid" ? 404 : 200, headers: NO_STORE });
}
