import "server-only";
import { checkEmail } from "@/lib/forms/email";
import { checkPersonName } from "@/lib/forms/name";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { OCCUPATIONS, directoryView, normalizeInstagram, normalizeLinkedIn, normalizeScholar, normalizeWebsite, profileCompleteness, validPassingYear } from "./engine";

const phone = z.string().transform((s) => s.replace(/[\s-]/g, "")).pipe(z.string().regex(/^(\+91|91|0)?[6-9]\d{9}$/)).transform((s) => `+91${s.replace(/^(\+91|91|0)/, "")}`);
const text = (n: number) => z.string().trim().max(n).nullable().optional();

const joinBase = z.object({
  full_name: z.string().trim().min(2).max(100).refine((v) => checkPersonName(v).ok, "Enter your real name."),
  passing_year: z.number().int(),
  last_class: text(20),
  email: z.string().trim().toLowerCase().email().max(120).refine((v) => checkEmail(v).ok, "Enter an email address you check (no temporary or example addresses).").nullable().optional(),
  phone: phone.nullable().optional(),
  city: text(80), country: text(80),
  occupation: z.enum(OCCUPATIONS).nullable().optional(),
  organisation: text(120), designation: text(120), institution: text(120), field_or_course: text(120),
  achievements: text(1000),
  linkedin: text(200), instagram: text(200), scholar: text(200), website: text(200),
  willing_to_mentor: z.boolean().default(false),
  directory_consent: z.boolean().default(false),
  /** Honeypot: real people leave it empty. */
  company_url: z.string().max(0).optional(),
});
export const joinSchema = joinBase.refine((v) => v.email || v.phone, { message: "email or phone is required", path: ["email"] });
export const reviewSchema = z.object({ status: z.enum(["verified", "rejected"]), student_id: z.string().uuid().nullable().optional() });

const ADMIN_COLS = "id, student_id, user_id, full_name, passing_year, last_class, email, phone, city, country, occupation, organisation, designation, institution, field_or_course, achievements, photo_storage_key, linkedin_url, instagram_url, scholar_url, website_url, willing_to_mentor, directory_consent, status, verified_by, created_at, updated_at";

/** Cleans the social fields once, so the database check constraints never see a raw string. */
function cleanLinks(v: { linkedin?: string | null; instagram?: string | null; scholar?: string | null; website?: string | null }) {
  const out: Record<string, string | null> = {};
  const issues: { path: string; message: string }[] = [];
  for (const [key, col, fn] of [["linkedin", "linkedin_url", normalizeLinkedIn], ["instagram", "instagram_url", normalizeInstagram], ["scholar", "scholar_url", normalizeScholar], ["website", "website_url", normalizeWebsite]] as const) {
    const r = fn(v[key]);
    if (r.ok) out[col] = r.url; else issues.push({ path: key, message: r.reason });
  }
  if (issues.length) throw new ApiError(422, "invalid_links", issues.map((i) => `${i.path}: ${i.message}`).join("; "));
  return out;
}

