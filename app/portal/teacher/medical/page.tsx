import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { getServerPortalSession } from "@/lib/portal/serverSession";
import { TeacherMedicalClient } from "./TeacherMedicalClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Emergency Health & Referrals | Teacher Portal | DronaIQ",
  description: "Emergency student alert cards, incident reporting, and confidential welfare referrals.",
  robots: { index: false, follow: false },
};

export default async function TeacherMedicalPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/teacher/medical");
  if (session.role === "parent" || session.role === "student") {
    return (
      <AccessDeniedState
        mode="forbidden"
        forbiddenTitle="Staff account required"
        forbiddenDescription="Teacher emergency health tools are restricted to school staff."
        fallbackHref="/dashboard"
      />
    );
  }
  return <TeacherMedicalClient schoolName={session.schoolName} userEmail={session.email} />;
}
