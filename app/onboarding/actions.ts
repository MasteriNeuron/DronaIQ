"use server";
import { SECTION_KEYS } from "@/lib/site/sections/catalog";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildProvisionPayload } from "@/lib/provisioning/provision";
import { OnboardingSchema, onboardingToProvision } from "@/lib/onboarding/input";
import { checkSlug } from "@/lib/onboarding/slugs";
import { designKey, preschoolKey, takenDesigns } from "@/lib/onboarding/designs";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { checkIndianAddress } from "@/lib/forms/pin-lookup.server";
import { checkPersonName } from "@/lib/forms/name";
import { checkPhone, isCountryCode } from "@/lib/forms/phone";

export interface OnboardState { ok?: boolean; message?: string }
const limiter = createRateLimiter({ limit: 5, windowMs: 60 * 60_000 });

/** Step 3: creates the tenant, the flagship site, the 14-day trial and the principal membership in ONE database transaction. */
export async function createSchoolAction(_: OnboardState, f: FormData): Promise<OnboardState> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  if (!limiter.check(`onboard:${data.user.id}:${getClientIp(await headers())}`).allowed) return { ok: false, message: "Too many attempts. Please try again later." };

  const parsed = OnboardingSchema.safeParse(Object.fromEntries(["schoolName", "city", "state", "board", "strength", "slug", "themeId", "pin", "district", "layout", "palette", "kind", "preschool"].map((k): [string, unknown] => [k, f.get(k) ?? undefined]).concat([["sections", Object.fromEntries(SECTION_KEYS.map((k) => [k, f.get(k) ?? ""]))]])));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Please check the details." };
  // The address must hang together: a real PIN, in the chosen state, and in the chosen district.
  const addr = await checkIndianAddress({ pin: f.get("pin"), state: f.get("state"), district: f.get("district") });
  if (!addr.ok) return { ok: false, message: `${addr.error} Go back to step 1 to fix it.` };
  const input = { ...parsed.data, state: addr.state, district: addr.district, pin: addr.pin };
  // One look per district: a school nearby already using this exact layout + palette means the new school picks another.
  if (input.kind === "preschool" && input.preschool) {
    const taken = await takenDesigns(createAdminClient(), { district: input.district ?? input.city, state: input.state });
    if (taken.includes(preschoolKey(input.preschool))) return { ok: false, message: "A pre-school in your district already uses this design. Go back to step 2 and pick another." };
  } else if (input.layout && input.palette) {
    const taken = await takenDesigns(createAdminClient(), { district: input.district ?? input.city, state: input.state });
    if (taken.includes(designKey(input.layout, input.palette))) return { ok: false, message: "A school in your district already uses this exact design. Go back to step 2 and pick another colour or layout." };
  }
  const slug = checkSlug(parsed.data.slug);
  if (!slug.ok) return { ok: false, message: slug.reason === "reserved" ? "That web address is reserved. Please choose another." : "Choose a valid web address." };

  // Someone who joined with Google has no mobile number on file yet (and sometimes no full name): both are required here.
  const meta = (data.user.user_metadata ?? {}) as { full_name?: string; name?: string; phone?: string };
  let fullName = meta.full_name ?? meta.name, phone = meta.phone;
  if (!phone || !fullName || f.get("fullName") || f.get("phone")) {
    const n = checkPersonName(f.get("fullName") ?? fullName);
    if (!n.ok) return { ok: false, message: `${n.error} Go back to step 1 to fix it.` };
    const c = f.get("phoneCountry");
    const p = checkPhone(f.get("phone") ?? phone, isCountryCode(c) ? c : "IN");
    if (!p.ok) return { ok: false, message: `${p.error} Go back to step 1 to fix it.` };
    fullName = n.value; phone = p.value;
    await supabase.auth.updateUser({ data: { full_name: fullName, phone } });
  }
  const payload = buildProvisionPayload(onboardingToProvision(input, { id: data.user.id, fullName, phone }));
  const { error } = await createAdminClient().rpc("onboard_school", { p_user_id: data.user.id, p_payload: payload });
  if (error) {
    if (error.code === "P0409") redirect("/dashboard");
    if (error.code === "23505") return { ok: false, message: "That web address was just taken. Please choose another." };
    return { ok: false, message: "We could not create your school. Please try again." };
  }
  redirect("/dashboard?welcome=1");
}
