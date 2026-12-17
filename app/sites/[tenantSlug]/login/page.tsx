import type { Metadata } from "next";
import { SchoolAuthShell, loadSchoolAuth } from "@/components/auth/SchoolAuthShell";
import { SchoolLoginForm } from "@/components/auth/SchoolAuth";
import { requireSiteContext } from "@/lib/site/context";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ tenantSlug: string }>; searchParams: Promise<{ next?: string; reset?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const site = await requireSiteContext((await params).tenantSlug);
  return { title: `Sign in · ${site.tenant.name}`, robots: { index: false, follow: false } };
}

/** The school's own sign-in: staff, parents and students of this school only. */
export default async function SchoolLoginPage({ params, searchParams }: P) {
  const { tenantSlug } = await params;
  const { next, reset } = await searchParams;
  const { site, base, css, logoUrl } = await loadSchoolAuth(tenantSlug, "login");
  const t = site.tenant;
  return (
    <SchoolAuthShell css={css} logoUrl={logoUrl} name={t.name} place={[t.city, t.state].filter(Boolean).join(", ")} title="Sign in"
      lead={reset ? "Your password was changed. Sign in with the new one." : `Sign in to the ${t.name} portal with the email and password the school gave you.`}
      foot={<>No account yet? Ask the school office: accounts for staff, parents and students are made by the school. <a href={base || "/"}>Back to the school website</a></>}>
      <SchoolLoginForm school={t.slug} next={typeof next === "string" ? next : undefined} base={base} />
    </SchoolAuthShell>
  );
}
