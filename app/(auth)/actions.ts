"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { isPlatformAdminUser } from "@/lib/hq/server";
import { postLoginDestination } from "@/lib/auth/routing";
import { passwordProblem } from "@/lib/auth/password";
import { SITE_URL } from "@/lib/marketing/site";

export interface AuthState { ok?: boolean; message?: string; step?: "code" | "sent"; email?: string }

const perIp = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });
const perEmail = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
const Email = z.email().max(254).transform((e) => e.trim().toLowerCase());
const Code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code.");
const BUSY: AuthState = { ok: false, message: "Too many attempts. Please wait a few minutes." };
const GENERIC: AuthState = { ok: false, message: "Incorrect email or password." };

async function limited(key: string, email?: string) {
  const ip = getClientIp(await headers());
  return !perIp.check(`${key}:${ip}`).allowed || (email ? !perEmail.check(`${key}:${email}`).allowed : false);
}

/** Smart routing after any successful sign-in: HQ, school workspace, or onboarding. Never trusts a client-supplied role. */
async function routeAfterLogin(next: unknown): Promise<never> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  const isPlatformAdmin = await isPlatformAdminUser(data.user.id);
  const { count } = await createAdminClient().from("tenant_memberships").select("tenant_id", { count: "exact", head: true }).eq("user_id", data.user.id).eq("status", "active");
  redirect(postLoginDestination({ isPlatformAdmin, hasSchool: (count ?? 0) > 0 }, next));
}

export async function passwordLoginAction(_: AuthState, f: FormData): Promise<AuthState> {
  const p = z.object({ email: Email, password: z.string().min(1).max(200) }).safeParse({ email: f.get("email"), password: f.get("password") });
  if (!p.success) return GENERIC;
  if (await limited("login", p.data.email)) return BUSY;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(p.data);
  if (error) return GENERIC; // never reveal whether the account exists
  return routeAfterLogin(f.get("next"));
}

export async function requestLoginOtpAction(_: AuthState, f: FormData): Promise<AuthState> {
  const e = Email.safeParse(f.get("email"));
  if (!e.success) return { ok: false, message: "Enter a valid email address." };
  if (await limited("otp", e.data)) return BUSY;
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signInWithOtp({ email: e.data, options: { shouldCreateUser: false } });
  // Same response whether or not the account exists.
  return { ok: true, step: "code", email: e.data, message: "If that email is registered, a 6-digit code is on its way." };
}

export async function verifyLoginOtpAction(_: AuthState, f: FormData): Promise<AuthState> {
  const e = Email.safeParse(f.get("email")), c = Code.safeParse(f.get("code"));
  if (!e.success || !c.success) return { ok: false, step: "code", email: String(f.get("email") ?? ""), message: "Enter the 6-digit code from your email." };
  if (await limited("otpv", e.data)) return { ...BUSY, step: "code", email: e.data };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ email: e.data, token: c.data, type: "email" });
  if (error) return { ok: false, step: "code", email: e.data, message: "That code is wrong or has expired." };
  return routeAfterLogin(f.get("next"));
}

const Signup = z.object({
  fullName: z.string().trim().min(2).max(80),
  email: Email,
  phone: z.string().transform((s) => s.replace(/[\s-]/g, "")).pipe(z.string().regex(/^(\+91|91|0)?[6-9]\d{9}$/, "Enter a valid Indian mobile number.")),
  schoolName: z.string().trim().min(3).max(120),
  password: z.string().max(200),
});

export async function signupAction(_: AuthState, f: FormData): Promise<AuthState> {
  const p = Signup.safeParse(Object.fromEntries(["fullName", "email", "phone", "schoolName", "password"].map((k) => [k, f.get(k)])));
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? "Please check the form." };
  const d = p.data;
  const bad = passwordProblem(d.password, { email: d.email });
  if (bad) return { ok: false, message: bad };
  if (await limited("signup", d.email)) return BUSY;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signUp({
    email: d.email, password: d.password,
    options: { data: { full_name: d.fullName, phone: `+91${d.phone.replace(/^(\+91|91|0)/, "")}`, school_name: d.schoolName }, emailRedirectTo: `${SITE_URL}/auth/callback?next=/onboarding` },
  });
  if (error && !/registered|exists/i.test(error.message)) return { ok: false, message: "We could not create the account. Please try again." };
  return { ok: true, step: "sent", email: d.email, message: "We emailed you a confirmation link." };
}

export async function forgotPasswordAction(_: AuthState, f: FormData): Promise<AuthState> {
  const e = Email.safeParse(f.get("email"));
  const sent: AuthState = { ok: true, message: "If that email is registered, a reset link is on its way." };
  if (!e.success) return sent;
  if (await limited("forgot", e.data)) return BUSY;
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(e.data, { redirectTo: `${SITE_URL}/auth/callback?next=${encodeURIComponent("/reset-password")}` });
  return sent;
}

export async function resetPasswordAction(_: AuthState, f: FormData): Promise<AuthState> {
  const pw = String(f.get("password") ?? ""), again = String(f.get("confirm") ?? "");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, message: "This reset link has expired. Request a new one." };
  const bad = passwordProblem(pw, { email: data.user.email ?? undefined });
  if (bad) return { ok: false, message: bad };
  if (pw !== again) return { ok: false, message: "The two passwords do not match." };
  const { error } = await supabase.auth.updateUser({ password: pw });
  if (error) return { ok: false, message: "Could not update the password. Try a different one." };
  return routeAfterLogin(null);
}

export async function signOutAllAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
