"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { isSafeInternalPath } from "@/lib/security/safePath";
import { SITE_URL } from "@/lib/marketing/site";
import type { FormState } from "@/components/admin/ActionForm";

const perIp = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });
const Creds = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });
const adminNext = (v: unknown) => (typeof v === "string" && isSafeInternalPath(v) && (v === "/admin" || v.startsWith("/admin/")) && !v.startsWith("/admin/login") ? v : "/admin");

export async function signInAction(_: FormState, f: FormData): Promise<FormState> {
  if (!perIp.check(`admin-login:${getClientIp(await headers())}`).allowed) return { ok: false, message: "Too many attempts. Please wait a few minutes." };
  const p = Creds.safeParse({ email: f.get("email"), password: f.get("password") });
  const generic = { ok: false, message: "Incorrect email or password." };
  if (!p.success) return generic;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(p.data);
  if (error) return generic; // never reveal whether the account exists
  redirect(adminNext(f.get("next")));
}

export async function magicLinkAction(_: FormState, f: FormData): Promise<FormState> {
  if (!perIp.check(`admin-login:${getClientIp(await headers())}`).allowed) return { ok: false, message: "Too many attempts. Please wait a few minutes." };
  const email = z.email().max(254).safeParse(f.get("email"));
  const sent = { ok: true, message: "If that email is registered, a sign-in link is on its way." };
  if (!email.success) return sent;
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signInWithOtp({ email: email.data, options: { shouldCreateUser: false, emailRedirectTo: `${SITE_URL}/auth/callback?next=${encodeURIComponent(adminNext(f.get("next")))}` } });
  return sent;
}
