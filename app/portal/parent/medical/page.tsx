import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { getServerPortalSession } from "@/lib/portal/serverSession";
import { ParentMedicalClient } from "./ParentMedicalClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Student Health & Medical | Parent Portal | DronaIQ",
  description: "View your child's school medical summary, acknowledge health notices, and manage guardian consents.",
  robots: { index: false, follow: false },
};

export default async function ParentMedicalPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/parent/medical");
  if (session.role !== "parent") {
    return (
      <AccessDeniedState
        mode="forbidden"
        forbiddenTitle="Parent account required"
        forbiddenDescription="Family medical summaries and consents are available only to a verified guardian."
        fallbackHref="/dashboard"
      />
    );
  }
  return <ParentMedicalClient schoolName={session.schoolName} userEmail={session.email} />;
}
