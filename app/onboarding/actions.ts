"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildProvisionPayload } from "@/lib/provisioning/provision";
import { OnboardingSchema, onboardingToProvision } from "@/lib/onboarding/input";
import { checkSlug } from "@/lib/onboarding/slugs";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";

export interface OnboardState { ok?: boolean; message?: string }
const limiter = createRateLimiter({ limit: 5, windowMs: 60 * 60_000 });

/** Step 3: creates the tenant, the flagship site, the 14-day trial and the principal membership in ONE database transaction. */
export async function createSchoolAction(_: OnboardState, f: FormData): Promise<OnboardState> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  if (!limiter.check(`onboard:${data.user.id}:${getClientIp(await headers())}`).allowed) return { ok: false, message: "Too many attempts. Please try again later." };

  const parsed = OnboardingSchema.safeParse(Object.fromEntries(["schoolName", "city", "state", "board", "strength", "slug", "themeId"].map((k) => [k, f.get(k)])));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Please check the details." };
  const slug = checkSlug(parsed.data.slug);
  if (!slug.ok) return { ok: false, message: slug.reason === "reserved" ? "That web address is reserved. Please choose another." : "Choose a valid web address." };

  const meta = (data.user.user_metadata ?? {}) as { full_name?: string; phone?: string };
  const payload = buildProvisionPayload(onboardingToProvision(parsed.data, { id: data.user.id, fullName: meta.full_name, phone: meta.phone }));
  const { error } = await createAdminClient().rpc("onboard_school", { p_user_id: data.user.id, p_payload: payload });
  if (error) {
    if (error.code === "P0409") redirect("/dashboard");
    if (error.code === "23505") return { ok: false, message: "That web address was just taken. Please choose another." };
    return { ok: false, message: "We could not create your school. Please try again." };
  }
  redirect("/dashboard?welcome=1");
}