export function createAlumniService(db: SupabaseClient, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();
  return {
    /** Public join form. Lands as `pending`; a person at the school confirms it before it counts. */
    async submit(tenantId: string, input: unknown, userId: string | null = null) {
      const v = joinSchema.parse(input);
      if (!validPassingYear(v.passing_year, now())) throw new ApiError(422, "invalid_value", "passing_year");
      const { linkedin, instagram, scholar, website, company_url, ...rest } = v; void company_url;
      const links = cleanLinks({ linkedin, instagram, scholar, website });
      // The same person re-submitting (same phone or email and year) updates the pending row instead of piling up duplicates.
      let dup: { id: string } | null = null;
      const key = rest.phone ? ["phone", rest.phone] : ["email", rest.email as string];
      const found = await db.from("alumni_profiles").select("id, status").eq("tenant_id", tenantId).eq(key[0]!, key[1]!).eq("passing_year", rest.passing_year).maybeSingle();
      if (found.data && (found.data.status as string) === "pending") dup = found.data as { id: string };
      else if (found.data) throw new ApiError(409, "already_registered");
      const row = { ...rest, ...links, tenant_id: tenantId, user_id: userId, updated_at: now().toISOString() };
      const q = dup ? db.from("alumni_profiles").update(row).eq("tenant_id", tenantId).eq("id", dup.id) : db.from("alumni_profiles").insert(row);
      const { data, error } = await q.select("id, status").single();
      if (error) throw new ApiError(error.code === "23505" ? 409 : 500, error.code === "23505" ? "already_registered" : "server_error");
      return { id: data.id as string, status: data.status as string, completeness: profileCompleteness({ ...rest, ...links } as never) };
    },

    async list(a: CampusOpsActor, f: { status?: string; passing_year?: number; q?: string; limit?: number; offset?: number } = {}) {
      let q = db.from("alumni_profiles").select(ADMIN_COLS).eq("tenant_id", a.tenantId).order("passing_year", { ascending: false }).order("full_name");
      if (f.status) q = q.eq("status", f.status);
      if (f.passing_year) q = q.eq("passing_year", f.passing_year);
      if (f.q) q = q.ilike("full_name", `%${f.q.replace(/[%_,()]/g, " ").slice(0, 60)}%`);
      const limit = Math.min(Math.max(f.limit ?? 50, 1), 200), offset = Math.max(f.offset ?? 0, 0);
      const { data, error } = await q.range(offset, offset + limit - 1);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async review(a: CampusOpsActor, id: string, input: unknown, ipHash: string | null = null) {
      const v = reviewSchema.parse(input);
      if (v.student_id) {
        const { data } = await db.from("students").select("id").eq("tenant_id", a.tenantId).eq("id", v.student_id).maybeSingle();
        if (!data) throw new ApiError(404, "not_found");
      }
      const { data, error } = await db.from("alumni_profiles").update({ status: v.status, verified_by: a.userId, ...(v.student_id ? { student_id: v.student_id } : {}), updated_at: now().toISOString() })
        .eq("tenant_id", a.tenantId).eq("id", id).select(ADMIN_COLS).maybeSingle();
      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");
      await writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: `alumni.${v.status}`, resourceType: "alumni_profile", resourceId: id, ipHash });
      return data;
    },

    /** Admin edit: same link cleaning as the public form. */
    async update(a: CampusOpsActor, id: string, input: unknown, ipHash: string | null = null) {
      const v = joinBase.extend({ willing_to_mentor: z.boolean().optional(), directory_consent: z.boolean().optional() }).partial().parse(input);
      const { linkedin: _l, instagram: _i, scholar: _s, website: _w, company_url: _c, ...rest } = v;
      void [_l, _i, _s, _w, _c];
      const links: Record<string, string | null> = {};
      for (const k of ["linkedin", "instagram", "scholar", "website"] as const) if (v[k] !== undefined) Object.assign(links, cleanLinks({ [k]: v[k] }));
      if (rest.passing_year !== undefined && !validPassingYear(rest.passing_year, now())) throw new ApiError(422, "invalid_value", "passing_year");
      const { data, error } = await db.from("alumni_profiles").update({ ...rest, ...links, updated_at: now().toISOString() }).eq("tenant_id", a.tenantId).eq("id", id).select(ADMIN_COLS).maybeSingle();
      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");
      await writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action: "alumni.updated", resourceType: "alumni_profile", resourceId: id, ipHash });
      return data;
    },

    /** What the school may show on its website: verified and consenting alumni only, no phone or email. */
    async directory(tenantId: string, f: { passing_year?: number; q?: string; limit?: number } = {}) {
      let q = db.from("alumni_profiles").select("full_name, passing_year, city, country, occupation, organisation, designation, institution, field_or_course, achievements, linkedin_url, instagram_url, scholar_url, website_url, directory_consent, status, show_graduation, show_employment, show_city")
        .eq("tenant_id", tenantId).eq("status", "verified").eq("directory_consent", true).neq("membership_status", "merged").neq("membership_status", "archived").order("passing_year", { ascending: false }).order("full_name");
      if (f.passing_year) q = q.eq("passing_year", f.passing_year);
      if (f.q) q = q.ilike("full_name", `%${f.q.replace(/[%_,()]/g, " ").slice(0, 60)}%`);
      const { data, error } = await q.limit(Math.min(Math.max(f.limit ?? 100, 1), 300));
      if (error) throw new ApiError(500, "server_error");
      return directoryView((data ?? []) as never);
    },
  };
}
export type AlumniService = ReturnType<typeof createAlumniService>;
