"use server";
import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { createPublicIntake } from "@/lib/modules/student-intake/service";
import { firstProblem, fromFormData, intakeData } from "@/lib/student-intake/schema";
import { hashIp } from "@/lib/audit/log";

export type IntakeState = { ok?: boolean; message?: string; field?: string };
const perIp = createRateLimiter({ limit: 12, windowMs: 10 * 60_000 });
const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);

/**
 * A family's answers. The link (by token) must be open and belong to the school in the address; nothing is written to
 * the student register here: the answers wait for the class teacher's check and a second person's approval.
 */
export async function submitStudentDetailsAction(_: IntakeState, f: FormData): Promise<IntakeState> {
  if (String(f.get("hp") ?? "")) return { ok: true }; // a bot filled the hidden field: say thanks, keep nothing
  const ip = getClientIp(await headers());
  if (!perIp.check(`intake:${ip}`).allowed) return { ok: false, message: "Too many forms from this connection. Please wait a few minutes." };
  const slug = Slug.safeParse(f.get("school"));
  const token = String(f.get("t") ?? "");
  const pub = createPublicIntake(createAdminClient());
  const [tenant, link] = slug.success ? await Promise.all([supabaseTenantStore.findTenantBySlug(slug.data), pub.openLink(token)]) : [null, null];
  if (!tenant || !link || link.tenant_id !== tenant.id) return { ok: false, message: "This form link has expired. Please ask the class teacher for a new one." };
  const p = intakeData.safeParse(fromFormData(f));
  if (!p.success) { const e = firstProblem(p.error); return { ok: false, field: e.field, message: e.message.charAt(0).toUpperCase() + e.message.slice(1) + "." }; }
  const secret = process.env.AUDIT_IP_HASH_SECRET; // without it the form is kept without an address (never an unkeyed hash)
  const r = await pub.submit(link, p.data, secret ? hashIp(ip, secret) : null);
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}
