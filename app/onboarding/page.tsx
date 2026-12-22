import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { INVITE_COOKIE, isInviteToken } from "@/lib/auth/invite";
import { requireUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPlatformAdminUser } from "@/lib/hq/server";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";
import { BrandWordmark } from "@/components/brand/BrandWordmark";

export const metadata: Metadata = { title: "Set up your school", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const user = await requireUser("/onboarding");
  if (await isPlatformAdminUser(user.id)) redirect("/hq");
  // an invited teacher or parent joins their school instead of creating a new one
  if (isInviteToken((await cookies()).get(INVITE_COOKIE)?.value)) redirect("/invite");
  const { count } = await createAdminClient().from("tenant_memberships").select("tenant_id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "active");
  if ((count ?? 0) > 0) redirect("/dashboard");
  const meta = (user.user_metadata ?? {}) as { school_name?: string; full_name?: string; name?: string; phone?: string };
  const contact = meta.phone && (meta.full_name || meta.name) ? null : { fullName: meta.full_name ?? meta.name ?? "" };
  return (
    <div className="min-h-dvh bg-[#FAF9F6]">
      <header className="border-b border-adm-line bg-white px-5 py-4"><BrandWordmark size="md" /></header>
      <main id="main" className="mx-auto max-w-5xl px-5 py-10">
        <OnboardingWizard initialName={meta.school_name ?? ""} askContact={contact} />
      </main>
    </div>
  );
}
