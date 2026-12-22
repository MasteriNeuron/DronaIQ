import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashIp } from "@/lib/audit/log";
import { requirePlugin } from "@/lib/entitlements";
import { entitlementErrorResponse } from "@/lib/entitlements/guard";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { tenantResolver } from "@/lib/tenant";
import { redirectToPath } from "@/lib/http/redirect";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { PUBLIC_SLUG } from "@/lib/public-site/data";
import { checkPersonName } from "@/lib/forms/name";
import { checkPhone } from "@/lib/forms/phone";

const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

const Enquiry = z.object({
  parentName: z.string().trim().min(2).max(80),
  phone: z.string().transform((s) => s.replace(/[\s-]/g, "")).pipe(z.string().regex(/^(\+91|91|0)?[6-9]\d{9}$/)),
  childName: z.string().trim().min(2).max(80),
  classApplying: z.string().trim().min(1).max(20),
  website: z.string().max(0).optional(), // honeypot
});

/** Back to the form: on the school's own host that is "/", on the platform host it is the school's /s/<slug> page. */
function back(prefix: string, status: "sent" | "invalid") {
  return redirectToPath(`${prefix || ""}/?enquiry=${status}#admissions`);
}

export async function POST(request: NextRequest) {
  const host = request.headers.get("host");
  // CSRF: only same-origin form posts.
  const origin = request.headers.get("origin");
  if (origin) {
    try { if (new URL(origin).host !== host) return new NextResponse("Forbidden", { status: 403 }); }
    catch { return new NextResponse("Forbidden", { status: 403 }); }
  }

  // The school: from its own host, or (on dronaiq.in/s/<slug>, where the host names no school) from the form.
  const form = await request.formData().catch(() => null);
  let ctx = await tenantResolver.resolve(host);
  let prefix = "";
  if (!ctx) {
    const slug = String(form?.get("school") ?? "");
    const tenant = PUBLIC_SLUG.test(slug) ? await supabaseTenantStore.findTenantBySlug(slug) : null;
    if (tenant) {
      const rows = await supabaseTenantStore.listEntitlements(tenant.id);
      ctx = { tenant, themeId: tenant.themeId, entitlements: Object.fromEntries(rows.map((r) => [r.pluginKey, r])) };
      prefix = `/s/${tenant.slug}`;
    }
  }
  if (!ctx || ctx.tenant.status === "suspended") return new NextResponse("Not found", { status: 404 });

  const ip = getClientIp(request.headers);
  const rl = limiter.check(`enquiry:${ctx.tenant.id}:${ip}`);
  if (!rl.allowed) return new NextResponse("Too many requests", { status: 429, headers: rateLimitHeaders(rl) });

  try { await requirePlugin(ctx.tenant.id, "admission_crm"); }
  catch (e) { const r = entitlementErrorResponse(e); if (r) return r as NextResponse; throw e; }

  const parsed = form ? Enquiry.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"))) : null;
  if (!parsed?.success) return back(prefix, "invalid");
  if (!checkPersonName(parsed.data.parentName).ok || !checkPersonName(parsed.data.childName).ok || !checkPhone(parsed.data.phone, "IN").ok) return back(prefix, "invalid");
  const d = parsed.data;
  const phone = d.phone.replace(/^(\+91|91|0)/, "");

  // One lead per parent+child per day, so double-submits and retries are harmless.
  const day = new Date().toISOString().slice(0, 10);
  const idempotencyKey = `admission.lead:${createHash("sha256").update(`${phone}|${d.childName.toLowerCase()}|${day}`).digest("hex").slice(0, 40)}`;

  const db = createAdminClient();
  const { error } = await db.rpc("emit_domain_event", {
    p_tenant_id: ctx.tenant.id, p_event_type: "admission.lead.created", p_idempotency_key: idempotencyKey,
    p_payload: { parent_name: d.parentName, phone: `+91${phone}`, child_name: d.childName, class_applying: d.classApplying, source: "website" },
  });
  if (error) return new NextResponse("Unable to record enquiry", { status: 502 });

  const secret = process.env.AUDIT_IP_HASH_SECRET;
  if (secret) {
    await db.from("dpdp_audit_logs").insert({
      tenant_id: ctx.tenant.id, actor_role: "public", action: "admission.lead.created", resource_type: "admission_lead",
      ip_hash: hashIp(ip, secret), metadata: { channel: "website_form" },
    });
  }
  return back(prefix, "sent");
}
