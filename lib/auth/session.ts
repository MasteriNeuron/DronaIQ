import "server-only";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeRedirectTarget } from "@/lib/security/safePath";

type AuthClient = { auth: { getUser(): Promise<{ data: { user: User | null }; error: unknown }> } };

/**
 * Validates the session against the Supabase Auth server via getUser().
 * getSession() is deliberately never used: it trusts the cookie without
 * verifying the JWT and must not gate anything server-side.
 */
export async function getAuthenticatedUser(client?: AuthClient): Promise<User | null> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

export async function requireUser(returnTo = "/"): Promise<User> {
  const user = await getAuthenticatedUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(safeRedirectTarget(returnTo))}`);
  return user;
}

/** The strength of this sign-in: aal2 means a second factor was used. Null when the provider cannot say (treated as not verified). */
export async function getAssuranceLevel(client?: { auth: { mfa: { getAuthenticatorAssuranceLevel(): Promise<{ data: { currentLevel: string | null; nextLevel: string | null } | null; error: unknown }> } } }): Promise<{ current: string | null; next: string | null } | null> {
  const supabase = client ?? ((await createSupabaseServerClient()) as unknown as NonNullable<typeof client>);
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return null;
  return { current: data.currentLevel, next: data.nextLevel };
}
