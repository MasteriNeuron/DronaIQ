"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { postLoginDestination, schoolNext } from "@/lib/auth/routing";
import { authOrigin } from "@/lib/auth/landing";
import { passwordProblem } from "@/lib/auth/password";
import { TENANT_COOKIE } from "@/lib/admin/server";
import type { AuthState } from "@/app/(auth)/actions";

/**
 * A school's own sign-in (/s/<slug>/login): email and password only, for people who belong to that school. Someone
 * without an active membership in this school gets the same answer as a wrong password, so the page never tells a
 * stranger who studies or works there. The school is read from the form's slug and looked up on the server.
 */

const perIp = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });
const perEmail = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
const Email = z.email().max(254).transform((e) => e.trim().toLowerCase());
const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);
const Code = z.string().trim().regex(/^\d{6}$/);
const BUSY: AuthState = { ok: false, message: "Too many attempts. Please wait a few minutes." };
const GENERIC: AuthState = { ok: false, message: "Incorrect email or password." };

async function limited(key: string, email?: string) {
  const ip = getClientIp(await headers());
  return !perIp.check(`${key}:${ip}`).allowed || (email ? !perEmail.check(`${key}:${email}`).allowed : false);
}

async function schoolFrom(f: FormData) {
  const s = Slug.safeParse(f.get("school"));
  if (!s.success) return null;
  const t = await supabaseTenantStore.findTenantBySlug(s.data);
  return t && t.status !== "suspended" ? t : null;
}

/** The roles this user holds in this school (active memberships only). */
async function rolesIn(userId: string, tenantId: string): Promise<string[]> {
  const { data } = await createAdminClient().from("tenant_memberships").select("role").eq("user_id", userId).eq("tenant_id", tenantId).eq("status", "active");
  return (data ?? []).map((m) => String((m as { role: unknown }).role));
}

/** Opens this school's workspace: remembers the school for the portal and sends each role to its own home. */
async function enterSchool(tenantId: string, roles: string[], next: unknown): Promise<never> {
  (await cookies()).set(TENANT_COOKIE, tenantId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
  redirect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true, roles }, schoolNext(next)));
}

export async function schoolLoginAction(_: AuthState, f: FormData): Promise<AuthState> {
  const school = await schoolFrom(f);
  const p = z.object({ email: Email, password: z.string().min(1).max(200) }).safeParse({ email: f.get("email"), password: f.get("password") });
  if (!school || !p.success) return GENERIC;
  if (await limited("slogin", p.data.email)) return BUSY;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword(p.data);
  if (error || !data.user) return GENERIC;
  const roles = await rolesIn(data.user.id, school.id);
  if (!roles.length) { await supabase.auth.signOut(); return GENERIC; }
  return enterSchool(school.id, roles, f.get("next"));
}

/** Forgot password: a 6-digit code by email; the same answer whether or not the address has an account. */
export async function schoolForgotAction(_: AuthState, f: FormData): Promise<AuthState> {
  const school = await schoolFrom(f);
  const e = Email.safeParse(f.get("email"));
  if (!school) return { ok: false, message: "This school's sign-in page could not be found." };
  if (!e.success) return { ok: false, message: "Enter the email you use for the school portal." };
  if (await limited("sforgot", e.data)) return BUSY;
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(e.data, { redirectTo: `${authOrigin(await headers())}/auth/callback?next=${encodeURIComponent(`/s/${school.slug}/reset-password`)}` });
  return { ok: true, step: "code", email: e.data, message: "If that email has an account, a 6-digit code is on its way." };
}

export async function schoolVerifyResetAction(_: AuthState, f: FormData): Promise<AuthState> {
  const school = await schoolFrom(f);
  const e = Email.safeParse(f.get("email")), c = Code.safeParse(f.get("code"));
  if (!school || !e.success || !c.success) return { ok: false, step: "code", email: String(f.get("email") ?? ""), message: "Enter the 6-digit code from your email." };
  if (await limited("sforgotv", e.data)) return { ...BUSY, step: "code", email: e.data };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ email: e.data, token: c.data, type: "recovery" });
  if (error) return { ok: false, step: "code", email: e.data, message: "That code is wrong or has expired. Request a new one." };
  redirect(`/s/${school.slug}/reset-password`);
}

/** A new password: 10+ characters with mixed case, a number and a symbol, not the email (lib/auth/password.ts). */
export async function schoolResetAction(_: AuthState, f: FormData): Promise<AuthState> {
  const school = await schoolFrom(f);
  const pw = String(f.get("password") ?? ""), again = String(f.get("confirm") ?? "");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!school || !data.user) return { ok: false, message: "This reset code has expired. Request a new one." };
  const bad = passwordProblem(pw, { email: data.user.email ?? undefined });
  if (bad) return { ok: false, message: bad };
  if (pw !== again) return { ok: false, message: "The two passwords do not match." };
  const { error } = await supabase.auth.updateUser({ password: pw });
  if (error) return { ok: false, message: "Could not update the password. Try a different one." };
  const roles = await rolesIn(data.user.id, school.id);
  if (!roles.length) { await supabase.auth.signOut(); redirect(`/s/${school.slug}/login?reset=1`); }
  return enterSchool(school.id, roles, null);
}
