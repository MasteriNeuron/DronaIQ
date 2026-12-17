import type { Metadata } from "next";
import { SchoolAuthShell, loadSchoolAuth } from "@/components/auth/SchoolAuthShell";
import { SchoolResetForm } from "@/components/auth/SchoolAuth";
import { requireSiteContext } from "@/lib/site/context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ tenantSlug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const site = await requireSiteContext((await params).tenantSlug);
  return { title: `New password · ${site.tenant.name}`, robots: { index: false, follow: false } };
}

/** Reached after the 6-digit code (or the email link) is checked: the visitor holds a recovery session. */
export default async function SchoolResetPage({ params }: P) {
  const { site, base, css, logoUrl } = await loadSchoolAuth((await params).tenantSlug, "reset-password");
  const t = site.tenant;
  const { data } = await (await createSupabaseServerClient()).auth.getUser();
  return (
    <SchoolAuthShell css={css} logoUrl={logoUrl} name={t.name} place={[t.city, t.state].filter(Boolean).join(", ")} title="Set a new password"
      lead={data.user ? "Choose a strong password you do not use anywhere else." : "This reset code has expired or was already used."}>
      {data.user ? <SchoolResetForm school={t.slug} /> : <p><a href={`${base}/forgot-password`}>Request a new code</a></p>}
    </SchoolAuthShell>
  );
}
