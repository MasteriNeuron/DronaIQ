"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { landingFor, authOrigin } from "@/lib/auth/landing";
import { passwordProblem } from "@/lib/auth/password";
import { checkEmailServer } from "@/lib/forms/email-domain.server";
import { checkPersonName, checkSchoolName } from "@/lib/forms/name";
import { checkPhone, isCountryCode } from "@/lib/forms/phone";

export interface AuthState { ok?: boolean; message?: string; step?: "code" | "sent"; email?: string; fields?: Record<string, string> }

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
  redirect(await landingFor(data.user.id, next));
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

/**
 * Sign-up: every detail is checked the way the forms on the site check them (a real name, an email whose domain takes
 * mail, a mobile number that fits its country, a school name in words). The account is then confirmed with the 6-digit
 * code Supabase emails (the same email also carries a link, for anyone who prefers it).
 */
export async function signupAction(_: AuthState, f: FormData): Promise<AuthState> {
  const g = (k: string) => f.get(k);
  const fields: Record<string, string> = {};
  const name = checkPersonName(g("fullName"));
  if (!name.ok) fields.fullName = name.error;
  const email = await checkEmailServer(g("email"));
  if (!email.ok) fields.email = email.error;
  const country = g("phoneCountry");
  const phone = checkPhone(g("phone"), isCountryCode(country) ? country : "IN");
  if (!phone.ok) fields.phone = phone.error;
  const school = checkSchoolName(g("schoolName"));
  if (!school.ok) fields.schoolName = school.error;
  const password = String(g("password") ?? "").slice(0, 200);
  if (Object.keys(fields).length || !name.ok || !email.ok || !phone.ok || !school.ok) return { ok: false, fields, message: "Please fix the highlighted details." };
  const bad = passwordProblem(password, { email: email.value });
  if (bad) return { ok: false, fields: { password: bad }, message: bad };
  if (await limited("signup", email.value)) return BUSY;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signUp({
    email: email.value, password,
    options: { data: { full_name: name.value, phone: phone.value, school_name: school.value }, emailRedirectTo: `${authOrigin(await headers())}/auth/callback?next=/onboarding` },
  });
  if (error && !/registered|exists/i.test(error.message)) return { ok: false, message: "We could not create the account. Please try again." };
  // Same answer if the address already has an account: that person signs in instead, and nobody learns who is registered.
  return { ok: true, step: "code", email: email.value, message: "We emailed you a 6-digit code. Enter it to verify your email." };
}

export async function verifySignupAction(_: AuthState, f: FormData): Promise<AuthState> {
  const e = Email.safeParse(f.get("email")), c = Code.safeParse(f.get("code"));
  if (!e.success || !c.success) return { ok: false, step: "code", email: String(f.get("email") ?? ""), message: "Enter the 6-digit code from your email." };
  if (await limited("signupv", e.data)) return { ...BUSY, step: "code", email: e.data };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ email: e.data, token: c.data, type: "signup" });
  if (error) return { ok: false, step: "code", email: e.data, message: "That code is wrong or has expired. Check the latest email, or send a new code." };
  return routeAfterLogin("/onboarding");
}

export async function resendSignupAction(_: AuthState, f: FormData): Promise<AuthState> {
  const e = Email.safeParse(f.get("email"));
  if (!e.success) return { ok: false, message: "Start again with your email address." };
  if (await limited("signupr", e.data)) return { ...BUSY, step: "code", email: e.data };
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resend({ type: "signup", email: e.data, options: { emailRedirectTo: `${authOrigin(await headers())}/auth/callback?next=/onboarding` } });
  return { ok: true, step: "code", email: e.data, message: "A new code is on its way. Use the latest email." };
}

/** Forgot password: a 6-digit code (and a link) by email. The answer is the same whether or not the address has an account. */
export async function forgotPasswordAction(_: AuthState, f: FormData): Promise<AuthState> {
  const e = Email.safeParse(f.get("email"));
  if (!e.success) return { ok: false, message: "Enter the email you signed up with." };
  const sent: AuthState = { ok: true, step: "code", email: e.data, message: "If that email has an account, a 6-digit code is on its way." };
  if (await limited("forgot", e.data)) return BUSY;
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(e.data, { redirectTo: `${authOrigin(await headers())}/auth/callback?next=${encodeURIComponent("/reset-password")}` });
  return sent;
}

/** The reset code signs the person in for this one purpose; they then choose a new password on /reset-password. */
export async function verifyResetCodeAction(_: AuthState, f: FormData): Promise<AuthState> {
  const e = Email.safeParse(f.get("email")), c = Code.safeParse(f.get("code"));
  if (!e.success || !c.success) return { ok: false, step: "code", email: String(f.get("email") ?? ""), message: "Enter the 6-digit code from your email." };
  if (await limited("forgotv", e.data)) return { ...BUSY, step: "code", email: e.data };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ email: e.data, token: c.data, type: "recovery" });
  if (error) return { ok: false, step: "code", email: e.data, message: "That code is wrong or has expired. Request a new one." };
  redirect("/reset-password");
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
