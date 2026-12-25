import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { findServablePublicTenant } from "@/lib/public-site/tenant";
import { ApplicantPortal } from "./_components/ApplicantPortal";
import "@/app/admin/(console)/admissions/_styles/admissions.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Admissions Application Portal",
  description: "Track your child's school admission application, complete the online form, and respond to seat offers.",
  robots: { index: false, follow: false },
};

export default async function PublicAdmissionsPortalPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const h = await headers();
  const tenant = await findServablePublicTenant(tenantSlug, h.get("host"));
  if (!tenant) notFound();

  return (
    <main className="m2-adm min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-100/60 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <ApplicantPortal tenantSlug={tenantSlug} schoolName={tenant.name} />
      </div>
    </main>
  );
}
