import type { Metadata } from "next";
import { SchoolAuthShell, schoolLook } from "@/components/auth/SchoolAuthShell";
import { StudentDetailsForm } from "@/components/auth/StudentDetailsForm";
import { requireSiteContext } from "@/lib/site/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicIntake } from "@/lib/modules/student-intake/service";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ tenantSlug: string; token: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const site = await requireSiteContext((await params).tenantSlug);
  return { title: `Student details · ${site.tenant.name}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** The form a class teacher shares with families. Works on the school's own domain too (no sign-in needed). */
export default async function StudentFormPage({ params }: P) {
  const { tenantSlug, token } = await params;
  const site = await requireSiteContext(tenantSlug);
  const { css, logoUrl } = schoolLook(site);
  const t = site.tenant;
  const pub = createPublicIntake(createAdminClient());
  const link = await pub.openLink(token);
  const valid = link && link.tenant_id === t.id;
  const section = valid ? await pub.sectionLabel(t.id, link.section_id) : "";
  return (
    <SchoolAuthShell css={css} logoUrl={logoUrl} wide name={t.name} place={[t.city, t.state].filter(Boolean).join(", ")}
      title={valid ? "Student details" : "This link has expired"}
      lead={valid ? `For ${section}. It takes about five minutes. The class teacher will check everything before it is saved.` : "Please ask your child's class teacher for a new link."}>
      {valid ? <StudentDetailsForm school={t.slug} token={token} sectionLabel={section} schoolName={t.name} /> : null}
    </SchoolAuthShell>
  );
}
