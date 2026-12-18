import type { Metadata } from "next";
import { SchoolAuthShell, loadSchoolAuth } from "@/components/auth/SchoolAuthShell";
import { SchoolForgotForm } from "@/components/auth/SchoolAuth";
import { requireSiteContext } from "@/lib/site/context";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ tenantSlug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const site = await requireSiteContext((await params).tenantSlug);
  return { title: `Forgot password · ${site.tenant.name}`, robots: { index: false, follow: false } };
}

export default async function SchoolForgotPage({ params }: P) {
  const { site, base, css, logoUrl } = await loadSchoolAuth((await params).tenantSlug, "forgot-password");
  const t = site.tenant;
  return (
    <SchoolAuthShell css={css} logoUrl={logoUrl} name={t.name} place={[t.city, t.state].filter(Boolean).join(", ")} title="Forgot your password?"
      lead="Enter the email you use for the school portal. We will send you a 6-digit code to set a new password.">
      <SchoolForgotForm school={t.slug} base={base} />
    </SchoolAuthShell>
  );
}
