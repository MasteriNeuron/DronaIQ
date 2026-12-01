import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPlatformAdminUser } from "@/lib/hq/server";
import { postLoginDestination } from "@/lib/auth/routing";
import { SITE_URL } from "@/lib/seo/platform";
import { cookies } from "next/headers";
import { INVITE_COOKIE, isInviteToken } from "./invite";

/** Where a freshly signed-in user lands (HQ, school workspace or onboarding). Never trusts a client-supplied role. */
export async function landingFor(userId: string, next: unknown): Promise<string> {
  const isPlatformAdmin = await isPlatformAdminUser(userId);
  // someone who opened an invitation link first finishes accepting it, however they signed in
  if (!isPlatformAdmin && isInviteToken((await cookies()).get(INVITE_COOKIE)?.value)) return "/invite";
  const { data } = await createAdminClient().from("tenant_memberships").select("role").eq("user_id", userId).eq("status", "active");
  const roles = (data ?? []).map((m) => String((m as { role: unknown }).role));
  return postLoginDestination({ isPlatformAdmin, hasSchool: roles.length > 0, roles }, next);
}

type HeaderReader = { get(name: string): string | null };

/**
 * The origin auth links and OAuth redirects come back to. In production it is always the canonical site (never a
 * client-supplied Host); in development it is the local server the request came from, so sign-in can be tested locally.
 */
export function authOrigin(h: HeaderReader): string {
  if (process.env.NODE_ENV === "production") return SITE_URL;
  const host = h.get("host");
  if (!host || !/^(localhost|127\.0\.0\.1|[a-z0-9.-]+\.localhost)(:\d+)?$/i.test(host)) return SITE_URL;
  return `${h.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https" ? "https" : "http"}://${host}`;
}
